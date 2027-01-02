// Front matter (YAML between two lines "---" at the very beginning of a page): one place for reading and for
// line-precise changes. Pure text functions without store, so app, command line and tests share them.
//
//   frontmatterRange   where the front matter stands (whole and only the YAML part)
//   readFrontmatter    keys and values (via the package yaml), errors instead of exceptions
//   setFrontmatterValue  sets one line `key: value`, everything else stays (comments, order)
//   frontmatterLinks   values that are paths to pages (`supersedes: [0001-x.md]`), with position in the text
//
import { parse as parseYaml } from 'yaml';
import { t } from './i18n';

export interface FrontmatterRange {
  /** Start (always 0) and end of the whole front matter including the closing line and its line break */
  from: number;
  to: number;
  /** Range of the YAML between the separator lines */
  bodyFrom: number;
  bodyTo: number;
}

const HEAD = /^---[ \t]*\r?\n/;

/** Position of the front matter; null if the page has none. */
export function frontmatterRange(text: string): FrontmatterRange | null {
  const h = HEAD.exec(text);
  if (!h) return null;
  const bodyFrom = h[0].length;
  // Empty front matter: "---\n---"
  const close = /^---[ \t]*(?:\r?\n|$)/m;
  close.lastIndex = 0;
  const rest = text.slice(bodyFrom);
  const m = close.exec(rest);
  if (!m) return null;
  const bodyTo = bodyFrom + Math.max(0, m.index - (m.index > 0 && rest[m.index - 1] === '\n' ? (rest[m.index - 2] === '\r' ? 2 : 1) : 0));
  return { from: 0, to: bodyFrom + m.index + m[0].length, bodyFrom, bodyTo };
}

/**
 * Where the text of a page begins: the first line that is not blank, below the YAML header. A page opens with the
 * cursor there, usually on the heading, and not in the header that the editor hides.
 */
export function bodyStart(text: string): number {
  const from = frontmatterRange(text)?.to ?? 0;
  const blank = /^(?:[ \t]*\r?\n)*/.exec(text.slice(from))![0].length;
  return Math.min(from + blank, text.length);
}

export interface Frontmatter {
  data: Record<string, unknown>;
  /** YAML not readable (message of the parser), and where in the text if the parser says so */
  error?: string;
  at?: number;
  range: FrontmatterRange | null;
}

/** Keys and values of the front matter. Without front matter or on errors an empty object. */
export function readFrontmatter(text: string | undefined): Frontmatter {
  const range = text ? frontmatterRange(text) : null;
  if (!text || !range) return { data: {}, range };
  try {
    // Date values stay text ("2026-11-20"), otherwise yaml would return Date objects depending on the version
    const v = parseYaml(text.slice(range.bodyFrom, range.bodyTo), { schema: 'core' }) as unknown;
    if (v === null || v === undefined) return { data: {}, range };
    if (typeof v !== 'object' || Array.isArray(v)) return { data: {}, range, error: t('core.frontmatterNotMap') };
    return { data: v as Record<string, unknown>, range };
  } catch (e) {
    const { message, pos } = e as Error & { pos?: [number, number] };
    return { data: {}, range, error: message.split('\n')[0], ...(pos ? { at: Math.min(range.bodyFrom + pos[0], range.bodyTo) } : {}) };
  }
}

/** Text without front matter. */
export function withoutFrontmatter(text: string): string {
  const r = frontmatterRange(text);
  return r ? text.slice(r.to) : text;
}

/** Value as a list of texts: `a`, `[a, b]` or a YAML list; numbers become text. */
export function asList(v: unknown): string[] {
  if (v === undefined || v === null || v === '') return [];
  if (Array.isArray(v)) return v.flatMap(asList);
  if (typeof v === 'object') return [];
  return [String(v)];
}

/** Value as a single text (lists joined with commas). */
export function asText(v: unknown): string {
  return asList(v).join(', ');
}

// ---------------------------------------------------------------------------------------------
// Lines of the front matter

export interface KeyLine {
  key: string;
  /** Position of the whole line (up to the line break) and following indented lines (block lists) */
  from: number;
  to: number;
  /** Position of the value in the first line (without comment at the end) */
  valueFrom: number;
  valueTo: number;
}

/** Top-level keys with their position in the text. */
export function keyLines(text: string): KeyLine[] {
  const r = frontmatterRange(text);
  if (!r) return [];
  const out: KeyLine[] = [];
  let pos = r.bodyFrom;
  const lines = text.slice(r.bodyFrom, r.bodyTo).split('\n');
  for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    const m = /^([A-Za-z_][\w-]*)[ \t]*:(?=[ \t]|$)[ \t]*/.exec(line);
    if (m) {
      let valueTo = line.length;
      const hash = findComment(line, m[0].length);
      if (hash >= 0) valueTo = hash;
      while (valueTo > m[0].length && /[ \t]/.test(line[valueTo - 1])) valueTo--;
      out.push({ key: m[1], from: pos, to: pos + line.length, valueFrom: pos + m[0].length, valueTo: pos + valueTo });
    } else if (out.length && (/^[ \t]/.test(line) || line.trim() === '' || line.startsWith('-'))) {
      // an indented continuation or block list belongs to the last key; blank lines only if something follows
      if (line.trim()) out[out.length - 1].to = pos + line.length;
    }
    pos += raw.length + 1;
  }
  return out;
}

