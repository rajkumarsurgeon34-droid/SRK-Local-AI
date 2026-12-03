import {Platform, Alert} from 'react-native';

import {format} from 'date-fns';
import Share from 'react-native-share';
import * as RNFS from '@dr.pogodin/react-native-fs';

import {chatSessionRepository} from '../repositories/ChatSessionRepository';

import {uiStore, palStore} from '../store';
import {ensureLegacyStoragePermission} from './androidPermission';
import {derivedText, userId} from './chat';
import {getAbsoluteThumbnailPath, isLocalThumbnailPath} from './imageUtils';
import type {Pal} from '../types/pal';
import type {Message} from '../database';

/**
 * Project a WatermelonDB Message into the export DTO. For
 * `assistant_turn` rows the `text` column is empty by design — we
 * route through `derivedText(toMessageObject())` so the export carries
 * the visible joined content. Same DTO shape as before for `text` rows.
 */
const toExportedMessage = (msg: Message) => {
  const inMemory = msg.toMessageObject();
  return {
    id: msg.id,
    author: msg.author,
    text: derivedText(inMemory),
    type: msg.type,
    metadata: msg.metadata ? JSON.parse(msg.metadata) : {},
    createdAt: msg.createdAt,
  };
};
/**
 * Export a single chat session to a JSON file
 * @param sessionId The ID of the session to export
 */
export const exportChatSession = async (sessionId: string): Promise<void> => {
  try {
    // Get the session data
    const sessionData = await chatSessionRepository.getSessionById(sessionId);
    if (!sessionData) {
      throw new Error('Session not found');
    }

    // Format the session data for export
    const {session, messages, completionSettings} = sessionData;

    const exportData = {
      id: session.id,
      title: session.title,
      date: session.date,
      messages: messages.map(toExportedMessage),
      completionSettings: completionSettings
        ? JSON.parse(completionSettings.settings)
        : {},
      activePalId: session.activePalId,
    };

    // Create a filename with the session title and date
    const timestamp = format(new Date(), 'yyyy-MM-dd_HH-mm-ss');
    const sanitizedTitle = session.title
      .replace(/[^a-z0-9]/gi, '_')
      .toLowerCase();
    const filename = `chat_${sanitizedTitle}_${timestamp}.json`;

    // Convert to JSON
    const jsonData = JSON.stringify(exportData, null, 2);

    // Share the file
    await shareJsonData(jsonData, filename);
  } catch (error) {
    console.error('Error exporting chat session:', error);
    throw error;
  }
};

/**
 * Export all chat sessions to a JSON file
 */
export const exportAllChatSessions = async (): Promise<void> => {
  try {
    // Get all sessions
    const sessions = await chatSessionRepository.getAllSessions();

    // Create an array to hold all exported sessions
    const exportData: any[] = [];

    // Process each session
    for (const session of sessions) {
      const sessionData = await chatSessionRepository.getSessionById(
        session.id,
      );
      if (sessionData) {
        const {
          session: sessionInfo,
          messages,
          completionSettings,
        } = sessionData;

        exportData.push({
          id: sessionInfo.id,
          title: sessionInfo.title,
          date: sessionInfo.date,
          messages: messages.map(toExportedMessage),
          completionSettings: completionSettings
            ? JSON.parse(completionSettings.settings)
            : {},
          activePalId: sessionInfo.activePalId,
        });
      }
    }

    // Create a filename with the current date
    const timestamp = format(new Date(), 'yyyy-MM-dd_HH-mm-ss');
    const filename = `all_chat_sessions_${timestamp}.json`;

    // Convert to JSON
    const jsonData = JSON.stringify(exportData, null, 2);

    // Share the file
    await shareJsonData(jsonData, filename);
  } catch (error) {
    console.error('Error exporting all chat sessions:', error);
    throw error;
  }
};

/**
 * Export a single pal to a JSON file
 * @param palId The ID of the pal to export
 */
