// Code blocks: evaluate the info string after ``` and find fenced code in the text. Purely functional
// (no dependency on editor or DOM), so that Live Preview, reading mode, rendering and tests
// use the same code (docs/20-wiki-luecken.md, section 5).
//
//   ```ts title="Program.cs" {3-5,9} lines collapse
//   ```diff ts            → colors + and −, additionally highlights TypeScript
//   ```bash collapse=false
//
// GitLab and Obsidian only take the first word as the language, the rest does no harm there.

export interface CodeInfo {
  /** Language for highlighting ('' = none). For ```diff ts the actual language ('ts'). */
  lang: string;
  /** Color +/− at the start of a line (```diff …). */
  diff: boolean;
  /** File name for the header line (title="Program.cs"). */
  title?: string;
  /** Marked lines (1-based, ascending, without duplicates). */
  marks: number[];
  /** Line numbers: true/false explicitly, undefined = default (from COLLAPSE_FROM lines). */
  lines?: boolean;
  /** Collapse: true/false explicitly, undefined = default (from COLLAPSE_FROM lines). */
  collapse?: boolean;
}

/** From this many lines on a block is collapsed and has line numbers (unless stated otherwise). */
export const COLLAPSE_FROM = 16;
/** This many lines stay visible in a collapsed block. */
export const COLLAPSED_LINES = 8;

const FLAGS = new Set(['lines', 'collapse', 'diff']);

/** Splits the info string into words; quotes keep spaces together. */
function tokens(info: string): string[] {
  const out: string[] = [];
  const re = /\{[^}]*\}|[^\s"'{=]+(?:=(?:"[^"]*"|'[^']*'|[^\s{]*))?|"[^"]*"|'[^']*'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(info))) out.push(m[0]);
  return out;
}

function unquote(v: string): string {
  return /^(["']).*\1$/.test(v) ? v.slice(1, -1) : v;
}

function bool(v: string | undefined): boolean | undefined {
  if (v === undefined || v === '' || v === 'true') return true;
  if (v === 'false' || v === '0' || v === 'no') return false;
  return undefined;
}

/**
 * Line list like "3-5,9" → [3, 4, 5, 9]. Invalid parts are skipped; very large ranges
 * are capped so that a typo ("1-99999999") does not hang anything.
 */
export function parseLineList(s: string): number[] {
  const set = new Set<number>();
  for (const part of s.split(',')) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part);
    if (!m) continue;
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    const lo = Math.min(a, b), hi = Math.min(Math.max(a, b), lo + 10000);
    for (let i = Math.max(1, lo); i <= hi; i++) set.add(i);
  }
  return [...set].sort((x, y) => x - y);
}

/** A line range for <code-file lines="40-72">: "40-72", "40" (one line), "40-" (to the end). */
export function parseLineRange(s: string | undefined): { from: number; to: number } | null {
  if (!s) return null;
  const m = /^\s*(\d+)\s*(?:(-)\s*(\d*))?\s*$/.exec(s);
  if (!m) return null;
  const from = Math.max(1, Number(m[1]));
  const to = m[2] ? (m[3] ? Number(m[3]) : Infinity) : from;
  return to < from ? { from: to, to: from } : { from, to };
}

export function parseInfo(info: string): CodeInfo {
  const out: CodeInfo = { lang: '', diff: false, marks: [] };
  const words: string[] = [];
  for (let tok of tokens(info.trim())) {
    // {3-5} may also be attached directly to the language: ```ts{3-5}
    const brace = /^([^{]*)(\{[^}]*\})$/.exec(tok);
    if (brace) {
      out.marks = parseLineList(brace[2].slice(1, -1));
      tok = brace[1];
      if (!tok) continue;
    }
    const kv = /^([\w-]+)=(.*)$/.exec(tok);
    const key = (kv ? kv[1] : tok).toLowerCase();
    const val = kv ? unquote(kv[2]) : undefined;
    if (key === 'title' || key === 'file' || key === 'filename') { if (val) out.title = val; continue; }
    if (key === 'lines' || key === 'linenums' || key === 'showlinenumbers') { out.lines = bool(val) ?? out.lines; continue; }
    if (key === 'collapse' || key === 'collapsed') { out.collapse = bool(val) ?? out.collapse; continue; }
    if (kv) continue;  // unknown option: skip silently
    words.push(unquote(tok));
  }
  if (words[0]?.toLowerCase() === 'diff') {
    out.diff = true;
    const next = words[1];
    out.lang = next && !FLAGS.has(next.toLowerCase()) ? next : 'diff';
  } else {
    out.lang = words[0] ?? '';
  }
  return out;
}

