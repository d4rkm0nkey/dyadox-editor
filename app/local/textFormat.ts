// Text files of the person's computer as the editor needs them, and back. Shared by the web app (PWA) and the desktop
// app for local files. The editor only knows lines that end in \n: written back as they are, a file from Windows would
// change in every line. Here line endings and the byte order mark are taken off when reading and put back when writing,
// so unchanged text gives the same bytes and a changed line changes only itself.
//
// What cannot be written back exactly opens for reading only, with a reason as a code; the caller words it. No DOM and
// no Node here: only TextDecoder, TextEncoder and Web Crypto, which browsers, web views and Node all have.

export interface TextFormat {
  /** The file starts with the UTF-8 byte order mark. */
  bom: boolean;
  eol: '\n' | '\r\n' | '\r';
}

/** Why a file opens for reading only. */
export type ReadOnlyReason =
  /** Several kinds of line endings: which one a line had is lost in the editor. */
  | 'mixed-eol'
  /** UTF-16, with or without byte order mark. The text is shown. */
  | 'utf-16'
  /** Neither UTF-8 nor UTF-16, e.g. Windows-1252. The text is shown with � for what could not be read. */
  | 'encoding'
  /** Not a text at all; `text` is empty. */
  | 'binary';

export type DecodedText = { text: string; format: TextFormat } & ({ editable: true; reason?: undefined } | { editable: false; reason: ReadOnlyReason });

/** What a new file gets. */
export const DEFAULT_FORMAT: TextFormat = { bom: false, eol: '\n' };

const utf8Bom = (b: Uint8Array) => b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf;

/** UTF-16 by its byte order mark, or by zero bytes on only even or only odd places (Latin text without the mark). */
function utf16Kind(b: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  if (b[0] === 0xff && b[1] === 0xfe) return 'utf-16le';
  if (b[0] === 0xfe && b[1] === 0xff) return 'utf-16be';
  const n = Math.min(b.length, 4096) & ~1;
  let even = 0, odd = 0;
  for (let i = 0; i < n; i += 2) {
    if (!b[i]) even++;
    if (!b[i + 1]) odd++;
  }
  const most = n * 0.35; // of n / 2 characters at least 70 %
  if (n >= 4 && !even && odd >= most) return 'utf-16le';
  if (n >= 4 && !odd && even >= most) return 'utf-16be';
  return null;
}

/** The line ending of the text, null if there are several kinds. Without any line break: \n. */
function eolOf(text: string): TextFormat['eol'] | null {
  let found: TextFormat['eol'] | undefined;
  for (const [eol] of text.matchAll(/\r\n|\r|\n/g)) {
    if (found && found !== eol) return null;
    found = eol as TextFormat['eol'];
  }
  return found ?? '\n';
}

const toLf = (text: string) => text.replace(/\r\n?/g, '\n');

export function decodeText(bytes: Uint8Array): DecodedText {
  const wide = utf16Kind(bytes);
  if (wide) {
    const text = new TextDecoder(wide).decode(bytes);
    if (text.includes('\0')) return { text: '', format: DEFAULT_FORMAT, editable: false, reason: 'binary' };
    return { text: toLf(text), format: { bom: false, eol: eolOf(text) ?? '\n' }, editable: false, reason: 'utf-16' };
  }
  if (bytes.includes(0)) return { text: '', format: DEFAULT_FORMAT, editable: false, reason: 'binary' };
  const bom = utf8Bom(bytes);
  const body = bom ? bytes.subarray(3) : bytes;
  let text: string;
  try {
    // ignoreBOM: a second mark is content and must not vanish
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
  } catch {
    const lossy = new TextDecoder('utf-8', { ignoreBOM: true }).decode(body);
    return { text: toLf(lossy), format: { bom, eol: eolOf(lossy) ?? '\n' }, editable: false, reason: 'encoding' };
  }
  const eol = eolOf(text);
  if (!eol) return { text: toLf(text), format: { bom, eol: '\n' }, editable: false, reason: 'mixed-eol' };
  return { text: eol === '\n' ? text : toLf(text), format: { bom, eol }, editable: true };
}

/** The bytes for the file. Every line break of `text` becomes the one of the format. */
export function encodeText(text: string, format: TextFormat = DEFAULT_FORMAT): Uint8Array<ArrayBuffer> {
  const lines = toLf(text);
  return new TextEncoder().encode((format.bom ? '\ufeff' : '') + (format.eol === '\n' ? lines : lines.replaceAll('\n', format.eol)));
}

/**
 * Version of a content (SHA-256 of the bytes, hex) for Backend.readText and writeText: equal content is the same version,
 * whatever the time stamp says. Needs a secure context (https, localhost, the desktop app), like the file access itself.
 */
export async function contentVersion(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return Array.from(hash, (x) => x.toString(16).padStart(2, '0')).join('');
}