export const exportPal = async (palId: string): Promise<void> => {
  try {
    const pal = palStore.getPals().find(p => p.id === palId);
    if (!pal) {
      throw new Error('Pal not found');
    }

    const exportData = await transformExportPal(pal);

    const timestamp = format(new Date(), 'yyyy-MM-dd_HH-mm-ss');
    const sanitizedName = pal.name.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    const filename = `pal_${sanitizedName}_v${exportData.version}_${timestamp}.json`;

    const jsonData = JSON.stringify(exportData, null, 2);

    await shareJsonData(jsonData, filename);
  } catch (error) {
    console.error('Error exporting pal:', error);
    throw error;
  }
};

/**
 * Export all pals to a JSON file
 */
export const exportAllPals = async (): Promise<void> => {
  try {
    const pals = palStore.getPals();
    const exportData = pals.map(transformExportPal);

    const timestamp = format(new Date(), 'yyyy-MM-dd_HH-mm-ss');
    const filename = `all_pals_${timestamp}.json`;

    const jsonData = JSON.stringify(exportData, null, 2);

    await shareJsonData(jsonData, filename);
  } catch (error) {
    console.error('Error exporting all pals:', error);
    throw error;
  }
};

const transformExportPal = async (pal: Pal) => {
  // Create export data with version information
  // Data Transfer Object (DTO) for exported pal data (format v2.0)

  // Handle thumbnail image - convert local images to base64 for portability
  let thumbnailData: string | undefined;
  let thumbnailUrl: string | undefined = pal.thumbnail_url;

  if (pal.thumbnail_url && isLocalThumbnailPath(pal.thumbnail_url)) {
    try {
      // Convert local image to base64 for export
      const absolutePath = getAbsoluteThumbnailPath(pal.thumbnail_url);
      if (!absolutePath) {
        throw new Error(`Invalid thumbnail filename: ${pal.thumbnail_url}`);
      }
      const base64Content = await RNFS.readFile(absolutePath, 'base64');

      // Get file extension from original file (fallback to jpg)
      const fileExtension =
        absolutePath.toLowerCase().split('.').pop() || 'jpg';

      thumbnailData = `data:image/${fileExtension};base64,${base64Content}`;
      thumbnailUrl = undefined; // Don't export local file paths
    } catch (error) {
      console.warn('Failed to read thumbnail for export:', error);
      thumbnailUrl = undefined; // Remove invalid local path
    }
  }

  const exportData = {
    // Export format version for future compatibility
    version: '2.0',

    // Core pal data (modern format)
    id: pal.id,
    name: pal.name,
    description: pal.description,
    thumbnail_url: thumbnailUrl, // Remote URLs only
    thumbnail_data: thumbnailData, // Base64 embedded images
    systemPrompt: pal.systemPrompt,
    originalSystemPrompt: pal.originalSystemPrompt,
    isSystemPromptChanged: pal.isSystemPromptChanged,
    useAIPrompt: pal.useAIPrompt,
    defaultModel: pal.defaultModel,
    promptGenerationModel: pal.promptGenerationModel,
    generatingPrompt: pal.generatingPrompt,
    color: pal.color,
    capabilities: pal.capabilities,
    // Talent set (pact.talents) and the optional greeting/suggestedPrompts
    // are first-class persisted state from migration v7+; round-tripping
    // them is required so backups + share-and-reimport don't silently drop
    // a Pal's tool configuration or greeting.
    pact: pal.pact,
    greeting: pal.greeting,
    parameters: pal.parameters,
    parameterSchema: pal.parameterSchema,
    source: pal.source,
    palshub_id: pal.palshub_id,
    creator_info: pal.creator_info,
    categories: pal.categories,
    tags: pal.tags,
    rating: pal.rating,
    review_count: pal.review_count,
    protection_level: pal.protection_level,
    price_cents: pal.price_cents,
    is_owned: pal.is_owned,
    generation_settings: pal.completionSettings,
    created_at: pal.created_at,
    updated_at: pal.updated_at,
  };

  return exportData;
};

/**
 * Export legacy chat sessions from JSON file
 */
