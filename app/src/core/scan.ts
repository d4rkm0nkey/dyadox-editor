// Scanner for the Dyadox format: finds plugin tags, HTML blocks, <part>, <style>, <script>
// including their positions in the text. Deliberately without a full HTML parser: positions must stay exact,
// so that editors can write back minimal changes.

export interface Attr { name: string; value: string }

export interface TagMatch {
  name: string;          // as written (e.g. "c4-context")
  attrs: Attr[];
  outerStart: number;    // position of "<"
  innerStart: number;    // directly after ">"
  innerEnd: number;      // position of "</name>"
  outerEnd: number;      // directly after "</name>"
  selfClosing: boolean;
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'pre']);
/** Components without content whose closing tag may be missing (<code-file src="…">). */
const OPTIONAL_CLOSE = new Set(['code-file', 'sd-code-file']);

const ATTR_RE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

export function parseAttrs(s: string): Attr[] {
  return [...s.matchAll(ATTR_RE)].map((m) => ({ name: m[1], value: unescapeAttr(m[2] ?? m[3] ?? m[4] ?? '') }));
}

/** Attributes of the opening tag at `el` with their places in the text: all of `name="value"`, and the value alone. */
export function attrSpans(text: string, el: Pick<TagMatch, 'name' | 'outerStart' | 'innerStart'>): { name: string; from: number; to: number; valueFrom: number; valueTo: number }[] {
  const base = el.outerStart + 1 + el.name.length;
  return [...text.slice(base, el.innerStart - 1).matchAll(ATTR_RE)].map((m) => {
    const from = base + m.index, to = from + m[0].length;
    const quoted = m[2] !== undefined || m[3] !== undefined;
    const valueTo = quoted ? to - 1 : to;
    return { name: m[1], from, to, valueFrom: valueTo - (m[2] ?? m[3] ?? m[4] ?? '').length, valueTo };
  });
}