/** Show line numbers? `lines` wins, otherwise from COLLAPSE_FROM lines. */
export function showLineNumbers(info: CodeInfo, count: number): boolean {
  return info.lines ?? count >= COLLAPSE_FROM;
}

/** Is the block collapsed initially? `collapse` wins, otherwise from COLLAPSE_FROM lines. Never for blocks that are too short. */
export function startsCollapsed(info: CodeInfo, count: number): boolean {
  if (count <= COLLAPSED_LINES + 1) return false;
  return info.collapse ?? count >= COLLAPSE_FROM;
}

/** Kind of a line in a diff block. Header lines (+++/---) do not count as a change. */
export function diffKind(line: string): 'add' | 'del' | null {
  if (line.startsWith('+++') || line.startsWith('---')) return null;
  if (line.startsWith('+')) return 'add';
  if (line.startsWith('-')) return 'del';
  return null;
}

// ---------------------------------------------------------------------------------------------
// Find fenced code in the text (line based, like segment() in scan.ts)

export interface Fence {
  /** Start of the opening line */
  from: number;
  /** End of the opening line (without \n) */
  openEnd: number;
  /** Start of the closing line; -1 if the block is not closed */
  closeFrom: number;
  /** End of the block (end of the closing line or of the text, without \n) */
  to: number;
  /** Info string after ``` */
  info: string;
  /** Starts of the content lines */
  lineStarts: number[];
}

/** All fenced code blocks in `text`; positions shifted by `offset`. */
export function findFences(text: string, offset = 0): Fence[] {
  const out: Fence[] = [];
  let open: { fence: string; from: number; openEnd: number; info: string; lineStarts: number[] } | null = null;
  let pos = 0;
  while (pos <= text.length) {
    const nl = text.indexOf('\n', pos);
    const end = nl < 0 ? text.length : nl;
    const line = text.slice(pos, end);
    if (open) {
      const c = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (c && c[1][0] === open.fence[0] && c[1].length >= open.fence.length) {
        out.push({ from: open.from + offset, openEnd: open.openEnd + offset, closeFrom: pos + offset, to: end + offset, info: open.info, lineStarts: open.lineStarts.map((p) => p + offset) });
        open = null;
      } else if (nl >= 0 || line) {
        open.lineStarts.push(pos);
      }
    } else {
      const o = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      // With ``` the info string must not contain ` (CommonMark)
      if (o && !(o[1][0] === '`' && o[2].includes('`'))) open = { fence: o[1], from: pos, openEnd: end, info: o[2].trim(), lineStarts: [] };
    }
    if (nl < 0) break;
    pos = nl + 1;
  }
  if (open) out.push({ from: open.from + offset, openEnd: open.openEnd + offset, closeFrom: -1, to: text.length + offset, info: open.info, lineStarts: open.lineStarts.map((p) => p + offset) });
  return out;
}

/** Content of a block without the fences (for copying). */
export function fenceBody(text: string, f: Fence, offset = 0): string {
  if (!f.lineStarts.length) return '';
  const start = f.lineStarts[0] - offset;
  const end = (f.closeFrom < 0 ? f.to : f.closeFrom - 1) - offset;
  return text.slice(start, Math.max(start, end));
}