export const exportLegacyChatSessions = async (): Promise<void> => {
  try {
    // Check if the legacy file exists
    const legacyFilePath = `${RNFS.DocumentDirectoryPath}/session-metadata.json`;
    const exists = await RNFS.exists(legacyFilePath);

    if (!exists) {
      throw new Error('Legacy chat sessions file not found');
    }

    // Read the legacy file
    const legacyData = await RNFS.readFile(legacyFilePath);

    // Create a filename with the current date
    const timestamp = format(new Date(), 'yyyy-MM-dd_HH-mm-ss');
    const filename = `legacy_chat_sessions_${timestamp}.json`;

    // Share the file
    await shareJsonData(legacyData, filename);
  } catch (error) {
    console.error('Error exporting legacy chat sessions:', error);
    throw error;
  }
};

/**
 * Export a single chat session as a human-readable Markdown file.
 *
 * The JSON export is for re-importing; this one is for reading and sharing
 * outside the app.
 */
export const exportChatSessionAsMarkdown = async (
  sessionId: string,
): Promise<void> => {
  try {
    const sessionData = await chatSessionRepository.getSessionById(sessionId);
    if (!sessionData) {
      throw new Error('Session not found');
    }

    const {session, messages} = sessionData;
    const exportedAt = format(new Date(), 'yyyy-MM-dd HH:mm');

    // Titles are derived from the user's own first message, so a multi-line
    // one would otherwise break out of the `#` heading and be re-parsed as
    // body markdown.
    const title = session.title.replace(/\s+/g, ' ').trim();

    const lines: string[] = [
      `# ${title}`,
      '',
      `*Exported: ${exportedAt}*`,
      '',
      '---',
      '',
    ];

    // `getSessionById` returns `position DESC` (newest first) to match the
    // inverted chat FlatList. A human-readable transcript needs chronological
    // order, so walk a reversed copy — never mutate the repository's array.
    for (const msg of [...messages].reverse()) {
      const exported = toExportedMessage(msg);
      const role = exported.author === userId ? 'User' : 'Assistant';
      lines.push(`### ${role}`, '', exported.text ?? '');

      // Multimodal messages keep their attachments in `metadata.imageUris`.
      // Note that an attachment existed, but drop the URI itself: these come
      // from react-native-image-picker's OS temp dir (Android `getCacheDir`,
      // iOS `NSTemporaryDirectory`), which is evictable — so the path resolves
      // for no reader — and on iOS embeds the app-install container UUID, which
      // has no place in a document whose purpose is being shared off-device.
      const imageUris: unknown = exported.metadata?.imageUris;
      if (Array.isArray(imageUris)) {
        imageUris.forEach(() => lines.push('', '_[image]_'));
      }

      lines.push('', '---', '');
    }

    const timestamp = format(new Date(), 'yyyy-MM-dd_HH-mm-ss');
    const sanitizedTitle = session.title
      .replace(/[^a-z0-9]/gi, '_')
      .toLowerCase();
    const filename = `chat_${sanitizedTitle}_${timestamp}.md`;

    await shareJsonData(lines.join('\n'), filename, 'text/markdown');
  } catch (error) {
    console.error('Error exporting chat session as markdown:', error);
    throw error;
  }
};

/**
 * Helper function to share text data as a file
 */
