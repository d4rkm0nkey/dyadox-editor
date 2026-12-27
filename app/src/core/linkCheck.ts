// Link checker: pure functions without browser and store, so that the app and `dyadox check` use the same code.
//
//   linksIn          links of a file (Markdown, src/href, <code-file>) with their position in the text
//   headingsOf       headings with anchor (slug like GitLab, render.ts renders the same way)
//   linkProblem      What is wrong with a link? (target missing, section missing, lines missing)
//   checkLinks       check the whole documentation: input = paths + texts, output = findings with suggestion
//   suggestTarget    "Did you mean …?" (fuzzyScore + typo distance)
//   relinkText       rewrite links after renaming/moving (ops.ts and renames from outside)
//   pairRenames      unlink + add shortly after each other → rename from outside (git mv, file manager)
//
// Messages of findings are user-facing texts (t()); the finding codes (LinkIssue.code) are fixed English IDs.
import { ext, dirname, basename, stem, resolveLink, relativeFrom, encodeLinkPath, isOutside, isPage } from './paths';
import { findFences, parseLineRange } from './codeInfo';
import { fuzzyScore } from './keys';
import { frontmatterLinks, frontmatterRange } from './frontmatter';
import { t } from './i18n';

export interface LinkRef {
  from: string;
  target: string;
  start: number;
  end: number;
  raw: string;
  /**
   * Embedded code (<code-file src="…">): the target may lie outside the space ("../src/X.cs").
   * Page header: value like `supersedes: [0001-x.md]` (core/frontmatter.ts), rewritten without percent encoding.
   */
  kind?: 'code-file' | 'frontmatter';
  /** Key in the page header (only for kind 'frontmatter') */
  key?: string;
  /** lines="40-72" at <code-file>, or "#L40-L72" at a Markdown link to code (lineAnchor) */
  lines?: string;
  /** Only for broken links where the target exists but does not fit (e.g. line range, section). */
  problem?: string;
  /** Anchor after "#" (decoded), e.g. "gutschrift" */
  anchor?: string;
  /** Markdown link: whole range `[Text](target)` or `![Text](target)` and the link text */
  fullStart?: number;
  fullEnd?: number;
  label?: string;
  image?: boolean;
}

const LINK_RE = /(!?)\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|\b(?:src|href)\s*=\s*"([^"]+)"/g;
const CODE_FILE_RE = /<code-file\b[^>]*>/gi;

