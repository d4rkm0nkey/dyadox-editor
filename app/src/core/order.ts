// Order in the file tree: `order: [A, B, "C, with comma"]` in the front matter of the page that owns the entries.
// Pure text functions (without store) so they can be tested on their own.

const FM_RE = /^---\n([\s\S]*?)\n---(?:\n|$)/;
const ORDER_RE = /^order:\s*\[(.*)\]\s*$/m;

/** Reads the list from `order: [...]`; null if there is none. */
export function readOrder(text: string | undefined): string[] | null {
  const fm = text && FM_RE.exec(text);
  if (!fm) return null;
  const o = ORDER_RE.exec(fm[1]);
  if (!o) return null;
  const out: string[] = [];
  const item = /\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([^,]*?))\s*(?:,|$)/y;
  let m: RegExpExecArray | null;
  while (item.lastIndex < o[1].length && (m = item.exec(o[1]))) {
    const v = m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : (m[2] ?? m[3] ?? '');
    if (v) out.push(v);
    if (m[0] === '') break;
  }
  return out;
}

function quote(name: string): string {
  return /^[^,"'\[\]\s](?:[^,"\[\]]*[^,"\[\]\s])?$/.test(name) ? name : `"${name.replace(/["\\]/g, '\\$&')}"`;
}

/** Sets `order: [...]` in the front matter; creates the front matter or line if needed. */
export function writeOrder(text: string, names: string[]): string {
  const line = `order: [${names.map(quote).join(', ')}]`;
  const fm = FM_RE.exec(text);
  if (!fm) return `---\n${line}\n---\n${text.startsWith('\n') ? '' : '\n'}${text}`;
  const body = ORDER_RE.test(fm[1]) ? fm[1].replace(ORDER_RE, line) : `${fm[1]}\n${line}`;
  return text.slice(0, 4) + body + text.slice(4 + fm[1].length);
}

/**
 * New order when `name` moves by `delta` within `siblings` (the order currently shown).
 * Entries of the old list that are not siblings (e.g. page elements) are kept at the end.
 * null if it cannot move further.
 */
export function shiftOrder(siblings: string[], name: string, delta: -1 | 1, old: string[] | null): string[] | null {
  const i = siblings.indexOf(name);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= siblings.length) return null;
  const next = [...siblings];
  [next[i], next[j]] = [next[j], next[i]];
  const keep = (old ?? []).filter((n) => !siblings.includes(n));
  return [...next, ...keep];
}