const shareJsonData = async (
  jsonData: string,
  filename: string,
  mimeType: string = 'application/json',
): Promise<void> => {
  const currentL10n = uiStore.l10n;
  try {
    // Create a temporary file
    const tempFilePath = `${RNFS.CachesDirectoryPath}/${filename}`;
    await RNFS.writeFile(tempFilePath, jsonData, 'utf8');

    // Share the file
    if (Platform.OS === 'ios') {
      // On iOS, use react-native-share
      await Share.open({
        url: `file://${tempFilePath}`,
        title: `Share ${filename}`,
        type: mimeType,
        failOnCancel: false,
      });
    } else if (Platform.OS === 'android' && Platform.Version === 29) {
      // Special handling for Android 10 (API 29)
      // Use direct sharing from temp directory instead of saving to Downloads
      try {
        await Share.open({
          url: `file://${tempFilePath}`,
          title: `Share ${filename}`,
          type: mimeType,
          failOnCancel: false,
        });
        return; // Exit early after sharing
      } catch (error) {
        console.error('Error sharing on Android 10:', error);
        throw error;
      }
    } else {
      // On Android (not API 29), handle with storage permissions
      const permissionGranted = await ensureLegacyStoragePermission();
      if (!permissionGranted) {
        // If permission denied, fall back to direct sharing
        try {
          await Share.open({
            url: `file://${tempFilePath}`,
            title: `Share ${filename}`,
            type: mimeType,
            failOnCancel: false,
          });
          return; // Exit early after sharing
        } catch (error) {
          console.error('Error sharing after permission denied:', error);
          throw error;
        }
      }

      try {
        // Save to appropriate directory based on platform
        const saveDir = getSaveDirectory();
        const savePath = `${saveDir}/${filename}`;
        await RNFS.copyFile(tempFilePath, savePath);

        // Show success message with the path
        const fileSavedMsg =
          currentL10n.components.exportUtils.fileSavedMessage.replace(
            '{{filename}}',
            filename,
          );

        Alert.alert(
          currentL10n.components.exportUtils.fileSaved,
          fileSavedMsg,
          [
            {
              text: currentL10n.components.exportUtils.share,
              onPress: async () => {
                // Use react-native-share for both platforms
                try {
                  const options = {
                    title: `Share ${filename}`,
                    message: 'PocketPal AI Chat Export',
                    url: `file://${savePath}`,
                    type: mimeType,
                    failOnCancel: false,
                  };

                  await Share.open(options);
                } catch (error) {
                  const shareError = error as any;
                  console.error('Error sharing file:', shareError);

                  // Fallback to sharing content directly if file sharing fails
                  if (shareError.message !== 'User did not share') {
                    try {
                      await Share.open({
                        title: `Share ${filename}`,
                        message: jsonData,
                      });
                    } catch (err) {
                      const fallbackError = err as any;
                      console.error(
                        'Error with fallback sharing:',
                        fallbackError,
                      );
                      // Ignore cancellation errors
                      if (fallbackError.message !== 'User did not share') {
                        Alert.alert(
                          currentL10n.components.exportUtils.shareError,
                          currentL10n.components.exportUtils.shareErrorMessage,
                          [{text: currentL10n.components.exportUtils.ok}],
                        );
                      }
                    }
                  }
                }
              },
            },
            {text: currentL10n.components.exportUtils.ok},
          ],
        );
      } catch (error) {
        console.error('Error saving to Downloads:', error);

        // Fallback to just sharing the file content
        Alert.alert(
          currentL10n.components.exportUtils.saveOptions,
          currentL10n.components.exportUtils.saveOptionsMessage,
          [
            {
              text: currentL10n.components.exportUtils.share,
              onPress: async () => {
                // For fallback, share the file content directly
                try {
                  await Share.open({
                    title: `Share ${filename}`,
                    message: jsonData,
                  });
                } catch (err) {
                  const shareError = err as any;
                  console.error('Error sharing content:', shareError);
                  // Ignore cancellation errors
                  if (shareError.message !== 'User did not share') {
                    Alert.alert(
                      currentL10n.components.exportUtils.shareError,
                      currentL10n.components.exportUtils
                        .shareContentErrorMessage,
                      [{text: currentL10n.components.exportUtils.ok}],
                    );
                  }
                }
              },
            },
            {text: currentL10n.components.exportUtils.cancel},
          ],
        );
      }
    }
  } catch (error: any) {
    console.error('Error sharing JSON data:', error);

    // Show a more user-friendly error message
    Alert.alert(
      currentL10n.components.exportUtils.exportError,
      currentL10n.components.exportUtils.exportErrorMessage,
      [{text: currentL10n.components.exportUtils.ok}],
    );

    throw error;
  }
};