/** Is `pos` in inline code (`…`) or a code block? There links are only examples. */
function inCode(text: string, pos: number, fences: { from: number; to: number }[]): boolean {
  if (fences.some((f) => pos >= f.from && pos <= f.to)) return true;
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  return ((text.slice(lineStart, pos).match(/`/g) ?? []).length % 2) === 1;
}

function anchorOf(raw: string): string | undefined {
  const i = raw.indexOf('#');
  if (i < 0) return undefined;
  const a = raw.slice(i + 1);
  if (!a) return undefined;
  try { return decodeURIComponent(a); } catch { return a; }
}

/** Lines of a link to code as GitHub and GitLab write them: "#L42", "#L40-L72", "#L40-72" → "42", "40-72". */
export function lineAnchor(anchor: string | undefined): string | undefined {
  const m = /^L(\d+)(?:-L?(\d+))?$/.exec(anchor ?? '');
  return m ? (m[2] ? `${m[1]}-${m[2]}` : m[1]) : undefined;
}

/** Everything from "#" or "?" (kept when rewriting). */
export function linkSuffix(raw: string): string {
  const i = raw.search(/[#?]/);
  return i < 0 ? '' : raw.slice(i);
}

/**
 * Links of a file. With `selfAnchors` also pure anchors to the page itself (`[x](#section)`),
 * then `target` is the file itself (only for checking, not for rewriting).
 */
export function linksIn(file: string, text: string, opts: { selfAnchors?: boolean } = {}): LinkRef[] {
  const out: LinkRef[] = [];
  // Paths in the page header (supersedes: [0001-x.md]); otherwise the header contains no links
  const head = isPage(file) ? frontmatterRange(text) : null;
  if (head) {
    for (const f of frontmatterLinks(text)) {
      const target = resolveLink(file, f.raw);
      if (!target) continue;
      const l: LinkRef = { from: file, target, start: f.start, end: f.end, raw: f.raw, kind: 'frontmatter', key: f.key };
      const anchor = anchorOf(f.raw);
      if (anchor) l.anchor = anchor;
      out.push(l);
    }
  }
  const fences = findFences(text);
  // <code-file src="…" lines="…"> first: own resolution (may point out of the space)
  const tags: [number, number][] = [];
  CODE_FILE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CODE_FILE_RE.exec(text))) {
    tags.push([m.index, m.index + m[0].length]);
    if (inCode(text, m.index, fences)) continue;
    const src = /\bsrc\s*=\s*"([^"]+)"/.exec(m[0]);
    if (!src) continue;
    const raw = src[1];
    const target = resolveLink(file, raw, true);
    if (!target) continue;
    const start = m.index + src.index + src[0].length - raw.length - 1;
    const lines = /\blines\s*=\s*"([^"]*)"/.exec(m[0])?.[1];
    out.push({ from: file, target, start, end: start + raw.length, raw, kind: 'code-file', lines });
  }
  LINK_RE.lastIndex = 0;
  while ((m = LINK_RE.exec(text))) {
    const at = m.index;
    if (head && at < head.to) continue;
    if (tags.some(([a, b]) => at >= a && at < b)) continue;
    if (inCode(text, at, fences)) continue;
    const md = m[3] !== undefined;
    const raw = md ? m[3] : m[4];
    const self = raw.startsWith('#') && raw.length > 1 && opts.selfAnchors;
    // A Markdown link out of the space ("../src/X.cs#L42") points to code: checked like <code-file>
    const up = md && !m[1] ? resolveLink(file, raw, true) : null;
    const code = !!up && isOutside(up);
    const target = self ? file : code ? up : resolveLink(file, raw);
    if (!target) continue;
    // For Markdown links only search after "](", otherwise a link text with the same wording matches
    const start = at + m[0].indexOf(raw, md ? m[0].indexOf('](') : 0);
    const l: LinkRef = { from: file, target, start, end: start + raw.length, raw };
    const anchor = anchorOf(raw);
    if (anchor) l.anchor = anchor;
    if (md) Object.assign(l, { fullStart: at, fullEnd: at + m[0].length, label: m[2], image: m[1] === '!' });
    if (code) Object.assign(l, { kind: 'code-file', lines: lineAnchor(anchor) });
    out.push(l);
  }
  return out.sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------------------------------------
// Headings and anchors

export interface Heading { level: number; text: string; slug: string; line: number; from: number; to: number }

