import {NativeModules, Platform} from 'react-native';
import {
  pick,
  types,
  isErrorWithCode,
  errorCodes,
} from '@react-native-documents/picker';

/**
 * SRK Local AI — "Chat with your document".
 * Picks a PDF / DOCX / TXT / MD file, extracts its text offline (native
 * PDFBox on Android) and returns a prompt block the user can ask about.
 */

// Phone models usually run with a 4k–8k token context; ~4 chars per token.
export const SRK_DOC_MAX_CHARS = 12000;

export interface PickedDocument {
  name: string;
  text: string;
  truncated: boolean;
  pagesNote?: string;
}

const {SrkDocument} = NativeModules as {
  SrkDocument?: {
    extractText: (
      uri: string,
      name: string,
      startPage: number,
      endPage: number,
    ) => Promise<string>;
  };
};

const cleanText = (raw: string): string =>
  raw
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

export const isDocumentSupported = (): boolean =>
  Platform.OS === 'android' && !!SrkDocument;

/**
 * Opens the picker and returns the document text, or null if cancelled.
 * startPage/endPage (1-based) limit large PDFs; 0 means whole document.
 */
export async function pickDocumentText(
  startPage = 0,
  endPage = 0,
): Promise<PickedDocument | null> {
  if (!SrkDocument) {
    throw new Error('Document reading is not available on this device.');
  }
  let file;
  try {
    const res = await pick({
      type: [types.pdf, types.docx, types.plainText, types.allFiles],
    });
    file = res?.[0];
  } catch (err: any) {
    if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) {
      return null;
    }
    throw err;
  }
  if (!file?.uri) {
    return null;
  }
  const name = file.name ?? 'document';
  let raw = await SrkDocument.extractText(file.uri, name, startPage, endPage);
  let pagesNote: string | undefined;
  const m = raw.match(/^\[\[pages:(\d+)-(\d+) of (\d+)\]\]\n/);
  if (m) {
    pagesNote = `pages ${m[1]}–${m[2]} of ${m[3]}`;
    raw = raw.slice(m[0].length);
  }
  const text = cleanText(raw);
  if (!text) {
    throw new Error(
      'No text found. If this is a scanned PDF, take a photo of the page and use a vision model instead.',
    );
  }
  const truncated = text.length > SRK_DOC_MAX_CHARS;
  return {
    name,
    text: truncated ? text.slice(0, SRK_DOC_MAX_CHARS) : text,
    truncated,
    pagesNote,
  };
}

/** Builds the message text that is placed in the chat box. */
export function buildDocumentPrompt(doc: PickedDocument, question: string) {
  const header = `Document: ${doc.name}${doc.pagesNote ? ` (${doc.pagesNote})` : ''}${
    doc.truncated ? ' — only the first part is included' : ''
  }`;
  return `${header}\n"""\n${doc.text}\n"""\n\nAnswer using only the document above. If the answer is not in it, say so.\nQuestion: ${question}`;
}

// ---------------------------------------------------------------------------
// Photo → text (offline OCR) and content shared from other apps
// ---------------------------------------------------------------------------
const nativeDoc = (NativeModules as any).SrkDocument as
  | {
      recognizeImage: (uri: string) => Promise<string>;
      recognizeTamil: (uri: string) => Promise<string>;
      getSharedContent: () => Promise<{
        mimeType: string;
        text?: string;
        subject?: string;
        uri?: string;
        name?: string;
      } | null>;
      extractText: (
        uri: string,
        name: string,
        s: number,
        e: number,
      ) => Promise<string>;
    }
  | undefined;

export type OcrLanguage = 'latin' | 'tamil';

export async function recognizeImageText(
  uri: string,
  language: OcrLanguage = 'latin',
): Promise<string> {
  if (!nativeDoc) {
    throw new Error('Photo text reading is not available on this device.');
  }
  const raw =
    language === 'tamil'
      ? await nativeDoc.recognizeTamil(uri)
      : await nativeDoc.recognizeImage(uri);
  const text = cleanText(raw);
  if (!text) {
    throw new Error(
      'No text found in the photo. Try a clearer, well-lit photo.',
    );
  }
  return text.length > SRK_DOC_MAX_CHARS
    ? text.slice(0, SRK_DOC_MAX_CHARS)
    : text;
}

export function buildPhotoPrompt(text: string, question: string) {
  return `Text scanned from a photo:\n"""\n${text}\n"""\n\nThe scan may contain small OCR errors. Answer using the text above.\nQuestion: ${question}`;
}

/**
 * Reads anything shared into SRK Local AI from another app (SRK Scribe,
 * SRK PDF, WhatsApp, Files…) and returns a ready-to-send chat message.
 */
export async function readSharedContent(): Promise<string | null> {
  if (!nativeDoc) {
    return null;
  }
  const shared = await nativeDoc.getSharedContent();
  if (!shared) {
    return null;
  }
  const question = 'Summarise the key points.';
  if (shared.uri) {
    const name = shared.name ?? 'shared';
    if (shared.mimeType.startsWith('image/')) {
      let text = '';
      try {
        text = await recognizeImageText(shared.uri, 'latin');
      } catch {}
      if (text.replace(/[^A-Za-z\u0900-\u097F]/g, '').length < 40) {
        text = await recognizeImageText(shared.uri, 'tamil');
      }
      return buildPhotoPrompt(text, question);
    }
    let raw = await nativeDoc.extractText(shared.uri, name, 0, 0);
    raw = raw.replace(/^\[\[pages:\d+-\d+ of \d+\]\]\n/, '');
    const text = cleanText(raw);
    const truncated = text.length > SRK_DOC_MAX_CHARS;
    return buildDocumentPrompt(
      {
        name,
        text: truncated ? text.slice(0, SRK_DOC_MAX_CHARS) : text,
        truncated,
      },
      question,
    );
  }
  if (shared.text) {
    const text = shared.text.slice(0, SRK_DOC_MAX_CHARS);
    return text.length > 400
      ? buildDocumentPrompt(
          {name: shared.subject ?? 'shared text', text, truncated: false},
          question,
        )
      : text;
  }
  return null;
}