/**
 * Get the appropriate directory for saving files
 * @returns The path to the directory
 */
const getSaveDirectory = (): string => {
  if (Platform.OS === 'ios') {
    return RNFS.DocumentDirectoryPath;
  } else {
    return RNFS.DownloadDirectoryPath;
  }
};

// ---------------------------------------------------------------------------
// SRK: export a chat as a print-ready Word document (large, dark fonts).
// Word, WPS, Google Docs and LibreOffice open HTML-based .doc files; from
// there it can be saved as .docx or PDF.
// ---------------------------------------------------------------------------
const srkEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const srkInline = (s: string) =>
  srkEscape(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');

export const srkMarkdownToHtml = (md: string): string => {
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  const closeList = () => {
    if (list) {
      out.push(`</${list}>`);
      list = null;
    }
  };
  for (const raw of md.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (h) {
      closeList();
      const level = Math.min(h[1].length + 1, 4);
      out.push(`<h${level}>${srkInline(h[2])}</h${level}>`);
    } else if (ul) {
      if (list !== 'ul') {
        closeList();
        out.push('<ul>');
        list = 'ul';
      }
      out.push(`<li>${srkInline(ul[1])}</li>`);
    } else if (ol) {
      if (list !== 'ol') {
        closeList();
        out.push('<ol>');
        list = 'ol';
      }
      out.push(`<li>${srkInline(ol[1])}</li>`);
    } else if (!line.trim()) {
      closeList();
    } else if (/^\|.*\|$/.test(line.trim())) {
      closeList();
      if (/^\|[\s:|-]+\|$/.test(line.trim())) {
        continue;
      }
      const cells = line.trim().slice(1, -1).split('|');
      out.push(
        `<table><tr>${cells.map(c => `<td>${srkInline(c.trim())}</td>`).join('')}</tr></table>`,
      );
    } else {
      closeList();
      out.push(`<p>${srkInline(line)}</p>`);
    }
  }
  closeList();
  return out.join('\n');
};

export const exportChatSessionAsWord = async (
  sessionId: string,
): Promise<void> => {
  const sessionData = await chatSessionRepository.getSessionById(sessionId);
  if (!sessionData) {
    throw new Error('Session not found');
  }
  const {session, messages} = sessionData;
  const title = session.title.replace(/\s+/g, ' ').trim();
  const body: string[] = [];
  for (const msg of [...messages].reverse()) {
    const exported = toExportedMessage(msg);
    const isUser = exported.author === userId;
    body.push(
      `<div class="${isUser ? 'q' : 'a'}"><div class="role">${
        isUser ? 'Question' : 'Answer'
      }</div>${srkMarkdownToHtml(exported.text ?? '')}</div>`,
    );
  }
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${srkEscape(
    title,
  )}</title><style>
body{font-family:Calibri,Arial,sans-serif;font-size:14pt;color:#000000;line-height:1.5}
h1{font-size:22pt;color:#0B2545}h2{font-size:18pt;color:#0B2545}h3{font-size:16pt;color:#0B2545}h4{font-size:15pt;color:#0B2545}
.role{font-weight:bold;font-size:12pt;color:#9A6700;text-transform:uppercase;margin-top:12pt}
.q{background:#F2F5FA;padding:6pt;border-left:4pt solid #0B2545}
td{border:1px solid #000;padding:4pt;font-size:13pt}table{border-collapse:collapse}
.foot{font-size:10pt;color:#333333;margin-top:24pt}
</style></head><body><h1>${srkEscape(title)}</h1>${body.join(
    '\n',
  )}<p class="foot">Made with SRK Local AI · ${format(
    new Date(),
    'dd MMM yyyy',
  )}</p></body></html>`;
  const timestamp = format(new Date(), 'yyyy-MM-dd_HH-mm');
  const safe = title.replace(/[^a-z0-9]+/gi, '_').slice(0, 40) || 'chat';
  await shareJsonData(
    html,
    `SRK_${safe}_${timestamp}.doc`,
    'application/msword',
  );
};