/** Visible text of a heading: links, code, emphasis and HTML removed. */
function plainHeading(t: string): string {
  return t
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[`*~]/g, '')
    .trim();
}

/**
 * Anchor for a heading like GitLab: lower case, punctuation removed, spaces → "-", several "-" → one.
 * Umlauts stay ("Größe & Gewicht" → "größe-gewicht"). (i18n-ok)
 */
export function headingSlug(text: string): string {
  return plainHeading(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_\s-]/gu, '')
    .replace(/\s/g, '-')
    .replace(/-+/g, '-');
}

/** Headings (ATX and Setext) outside code blocks; duplicate anchors get -1, -2 … */
export function headingsOf(text: string): Heading[] {
  const out: Heading[] = [];
  const fences = findFences(text);
  const seen = new Map<string, number>();
  const lines = text.split('\n');
  let pos = 0;
  let prev: { text: string; from: number; line: number } | null = null;
  const add = (level: number, raw: string, line: number, from: number, to: number) => {
    const base = headingSlug(raw);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push({ level, text: plainHeading(raw), slug: n ? `${base}-${n}` : base, line, from, to });
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const from = pos;
    pos += l.length + 1;
    if (fences.some((f) => from >= f.from && from <= f.to)) { prev = null; continue; }
    const atx = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(l);
    if (atx) { add(atx[1].length, atx[2] ?? '', i + 1, from, from + l.length); prev = null; continue; }
    const setext = /^ {0,3}(=+|-+)[ \t]*$/.exec(l);
    if (setext && prev) { add(setext[1][0] === '=' ? 1 : 2, prev.text, prev.line, prev.from, from + l.length); prev = null; continue; }
    // Paragraph line that can become a Setext heading (no list, no quote, no HTML)
    if (!l.trim() || /^ {0,3}([-*+>|<]|\d+[.)])/.test(l)) prev = null;
    else prev ??= { text: l.trim(), from, line: i + 1 };
  }
  return out;
}

/** Heading of the section `pos` lies in: the last one that starts before `pos` (or there). */
export function headingAt(text: string, pos: number): Heading | null {
  let found: Heading | null = null;
  for (const h of headingsOf(text)) {
    if (h.from > pos) break;
    found = h;
  }
  return found;
}

/**
 * Markdown link to a section, written from the point of view of `fromFile`. On the same page only the anchor.
 * With `fromFile = ''` the path is given from the documentation root (for copying elsewhere).
 */
export function headingLink(fromFile: string, target: string, h: Heading): string {
  const href = fromFile === target ? `#${h.slug}` : `${rawFor(fromFile, target)}#${h.slug}`;
  return `[${h.text.replace(/[[\]\\]/g, '\\$&')}](${href})`;
}

/** All anchors a link may point to: slugs, heading text (Obsidian) and id/name from HTML. */
export function anchorsOf(text: string): Set<string> {
  const s = new Set<string>();
  for (const h of headingsOf(text)) {
    s.add(h.slug);
    s.add(h.text.toLowerCase());
  }
  for (const m of text.matchAll(/\b(?:id|name)\s*=\s*"([^"]+)"/g)) s.add(m[1].toLowerCase());
  return s;
}

// ---------------------------------------------------------------------------------------------
// Checking

/** What the checker needs to know about the documentation. */
export interface LinkSpace {
  /** all paths in the space (files and folders) */
  known: Set<string>;
  /** Text of a file (undefined = not loaded; then the anchor is not checked) */
  text: (path: string) => string | undefined;
  /** Line count of embedded files outside the space (null = missing, undefined = unknown) */
  codeLines?: (path: string) => number | null | undefined;
}

/** Keeps the anchors per file as long as the text does not change. */
export function makeLinkSpace(paths: Iterable<string>, text: (p: string) => string | undefined, codeLines?: LinkSpace['codeLines']): LinkSpace & { anchors: (p: string) => Set<string> | undefined } {
  const cache = new Map<string, { text: string; anchors: Set<string> }>();
  const anchors = (p: string) => {
    const t = text(p);
    if (t === undefined) return undefined;
    const c = cache.get(p);
    if (c && c.text === t) return c.anchors;
    const a = anchorsOf(t);
    cache.set(p, { text: t, anchors: a });
    return a;
  };
  return { known: new Set(paths), text, codeLines, anchors };
}

/**
 * null = fine (or not known yet), '' = target missing, otherwise a description of the problem.
 * A non-empty problem of a `code-file` link is about lines, of any other link about a missing section.
 * `anchors` from makeLinkSpace saves parsing again for many links.
 */
export function linkProblem(l: LinkRef, sp: LinkSpace & { anchors?: (p: string) => Set<string> | undefined }): string | null {
  if (l.kind === 'code-file') {
    if (!isOutside(l.target)) {
      if (!sp.known.has(l.target)) return '';
      return null;
    }
    const lines = sp.codeLines?.(l.target);
    if (lines === undefined) return null;
    if (lines === null) return '';
    const range = parseLineRange(l.lines);
    if (range && (range.from > lines || (Number.isFinite(range.to) && range.to > lines))) {
      return t('content.linkLinesMissing', { lines: l.lines ?? '', count: lines });
    }
    return null;
  }
  if (!sp.known.has(l.target)) return '';
  if (l.anchor && ext(l.target) === '.md') {
    const set = sp.anchors ? sp.anchors(l.target) : (() => { const t = sp.text(l.target); return t === undefined ? undefined : anchorsOf(t); })();
    if (set && !set.has(l.anchor.toLowerCase())) {
      return t('content.linkAnchorMissing', { anchor: l.anchor, target: l.target === l.from ? t('content.linkThisPage') : l.target });
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Suggestions

/** Typo distance (Damerau-Levenshtein, adjacent transposition counts 1). */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Candidate with the smallest typo distance to `name`, if it is close enough to be a likely typo. */
export function closest(name: string, candidates: Iterable<string>): string | undefined {
  let best: string | undefined, dist = Infinity;
  for (const c of candidates) {
    const d = editDistance(name, c);
    if (d < dist) { dist = d; best = c; }
  }
  return best !== undefined && dist <= Math.max(1, Math.floor(name.length / 3)) ? best : undefined;
}

const similarity = (a: string, b: string) => 1 - editDistance(a, b) / Math.max(a.length, b.length, 1);

/** Candidates that are close enough, most similar first (stable: equal scores keep their order). */
function ranked(cands: string[], score: (c: string) => number | null): string[] {
  return cands.map((c) => ({ c, s: score(c) })).filter((x) => x.s !== null).sort((a, b) => b.s! - a.s!).map((x) => x.c);
}

/**
 * "Did you mean …?": the most similar existing target by file name and folder. Same extension first
 * (a page for a page link). Typos via the distance, abbreviated names via fuzzyScore.
 */
export function suggestTarget(missing: string, files: Iterable<string>): string | null {
  return suggestTargets(missing, files)[0] ?? null;
}

/** All close enough targets for `missing`, most similar first (see suggestTarget). */
export function suggestTargets(missing: string, files: Iterable<string>): string[] {
  const e = ext(missing);
  const all = [...files].filter((f) => f !== missing && ext(f) !== '');
  const same = all.filter((f) => ext(f) === e);
  const name = stem(missing).toLowerCase();
  const dir = dirname(missing).toLowerCase();
  const score = (c: string): number | null => {
    const cn = stem(c).toLowerCase();
    const nameSim = similarity(name, cn);
    const fz = fuzzyScore(name, cn);
    if (nameSim < 0.6 && !(fz >= 0 && name.length >= 3)) return null;
    return nameSim * 10 + similarity(dir, dirname(c).toLowerCase()) * 3 + (fz >= 0 ? 2 : 0) + (ext(c) === e ? 1 : 0);
  };
  const first = ranked(same.length ? same : all, score);
  return first.length || !same.length ? first : ranked(all, score);
}

/** Most similar existing anchor of a page (slug). */
export function suggestAnchor(anchor: string, targetText: string): string | null {
  const a = anchor.toLowerCase();
  const slugs = headingsOf(targetText).map((h) => h.slug);
  return ranked(slugs, (s) => {
    const sim = similarity(a, s);
    const fz = fuzzyScore(a, s);
    if (sim < 0.5 && !(fz >= 0 && a.length >= 3)) return null;
    return sim * 10 + (fz >= 0 ? 2 : 0);
  })[0] ?? null;
}

// ---------------------------------------------------------------------------------------------
// Check the whole documentation (for `dyadox check` and tests)

export interface LinkIssue {
  file: string;
  line: number;
  column: number;
  start: number;
  end: number;
  raw: string;
  target: string;
  code: 'link-missing' | 'anchor-missing' | 'code-lines' | 'frontmatter-link';
  message: string;
  /** new link target in the text (relative), if there is a suggestion */
  suggestion?: string;
}

export function lineCol(text: string, pos: number): { line: number; column: number } {
  let line = 1, ls = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < pos; i = text.indexOf('\n', i + 1)) { line++; ls = i + 1; }
  return { line, column: pos - ls + 1 };
}

export const isLinkSource = (p: string) => ext(p) === '.md' || ext(p) === '.viz';

/** Suggestion as the new text of the link (relative to the file, the anchor stays), or undefined. */
export function suggestionFor(l: LinkRef, problem: string, sp: LinkSpace & { anchors?: (p: string) => Set<string> | undefined }, files: string[]): string | undefined {
  if (problem === '' && l.kind !== 'code-file') {
    const s = suggestTarget(l.target, files);
    return s ? encodeLinkPath(relativeFrom(l.from, s)) + linkSuffix(l.raw) : undefined;
  }
  if (l.anchor && problem !== '' && l.kind !== 'code-file') {
    const t = sp.text(l.target);
    const a = t !== undefined ? suggestAnchor(l.anchor, t) : null;
    return a ? l.raw.slice(0, l.raw.indexOf('#') + 1) + a : undefined;
  }
  return undefined;
}

/**
 * Checks all links in `.md` and `.viz` files. `paths`: all files and folders in the space,
 * `texts`: contents (at least of the checked files and of the anchor targets). `only`: report only these files.
 */
export function checkLinks(paths: string[], texts: Map<string, string>, opts: { only?: string[]; codeLines?: LinkSpace['codeLines'] } = {}): LinkIssue[] {
  const sp = makeLinkSpace(paths, (p) => texts.get(p), opts.codeLines);
  const files = paths.filter((p) => ext(p) !== '');
  const out: LinkIssue[] = [];
  const sources = (opts.only ?? [...texts.keys()]).filter(isLinkSource).sort();
  for (const file of sources) {
    const text = texts.get(file);
    if (text === undefined) continue;
    for (const l of linksIn(file, text, { selfAnchors: true })) {
      const problem = linkProblem(l, sp);
      if (problem === null) continue;
      const { line, column } = lineCol(text, l.start);
      const code = problem === '' ? (l.kind === 'frontmatter' ? 'frontmatter-link' : 'link-missing') : l.kind === 'code-file' ? 'code-lines' : 'anchor-missing';
      const message = problem === '' ? (l.kind === 'frontmatter' ? t('content.linkFrontmatterPageMissing', { key: l.key ?? '', target: l.target }) : t('content.linkTargetMissing', { target: l.target })) : problem;
      out.push({ file, line, column, start: l.start, end: l.end, raw: l.raw, target: l.target, code, message, suggestion: suggestionFor(l, problem, sp, files) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Rewriting

export interface Move { from: string; to: string }

/** Mapping old path → new path (moving a folder takes its content along). */
export function mover(moves: Move[]): (p: string) => string {
  return (p) => {
    for (const m of moves) {
      if (p === m.from) return m.to;
      if (p.startsWith(m.from + '/')) return m.to + p.slice(m.from.length);
    }
    return p;
  };
}

/** Text of the link for a new target (relative to `fromFile`), anchor/query are kept. */
export function rawFor(fromFile: string, target: string, oldRaw = '', kind?: LinkRef['kind']): string {
  // In the page header the path is written as it reads (YAML), not as an address
  if (kind === 'frontmatter') return relativeFrom(fromFile, target) + linkSuffix(oldRaw);
  return encodeLinkPath(relativeFrom(fromFile, target)) + linkSuffix(oldRaw);
}

/** Replaces the links for which `fn` returns a new link text (from the back, so that positions stay right). */
export function rewriteLinks(file: string, text: string, fn: (l: LinkRef) => string | null, opts: { selfAnchors?: boolean } = {}): string {
  let out = text;
  for (const l of linksIn(file, text, opts).reverse()) {
    const raw = fn(l);
    if (raw === null || raw === l.raw) continue;
    out = out.slice(0, l.start) + raw + out.slice(l.end);
  }
  return out;
}

/**
 * Rewrites the links of a file after moves. `oldFile`: where the file was when the links
 * were written; `newFile`: where it is now or will be.
 */
export function relinkText(oldFile: string, newFile: string, text: string, map: (p: string) => string): string {
  const links = linksIn(oldFile, text);
  let out = text;
  for (const l of links.reverse()) {
    const newTarget = map(l.target);
    // Resolve with "..": <code-file> may point out of the space (../src/…), and a normal link
    // that only still fits thanks to a cut-off ".." would point nowhere in GitLab
    if (resolveLink(newFile, l.raw, true) === newTarget) continue;
    out = out.slice(0, l.start) + rawFor(newFile, newTarget, l.raw, l.kind) + out.slice(l.end);
  }
  return out;
}

/**
 * Which files must change after moves. `entries`: files with the path under which
 * their links were written (`at`), and the path afterwards (`now`). Result: new path → new text.
 */
export function planRelinks(entries: { at: string; now: string; text: string }[], moves: Move[]): Map<string, string> {
  const map = mover(moves);
  const out = new Map<string, string>();
  for (const e of entries) {
    if (!isLinkSource(e.at) && !isLinkSource(e.now)) continue;
    const t = relinkText(e.at, e.now, e.text, map);
    if (t !== e.text) out.set(e.now, t);
  }
  return out;
}

/** Heading renamed? Same count, exactly one anchor different, the old one no longer occurs. */
export function renamedHeading(before: Heading[], after: Heading[]): { from: string; to: string } | null {
  if (before.length !== after.length) return null;
  let found: { from: string; to: string } | null = null;
  for (let i = 0; i < before.length; i++) {
    if (before[i].slug === after[i].slug) continue;
    if (found) return null;
    found = { from: before[i].slug, to: after[i].slug };
  }
  if (!found || !found.from || !found.to || after.some((h) => h.slug === found!.from)) return null;
  return found;
}

// ---------------------------------------------------------------------------------------------
// Renames from outside

export interface FsEvent { kind: 'unlink' | 'add'; path: string; time: number; text?: string }

/**
 * Pairs of "disappeared" and "appeared" within `windowMs` (order does not matter, git mv sometimes
 * reports add first). First same content, then same file name (only if unique).
 */
export function pairRenames(events: FsEvent[], windowMs = 4000): Move[] {
  const unlinks = events.filter((e) => e.kind === 'unlink');
  const adds = events.filter((e) => e.kind === 'add' && !unlinks.some((u) => u.path === e.path));
  const gone = unlinks.filter((u) => !events.some((e) => e.kind === 'add' && e.path === u.path && e.time >= u.time));
  const used = new Set<FsEvent>();
  const out: Move[] = [];
  const near = (a: FsEvent, b: FsEvent) => Math.abs(a.time - b.time) <= windowMs && ext(a.path) === ext(b.path);
  for (const a of adds) {
    const u = gone.find((g) => !used.has(g) && near(g, a) && g.text !== undefined && g.text !== '' && g.text === a.text);
    if (u) { used.add(u); used.add(a); out.push({ from: u.path, to: a.path }); }
  }
  for (const a of adds) {
    if (used.has(a)) continue;
    const cands = gone.filter((g) => !used.has(g) && near(g, a) && basename(g.path) === basename(a.path));
    const others = adds.filter((x) => !used.has(x) && x !== a && basename(x.path) === basename(a.path));
    if (cands.length === 1 && !others.length) { used.add(cands[0]); used.add(a); out.push({ from: cands[0].path, to: a.path }); }
  }
  return out;
}
