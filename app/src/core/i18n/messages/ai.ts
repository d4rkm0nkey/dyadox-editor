// Messages: AI assistant (src/ai).
// Keys are camelCase without dots and start with a short topic, e.g. paletteTitle, saveFailed.
// en is the reference; de must contain every key (checked by npm run typecheck).
// Only texts the user sees belong here. Prompts, tool descriptions and tool results for the model are
// fixed English in src/ai and are not translated.
import type { Messages, Translation } from '../types';

export const en = {
  // assistant (src/ai/assistant.ts)
  noAiHits: 'No AI connected. Matching pages:',
  noAiNoHits: 'No AI connected, and I found no matching page.',
  abortedAfterRounds: 'Stopped after {n} steps without an answer.',
  stopped: 'Stopped.',

  // tool calls as shown in the chat (src/ai/tools.ts)
  callListPages: 'Read the page tree',
  callSearch: 'Searched: “{query}”',
  callOutline: 'Outline of {page}',
  callReadSection: 'Read: {page} › {section}',
  callReadLines: 'Read: {page}, lines {from}–{to}',
  callReplaceText: 'Changed: {page}',
  callReplaceSection: 'Section replaced: {page} › {section}',
  callInsert: 'Inserted: {page}',
  callInsertSection: 'Inserted: {page} › {section}',
  callCreatePage: 'New page: {path}',
  searchDiagramHeading: 'Diagram {title}',

  // change set (src/ai/changes.ts)
  conflictCreated: 'The page has been created by someone else in the meantime.',
  conflictGone: 'The page no longer exists.',
  conflictChanged: 'The page has been changed at this place in the meantime. Discard the suggestion and ask the AI again.',

  // connection (src/ai/llm.ts)
  presetOllamaHint: 'local, free; model e.g. qwen3:8b or llama3.1',
  presetLmStudioHint: 'local, free; start the server in LM Studio',
  presetOpenAiHint: 'needs an API key; model e.g. gpt-4.1-mini',
  llmError: 'Error from the AI',

  // answers (src/ai/links.ts)
  linkPageNotFound: 'Page not found: {href}',
} satisfies Messages;

export const de: Translation<typeof en> = {
  noAiHits: 'Keine KI verbunden. Passende Seiten:',
  noAiNoHits: 'Keine KI verbunden, und ich habe keine passende Seite gefunden.',
  abortedAfterRounds: 'Abgebrochen nach {n} Schritten ohne Antwort.',
  stopped: 'Angehalten.',

  callListPages: 'Seitenbaum gelesen',
  callSearch: 'Gesucht: „{query}“',
  callOutline: 'Gliederung von {page}',
  callReadSection: 'Gelesen: {page} › {section}',
  callReadLines: 'Gelesen: {page}, Z. {from}–{to}',
  callReplaceText: 'Geändert: {page}',
  callReplaceSection: 'Abschnitt ersetzt: {page} › {section}',
  callInsert: 'Eingefügt: {page}',
  callInsertSection: 'Eingefügt: {page} › {section}',
  callCreatePage: 'Neue Seite: {path}',
  searchDiagramHeading: 'Darstellung {title}',

  conflictCreated: 'Die Seite wurde inzwischen von jemand anderem angelegt.',
  conflictGone: 'Die Seite gibt es nicht mehr.',
  conflictChanged: 'Die Seite wurde inzwischen an dieser Stelle geändert. Verwirf den Vorschlag und bitte die KI erneut darum.',

  presetOllamaHint: 'lokal, kostenlos; Modell z. B. qwen3:8b oder llama3.1',
  presetLmStudioHint: 'lokal, kostenlos; Server in LM Studio starten',
  presetOpenAiHint: 'braucht API-Schlüssel; Modell z. B. gpt-4.1-mini',
  llmError: 'Fehler der KI',

  linkPageNotFound: 'Seite nicht gefunden: {href}',
};