/** Position of a "#" that starts a YAML comment (not in quotes), otherwise -1. */
function findComment(line: string, from: number): number {
  let q: string | null = null;
  for (let i = from; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '#' && (i === 0 || /[ \t]/.test(line[i - 1]))) return i;
  }
  return -1;
}

/** Value for a YAML line: without quotes if unambiguous. */
export function yamlScalar(v: string): string {
  if (v === '') return '""';
  if (/^[\p{L}\p{N}_./][\p{L}\p{N}_./ -]*$/u.test(v) && !/^(true|false|null|yes|no|on|off|~)$/i.test(v) && !/\s$/.test(v) && !/^[\d.]+$/.test(v)) return v;
  return JSON.stringify(v);
}

/** Value for a YAML line from a text or list (list in the short form `[a, b]`). */
export function yamlValue(v: string | string[]): string {
  return Array.isArray(v) ? `[${v.map(yamlScalar).join(', ')}]` : yamlScalar(v);
}

export interface TextEdit { from: number; to: number; insert: string }

/**
 * Change that sets `key: value`. If the key exists, only its line changes (including the indented
 * continuation); otherwise a line is added at the end of the front matter, or a new front matter at the start.
 */
export function frontmatterEdit(text: string, key: string, value: string | string[]): TextEdit {
  const line = `${key}: ${yamlValue(value)}`;
  const r = frontmatterRange(text);
  if (!r) return { from: 0, to: 0, insert: `---\n${line}\n---\n${text.startsWith('\n') || text === '' ? '' : '\n'}` };
  const hit = keyLines(text).find((k) => k.key === key);
  if (hit) {
    // a comment at the end of the line stays
    const first = text.slice(hit.from, text.indexOf('\n', hit.from) < 0 ? text.length : text.indexOf('\n', hit.from)).replace(/\r$/, '');
    const comment = findComment(first, first.indexOf(':') + 1);
    const tail = comment >= 0 ? ' ' + first.slice(comment) : '';
    return { from: hit.from, to: hit.to, insert: line + tail };
  }
  if (r.bodyTo === r.bodyFrom) return { from: r.bodyFrom, to: r.bodyFrom, insert: line + '\n' };
  return { from: r.bodyTo, to: r.bodyTo, insert: '\n' + line };
}

/** Sets `key: value` in the front matter (see frontmatterEdit). */
export function setFrontmatterValue(text: string, key: string, value: string | string[]): string {
  const e = frontmatterEdit(text, key, value);
  return text.slice(0, e.from) + e.insert + text.slice(e.to);
}

/**
 * Change that removes a key including its indented continuation; a front matter that is empty afterwards is
 * removed entirely (with one blank line after it). null if the key is not there.
 */
export function frontmatterRemoveEdit(text: string, key: string): TextEdit | null {
  const hit = keyLines(text).find((k) => k.key === key);
  if (!hit) return null;
  let to = hit.to;
  if (text[to] === '\n') to++;
  const r = frontmatterRange(text)!;
  if ((text.slice(r.bodyFrom, hit.from) + text.slice(to, r.bodyTo)).trim()) return { from: hit.from, to, insert: '' };
  return { from: 0, to: text[r.to] === '\n' ? r.to + 1 : r.to, insert: '' };
}

/** Removes a key (see frontmatterRemoveEdit). */
export function removeFrontmatterKey(text: string, key: string): string {
  const e = frontmatterRemoveEdit(text, key);
  return e ? text.slice(0, e.from) + text.slice(e.to) : text;
}

// ---------------------------------------------------------------------------------------------
// Links in the front matter

export interface FrontmatterLink { key: string; raw: string; start: number; end: number }

/** Is a value in the front matter a link to a page? Ends with .md (anchor allowed), not a URL. */
export function isPageValue(v: string): boolean {
  return /\.(?:md|markdown|mdown|mkd)(?:#[^\s]*)?$/i.test(v) && !v.includes('://') && !/[*?{}\[\]]/.test(v);
}

/**
 * Values in the front matter that are paths to pages: `key: a.md`, `key: [a.md, "b c.md"]` and block lists
 * (`  - a.md`). Position without quotes, so rewriting replaces only the path.
 */
export function frontmatterLinks(text: string): FrontmatterLink[] {
  const out: FrontmatterLink[] = [];
  const r = frontmatterRange(text);
  if (!r) return out;
  for (const k of keyLines(text)) {
    if (k.key === 'covers' || k.key === 'order') continue;
    // first line: value or flow list; following lines: block list
    const region = text.slice(k.valueFrom, k.to);
    const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|([^,\[\]\s"'#][^,\[\]"'#\n]*?)(?=\s*(?:[,\]\n]|$|\s#))/g;
    let lineStart = 0;
    for (const line of region.split('\n')) {
      const isFirst = lineStart === 0;
      const body = isFirst ? line : line.replace(/^[ \t]*-[ \t]*/, (m) => ' '.repeat(m.length));
      if (!isFirst && !/^[ \t]*-/.test(line)) { lineStart += line.length + 1; continue; }
      const c = findComment(body, 0);
      const scan = c >= 0 ? body.slice(0, c) : body;
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(scan))) {
        const value = (m[1] ?? m[2] ?? m[3] ?? '').trim();
        if (!value || !isPageValue(value)) continue;
        const inner = m[1] !== undefined || m[2] !== undefined ? 1 : 0;
        const start = k.valueFrom + lineStart + m.index + inner;
        out.push({ key: k.key, raw: value, start, end: start + value.length });
      }
      lineStart += line.length + 1;
    }
  }
  return out;
}