export function unescapeAttr(v: string): string {
  return v.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

export function escapeAttr(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

export function attr(attrs: Attr[], name: string): string | undefined {
  return attrs.find((a) => a.name === name)?.value;
}

export function buildOpenTag(name: string, attrs: Attr[]): string {
  const a = attrs.map((x) => (x.value === '' && x.name !== 'value' ? ` ${x.name}` : ` ${x.name}="${escapeAttr(x.value)}"`)).join('');
  return `<${name}${a}>`;
}

const OPEN_RE = /<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s=/>"']+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*(\/?)>/y;

/** Reads an opening tag exactly at position `pos`. */
export function readOpenTag(text: string, pos: number): { name: string; attrs: Attr[]; end: number; selfClosing: boolean } | null {
  OPEN_RE.lastIndex = pos;
  const m = OPEN_RE.exec(text);
  if (!m) return null;
  return { name: m[1], attrs: parseAttrs(m[2]), end: OPEN_RE.lastIndex, selfClosing: m[3] === '/' };
}

/** Finds the matching closing tag, counting nesting of the same name. */
export function findClose(text: string, name: string, from: number): { innerEnd: number; outerEnd: number } | null {
  const lname = name.toLowerCase();
  if (RAW_TEXT.has(lname)) {
    const i = text.toLowerCase().indexOf(`</${lname}`, from);
    if (i < 0) return null;
    const e = text.indexOf('>', i);
    return { innerEnd: i, outerEnd: e < 0 ? text.length : e + 1 };
  }
  const re = new RegExp(`<(/?)${escapeRe(name)}(?=[\\s/>])`, 'gi');
  re.lastIndex = from;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[1]) {
      depth--;
      if (depth === 0) {
        const e = text.indexOf('>', m.index);
        return { innerEnd: m.index, outerEnd: e < 0 ? text.length : e + 1 };
      }
    } else {
      // The self-closing variant does not count as nesting
      const t = readOpenTag(text, m.index);
      if (t && !t.selfClosing) depth++;
    }
  }
  return null;
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Reads a complete element from `pos` (opening tag to closing tag). */
export function readElement(text: string, pos: number): TagMatch | null {
  const open = readOpenTag(text, pos);
  if (!open) return null;
  if (open.selfClosing || VOID.has(open.name.toLowerCase())) {
    return { name: open.name, attrs: open.attrs, outerStart: pos, innerStart: open.end, innerEnd: open.end, outerEnd: open.end, selfClosing: true };
  }
  const close = findClose(text, open.name, open.end);
  if (!close && OPTIONAL_CLOSE.has(open.name.toLowerCase())) {
    return { name: open.name, attrs: open.attrs, outerStart: pos, innerStart: open.end, innerEnd: open.end, outerEnd: open.end, selfClosing: true };
  }
  if (!close) return { name: open.name, attrs: open.attrs, outerStart: pos, innerStart: open.end, innerEnd: text.length, outerEnd: text.length, selfClosing: false };
  return { name: open.name, attrs: open.attrs, outerStart: pos, innerStart: open.end, innerEnd: close.innerEnd, outerEnd: close.outerEnd, selfClosing: false };
}

/** All elements with one of the names, top level only (not inside other matches), from any position. */
export function findElements(text: string, isMatch: (name: string) => boolean, from = 0, to = text.length): TagMatch[] {
  const out: TagMatch[] = [];
  let i = from;
  while (i < to) {
    const lt = text.indexOf('<', i);
    if (lt < 0 || lt >= to) break;
    if (text.startsWith('<!--', lt)) {
      const e = text.indexOf('-->', lt + 4);
      i = e < 0 ? to : e + 3;
      continue;
    }
    const open = readOpenTag(text, lt);
    if (!open) { i = lt + 1; continue; }
    const lname = open.name.toLowerCase();
    if (isMatch(open.name)) {
      const el = readElement(text, lt)!;
      out.push(el);
      i = el.outerEnd;
      continue;
    }
    if (RAW_TEXT.has(lname)) {
      const close = findClose(text, lname, open.end);
      i = close ? close.outerEnd : to;
      continue;
    }
    i = open.end;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Segmentation of a file into Markdown, HTML and plugin blocks (top level only, line based)

/**
 * Collapsible section `<details>` (FORMAT.md, "Collapsible sections"). Unlike other HTML blocks it is
 * transparent: only the head (`<details>` including `<summary>…</summary>`) and the line with `</details>` are HTML, the
 * content in between is normal Markdown with components, code blocks and further `<details>`. GitLab and GitHub
 * show it the same way. All positions absolute in the text; without `</details>` (e.g. while typing) `closeStart` is -1.
 */
export interface DetailsBlock {
  start: number;         // start of the head line
  headEnd: number;       // after the head line (incl. \n): the content starts here
  summary: string | null;
  open: boolean;         // <details open>: initially expanded
  closeStart: number;    // start of the line with </details>, otherwise -1
  closeEnd: number;      // after that line (incl. \n), otherwise -1
}

/**
 * Reads a transparent `<details>` block whose head starts at `lt`. It is only transparent if the line ends after the
 * head and `</details>` stands alone at the start of a line; otherwise (everything on one line or similar) null, and the
 * block stays an ordinary HTML block.
 */
export function readDetails(text: string, lt: number): DetailsBlock | null {
  const open = readOpenTag(text, lt);
  if (!open || open.name.toLowerCase() !== 'details' || open.selfClosing) return null;
  let head = open.end;
  let summary: string | null = null;
  const ws = /\s*/y;
  ws.lastIndex = open.end;
  ws.exec(text);
  const s = /<summary(?=[\s>])/iy;
  s.lastIndex = ws.lastIndex;
  if (s.test(text)) {
    const el = readElement(text, ws.lastIndex);
    if (!el || el.innerEnd === text.length) return null;
    summary = text.slice(el.innerStart, el.innerEnd).trim();
    head = el.outerEnd;
  }
  const nl = text.indexOf('\n', head);
  if (text.slice(head, nl < 0 ? text.length : nl).trim()) return null;
  const headEnd = nl < 0 ? text.length : nl + 1;
  const start = text.lastIndexOf('\n', lt - 1) + 1;
  const isOpen = open.attrs.some((a) => a.name.toLowerCase() === 'open');
  const close = findDetailsClose(text, open.end, headEnd);
  if (!close) return { start, headEnd, summary, open: isOpen, closeStart: -1, closeEnd: -1 };
  const closeStart = text.lastIndexOf('\n', close.innerEnd - 1) + 1;
  if (closeStart < headEnd || text.slice(closeStart, close.innerEnd).trim()) return null;
  const closeEnd = endOfLine(text, close.outerEnd);
  if (closeEnd === close.outerEnd && closeEnd < text.length && text[closeEnd] !== '\n') return null;
  return { start, headEnd, summary, open: isOpen, closeStart, closeEnd };
}

/** The matching `</details>` from `from`; counts nesting, tags in code blocks (from line `body`) do not count. */
function findDetailsClose(text: string, from: number, body: number): { innerEnd: number; outerEnd: number } | null {
  const tag = /<(\/?)details(?=[\s/>])[^>]*>/gi;
  let depth = 1;
  let fence: string | null = null;
  const scan = (a: number, b: number) => {
    tag.lastIndex = a;
    let m: RegExpExecArray | null;
    while ((m = tag.exec(text)) && m.index < b) {
      if (m[1]) { if (--depth === 0) return { innerEnd: m.index, outerEnd: m.index + m[0].length }; }
      else if (!m[0].endsWith('/>')) depth++;
    }
    return null;
  };
  const first = scan(from, body);
  if (first) return first;
  for (let pos = body; pos < text.length;) {
    const nl = text.indexOf('\n', pos);
    const end = nl < 0 ? text.length : nl;
    const fm = /^\s{0,3}(```+|~~~+)/.exec(text.slice(pos, end));
    if (fence) { if (fm && fm[1][0] === fence[0] && fm[1].length >= fence.length) fence = null; }
    else if (fm) fence = fm[1];
    else { const hit = scan(pos, end); if (hit) return hit; }
    pos = end + 1;
  }
  return null;
}

export type Segment =
  | { kind: 'md'; start: number; end: number }
  | { kind: 'html'; start: number; end: number; details?: { role: 'open' | 'close'; block: DetailsBlock } }
  | { kind: 'plugin'; start: number; end: number; tag: TagMatch }
  | { kind: 'style'; start: number; end: number; tag: TagMatch }
  | { kind: 'script'; start: number; end: number; tag: TagMatch };

export const INLINE_TAGS = new Set(['a', 'abbr', 'b', 'br', 'code', 'em', 'i', 'img', 'kbd', 'mark', 's', 'small', 'span', 'strong', 'sub', 'sup', 'u', 'del', 'ins']);

export function segment(text: string, isPlugin: (name: string) => boolean): Segment[] {
  const segs: Segment[] = [];
  let mdStart = 0;
  let pos = 0;
  let fence: string | null = null;
  // Open <details>: start of the line with </details> → block
  const closes = new Map<number, DetailsBlock>();

  const flushMd = (end: number) => {
    if (end > mdStart) segs.push({ kind: 'md', start: mdStart, end });
  };

  while (pos < text.length) {
    const nl = text.indexOf('\n', pos);
    const lineEnd = nl < 0 ? text.length : nl;
    const line = text.slice(pos, lineEnd);
    const nextLine = nl < 0 ? text.length : nl + 1;

    const fm = /^\s{0,3}(```+|~~~+)/.exec(line);
    if (fence) {
      if (fm && fm[1][0] === fence[0] && fm[1].length >= fence.length) fence = null;
      pos = nextLine;
      continue;
    }
    if (fm) { fence = fm[1]; pos = nextLine; continue; }

    const close = closes.get(pos);
    if (close) {
      flushMd(pos);
      segs.push({ kind: 'html', start: pos, end: close.closeEnd, details: { role: 'close', block: close } });
      closes.delete(pos);
      pos = mdStart = close.closeEnd;
      continue;
    }

    const lead = /^ {0,3}</.exec(line);
    if (lead) {
      const lt = pos + lead[0].length - 1;
      if (text.startsWith('<!--', lt)) {
        const e = text.indexOf('-->', lt);
        const end = e < 0 ? text.length : e + 3;
        flushMd(pos);
        segs.push({ kind: 'html', start: pos, end: endOfLine(text, end) });
        pos = mdStart = endOfLine(text, end);
        continue;
      }
      const open = readOpenTag(text, lt);
      const details = open && open.name.toLowerCase() === 'details' ? readDetails(text, lt) : null;
      if (details) {
        flushMd(pos);
        segs.push({ kind: 'html', start: pos, end: details.headEnd, details: { role: 'open', block: details } });
        if (details.closeStart >= 0) closes.set(details.closeStart, details);
        pos = mdStart = details.headEnd;
        continue;
      }
      if (open && !INLINE_TAGS.has(open.name.toLowerCase())) {
        const el = readElement(text, lt)!;
        const lname = open.name.toLowerCase();
        const end = endOfLine(text, el.outerEnd);
        flushMd(pos);
        if (isPlugin(open.name)) segs.push({ kind: 'plugin', start: pos, end, tag: el });
        else if (lname === 'style') segs.push({ kind: 'style', start: pos, end, tag: el });
        else if (lname === 'script') segs.push({ kind: 'script', start: pos, end, tag: el });
        else segs.push({ kind: 'html', start: pos, end });
        pos = mdStart = end;
        continue;
      }
    }
    pos = nextLine;
  }
  flushMd(text.length);
  return segs;
}

/** Position after the end of the line (incl. \n), so that blocks span whole lines. */
function endOfLine(text: string, p: number): number {
  const nl = text.indexOf('\n', p);
  if (nl < 0) return text.length;
  // Only swallow if there is nothing but whitespace after the element up to the end of the line
  return /^\s*$/.test(text.slice(p, nl)) ? nl + 1 : p;
}

// ---------------------------------------------------------------------------------------------
// <part> in plugin contents

export interface PartMatch {
  key: string;          // for="X" → "X", name="legend" → "@legend"
  forName?: string;
  name?: string;
  tag: TagMatch;        // positions relative to the given text
}

export function findParts(raw: string): PartMatch[] {
  return findElements(raw, (n) => n.toLowerCase() === 'part').map((tag) => {
    const forName = attr(tag.attrs, 'for');
    const name = attr(tag.attrs, 'name');
    return { key: forName ?? `@${name ?? ''}`, forName, name, tag };
  });
}

/** Replaces all <part> blocks with whitespace of the same length (line breaks are kept). */
export function blankParts(raw: string, parts: PartMatch[]): string {
  let out = raw;
  for (const p of parts) {
    const s = p.tag.outerStart, e = p.tag.outerEnd;
    out = out.slice(0, s) + out.slice(s, e).replace(/[^\n]/g, ' ') + out.slice(e);
  }
  return out;
}

/** Removes common indentation. */
export function dedent(s: string): string {
  const lines = s.split('\n');
  const ind = Math.min(...lines.filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length));
  return Number.isFinite(ind) ? lines.map((l) => l.slice(ind)).join('\n') : s;
}

/**
 * Number of a line of a component's content as a person counts it, and as the source below a diagram shows it
 * (editors/sourceIndent.ts): the rest of the opening tag's line is no line of its own when nothing stands there.
 */
export const lineNumber = (raw: string, line: number): number => (/^[ \t]*\r?\n/.test(raw) ? Math.max(1, line) : line + 1);
