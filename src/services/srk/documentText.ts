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
