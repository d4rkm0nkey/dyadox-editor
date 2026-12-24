// Full-text search (core): splits pages into sections (per heading) and ranks them with BM25.
// Used by the palette (Ctrl+K), the AI assistant and later by `dyadox check`.
// Purely functional (without store), so that it can be tested without a browser. The connection to the store
// (updating the index, knowing diagram types) is in liveSearch.ts.
//
// - Compound words (German "Retourengutschrift") are found via partial-word matches with lower weight, in every language.
// - Query language like in the wiki: "exact sequence", a OR b, -without, the last word also as a word prefix,
//   filters in:Folder/ and type:md / type:viz (German alias typ:).
// - Diagrams (plugin blocks, .viz) are indexed with element names and descriptions, not as raw text.
// - The index can be updated per file (set/remove) without rebuilding everything.
// - Stop words of all known document languages are ignored (core/i18n/stopwords.ts).
import { segment, type Attr } from './scan';
import { AI_GUIDES, isStart, START_TITLE } from './start';
import { basename } from './paths';
import { stopwordSet } from './i18n/stopwords';
import { t } from './i18n';

export interface Doc { path: string; text: string }

/** An element of a diagram (node, group or labeled edge). */
export interface DiagramElement {
  kind: 'node' | 'group' | 'edge';
  /** Identifier in the model (node or group id), empty for edges */
  id: string;
  name: string;
  /** Description, members, content from <part> */
  text: string;
  /** Line in the content of the block (0-based) */
  line: number;
}

export interface Chunk {
  path: string;
  /** Heading path, e.g. ["Retoure", "Gutschrift"] */
  headings: string[];
  /** Heading of the section as jump target, empty for the start of the page */
  anchor: string;
  /** first line of the section (1-based) */
  line: number;
  text: string;
  /** Diagram block: tag, position in the text, elements */
  block?: { tag: string; start: number; innerLine: number; elements: DiagramElement[] };
}

export interface Match {
  /** Line of the first match (1-based) */
  line: number;
  /** Excerpt around the match, whitespace collapsed */
  excerpt: string;
  /** marked ranges in the excerpt [from, to) */
  marks: [number, number][];
}

export interface Hit extends Chunk {
  score: number;
  title: string;
  /** Match location (only filled by search/searchPages) */
  match?: Match;
  /** matched diagram element */
  element?: DiagramElement;
}

export interface IndexOptions {
  /** Is this a plugin tag? Without it, plugin blocks are treated like text. */
  isPlugin?: (tag: string) => boolean;
  /** Elements of a diagram block; null = no graph diagram (then the text without tags counts). */
  readDiagram?: (tag: string, inner: string, attrs: Attr[]) => DiagramElement[] | null;
}

export interface SearchOptions {
  /** all: every word group must occur on the page (palette); any: BM25 over all words (AI questions) */
  mode?: 'all' | 'any';
}

const STOP = stopwordSet();

/** Lower case, ß → ss, punctuation removed. Umlauts stay (otherwise "Bar" and "Bär" collide). (i18n-ok) */
export function normalizeWord(w: string): string {
  return w.toLowerCase().replace(/ß/g, 'ss'); // i18n-ok
}

/** Very simple stem: strips common German endings (also covers English plurals in -s/-es). */
export function stemWord(w: string): string {
  if (w.length <= 4) return w;
  for (const s of ['ungen', 'ung', 'en', 'er', 'es', 'em', 'e', 'n', 's']) {
    if (w.endsWith(s) && w.length - s.length >= 4) return w.slice(0, -s.length);
  }
  return w;
}

const WORD_RE = /[\p{L}\p{N}]+/gu;

export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(WORD_RE)) {
    const w = normalizeWord(m[0]);
    if (w.length < 2 || STOP.has(w)) continue;
    out.push(stemWord(w));
  }
  return out;
}

const blank = (m: string) => m.replace(/[^\n]/g, ' ');

/** Remove tags, comments and front matter; link targets stay as words (paths are good search terms). */
export function plain(text: string): string {
  // Line breaks are kept so that line numbers stay right
  return text
    .replace(/^---\n[\s\S]*?\n---\n/, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/<style[\s\S]*?<\/style>/gi, blank)
    .replace(/<script[\s\S]*?<\/script>/gi, blank)
    .replace(/<\/?[a-z][^>]*>/gi, blank);
}

/** Splits a Markdown page at headings. Long sections are split into pieces of about `max` characters. */
export function chunkMarkdown(path: string, text: string, max = 1200): Chunk[] {
  const out: Chunk[] = [];
  const stack: string[] = [];
  let anchor = '';
  let buf: string[] = [];
  let bufStart = 1;
  let inCode = false;
  const flush = () => {
    const raw = buf.join('\n');
    const body = raw.trim();
    const lead = raw.slice(0, raw.length - raw.trimStart().length).split('\n').length - 1;
    buf = [];
    if (!body) return;
    for (let i = 0; i < body.length; i += max) {
      // Cut at a paragraph or line boundary, not in the middle of a word
      let end = Math.min(body.length, i + max);
      if (end < body.length) {
        const cut = Math.max(body.lastIndexOf('\n\n', end), body.lastIndexOf('\n', end));
        if (cut > i + max / 2) end = cut;
      }
      const piece = body.slice(i, end);
      const line = bufStart + lead + (body.slice(0, i).split('\n').length - 1) + (piece.length - piece.trimStart().length ? piece.slice(0, piece.length - piece.trimStart().length).split('\n').length - 1 : 0);
      out.push({ path, headings: [...stack], anchor, line, text: piece.trim() });
      i = end - max;
    }
  };
  const all = text.split('\n');
  for (let n = 0; n < all.length; n++) {
    const line = all[n];
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    const h = !inCode && /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      flush();
      bufStart = n + 1;
      const level = h[1].length;
      stack.length = Math.min(stack.length, level - 1);
      while (stack.length < level - 1) stack.push('');
      stack.push(h[2]);
      anchor = h[2];
      buf.push(line);
    } else buf.push(line);
  }
  flush();
  return out.map((c) => ({ ...c, headings: c.headings.filter(Boolean) }));
}

export function titleOf(path: string): string {
  if (isStart(path)) return START_TITLE;
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
}

const lineAt = (text: string, pos: number) => {
  let n = 1;
  for (let i = text.indexOf('\n'); i >= 0 && i < pos; i = text.indexOf('\n', i + 1)) n++;
  return n;
};

/** Text attributes searched as well for non-graph plugins */
const TEXT_ATTRS = new Set(['title', 'label', 'name', 'caption', 'text', 'value', 'unit', 'alt']);

/** Splits a file into text sections and diagram blocks. */
export function chunkDoc(path: string, text: string, opts: IndexOptions = {}): Chunk[] {
  const isMd = path.endsWith('.md');
  if (!opts.isPlugin) {
    return isMd ? chunkMarkdown(path, plain(text)) : [{ path, headings: [], anchor: '', line: 1, text: plain(text).slice(0, 1500).trim() }];
  }
  // Extract plugin blocks (lines are kept), treat the rest like text
  const blocks: { tag: string; start: number; innerLine: number; line: number; elements: DiagramElement[] | null; text: string }[] = [];
  let rest = text;
  for (const s of segment(text, opts.isPlugin)) {
    if (s.kind !== 'plugin') continue;
    const el = s.tag;
    const inner = text.slice(el.innerStart, el.innerEnd);
    const elements = opts.readDiagram?.(el.name, inner, el.attrs) ?? null;
    const extra = el.attrs.filter((a) => TEXT_ATTRS.has(a.name)).map((a) => a.value).join(' ');
    blocks.push({ tag: el.name, start: el.outerStart, innerLine: lineAt(text, el.innerStart), line: lineAt(text, el.outerStart), elements, text: elements ? '' : `${extra}\n${plain(inner)}`.trim() });
    rest = rest.slice(0, s.start) + blank(rest.slice(s.start, s.end)) + rest.slice(s.end);
  }
  const textChunks = isMd ? chunkMarkdown(path, plain(rest)) : (() => {
    const p = plain(rest);
    const body = p.trim();
    return body ? [{ path, headings: [], anchor: '', line: lineAt(p, p.length - p.trimStart().length), text: body.slice(0, 1500) }] : [];
  })();
  const out: Chunk[] = [...textChunks];
  for (const b of blocks) {
    // Heading path: the section the block is in
    let sec: Chunk | undefined;
    for (const c of textChunks) if (c.line <= b.line && isMd) sec = c;
    const base = { path, headings: sec?.headings ?? [], anchor: sec?.anchor ?? '', line: b.line };
    if (b.elements) {
      const body = b.elements.map((e) => (e.text ? `${e.name}: ${e.text}` : e.name)).join('\n');
      if (body.trim()) out.push({ ...base, text: body, block: { tag: b.tag, start: b.start, innerLine: b.innerLine, elements: b.elements } });
    } else if (b.text) {
      out.push({ ...base, text: b.text.slice(0, 1500), block: { tag: b.tag, start: b.start, innerLine: b.innerLine, elements: [] } });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Query language

export interface QueryWord {
  /** normalized, unstemmed (for word prefix and phrases) */
  raw: string;
  /** Stems (for phrases all words) */
  stems: string[];
  phrase: boolean;
  /** last word: also counts as a word prefix */
  prefix: boolean;
}

export interface ParsedQuery {
  /** AND-connected groups, OR within a group */
  groups: QueryWord[][];
  exclude: QueryWord[];
  /** Subtrees (in:Folder/) */
  within: string[];
  type: 'md' | 'viz' | null;
}

function word(raw: string, phrase: boolean, prefix = false): QueryWord | null {
  const n = normalizeWord(raw).replace(/\s+/g, ' ').trim();
  if (!n) return null;
  const stems = tokenize(raw);
  if (!stems.length && !phrase && !(prefix && n.length >= 2 && /^[\p{L}\p{N}]+$/u.test(n))) return null;
  return { raw: n, stems, phrase, prefix };
}

/** Splits a query: `"exact sequence"`, `a OR b`, `-without`, `in:Folder/`, `type:viz`. */
export function parseQuery(query: string): ParsedQuery {
  const out: ParsedQuery = { groups: [], exclude: [], within: [], type: null };
  const toks = [...query.matchAll(/-?"[^"]*"?|\S+/g)].map((m) => m[0]);
  const endsOpen = !/\s$/.test(query);
  let orNext = false;
  toks.forEach((t, i) => {
    if (t === 'OR' || t === '|') { orNext = out.groups.length > 0; return; }
    const low = t.toLowerCase();
    if (low.startsWith('in:') && t.length > 3) { out.within.push(t.slice(3).replace(/^\/+/, '')); return; }
    if ((low.startsWith('typ:') || low.startsWith('type:')) && /:(md|viz)$/.test(low)) { out.type = low.endsWith('viz') ? 'viz' : 'md'; return; }
    const neg = t.startsWith('-') && t.length > 1;
    const body = neg ? t.slice(1) : t;
    const phrase = body.startsWith('"');
    const text = phrase ? body.replace(/^"|"$/g, '') : body;
    const last = i === toks.length - 1 && endsOpen && !phrase && !neg;
    if (neg) {
      const w = word(text, phrase);
      if (w) out.exclude.push(w);
      orNext = false;
      return;
    }
    // "C4-Element" yields two words: both must occur
    const words: QueryWord[] = [];
    if (phrase) { const w = word(text, true); if (w) words.push(w); }
    else {
      const parts = [...text.matchAll(WORD_RE)].map((m) => m[0]);
      parts.forEach((p, k) => { const w = word(p, false, last && k === parts.length - 1); if (w) words.push(w); });
    }
    words.forEach((w, k) => {
      if (k === 0 && orNext && out.groups.length) out.groups[out.groups.length - 1].push(w);
      else out.groups.push([w]);
    });
    orNext = false;
  });
  return out;
}

/** Is the path in the subtree? `Logistik/` also includes the page `Logistik.md` itself. */
export function inSubtree(path: string, within: string): boolean {
  const w = within.toLowerCase().replace(/\/+$/, '');
  const p = path.toLowerCase();
  if (!w) return true;
  return p.startsWith(w + '/') || p.replace(/\.[^./]+$/, '') === w;
}

// ---------------------------------------------------------------------------------------------
// Index

interface Entry {
  /** Slot in the number arrays of the search (reused after removal) */
  id: number;
  doc: DocEntry;
  chunk: Chunk;
  tf: Map<string, number>;
  len: number;
  titleTokens: Set<string>;
  /** normalized text for phrases */
  flat: string;
  viz: boolean;
}

interface DocEntry { id: number; path: string; text: string; items: Entry[] }

/** For marking in the page: which words count as hits. */
export interface HighlightSpec { terms: string[]; prefixes: string[]; phrases: string[] }

type Terms = Map<string, number>;

/** Maximum number of partial-word and prefix expansions per word */
const MAX_EXPAND = 60;

const flatten = (s: string) => normalizeWord(s).replace(/\s+/g, ' ');

export class SearchIndex {
  private docs = new Map<string, DocEntry>();
  /** Stem → sections it occurs in, with frequency */
  private post = new Map<string, Map<Entry, number>>();
  private freeEntry: number[] = [];
  private freeDoc: number[] = [];
  private nextEntry = 0;
  private nextDoc = 0;
  private totalLen = 0;
  private count = 0;

  constructor(docs: Doc[] = [], private opts: IndexOptions = {}) {
    for (const d of docs) this.set(d.path, d.text);
  }

  get size() { return this.count; }
  get pages() { return this.docs.size; }
  has(path: string) { return this.docs.has(path); }
  paths() { return this.docs.keys(); }
  textOf(path: string) { return this.docs.get(path)?.text; }

  /** (Re)indexes a file. Returns false if nothing changed. */
  set(path: string, text: string): boolean {
    const old = this.docs.get(path);
    if (old && old.text === text) return false;
    if (old) this.drop(old);
    const items: Entry[] = [];
    const doc: DocEntry = { id: old?.id ?? this.freeDoc.pop() ?? this.nextDoc++, path, text, items };
    const viz = path.endsWith('.viz');
    for (const chunk of chunkDoc(path, text, this.opts)) {
      if (!chunk.text) continue;
      const titleTokens = new Set(tokenize([path.replace(/[/_.-]/g, ' '), ...chunk.headings].join(' ')));
      const tokens = [...tokenize(chunk.text), ...titleTokens];
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      const e: Entry = { id: this.freeEntry.pop() ?? this.nextEntry++, doc, chunk, tf, len: tokens.length, titleTokens, flat: flatten(chunk.text), viz };
      items.push(e);
      for (const [t, f] of tf) {
        let s = this.post.get(t);
        if (!s) this.post.set(t, (s = new Map()));
        s.set(e, f);
      }
      this.totalLen += e.len;
      this.count++;
    }
    this.docs.set(path, doc);
    return true;
  }

  remove(path: string) {
    const d = this.docs.get(path);
    if (!d) return;
    this.drop(d);
    this.docs.delete(path);
    this.freeDoc.push(d.id);
  }

  private drop(d: DocEntry) {
    for (const e of d.items) {
      for (const t of e.tf.keys()) {
        const s = this.post.get(t);
        if (!s) continue;
        s.delete(e);
        if (!s.size) this.post.delete(t);
      }
      this.totalLen -= e.len;
      this.count--;
      this.freeEntry.push(e.id);
    }
  }

  /** Word → stems in the index with weight: exact 1, word prefix 0.7, partial word (compound) 0.5 or 0.35. */
  private expandWords(words: QueryWord[], forExclude = false): Terms[] {
    const res = words.map(() => new Map<string, number>() as Terms);
    const put = (m: Terms, t: string, w: number) => { if ((m.get(t) ?? 0) < w) m.set(t, w); };
    // open: the word may still be being typed → a partial word at the start only counts if enough follows it
    // ("paket" in "paketdi" not, "retour" in "retourengutschrift" yes)
    const scan: { i: number; stem: string; raw: string; prefix: boolean; open?: boolean }[] = [];
    words.forEach((w, i) => {
      for (const s of w.stems) {
        if (this.post.has(s)) put(res[i], s, 1);
        if (!w.phrase && s.length >= 4) scan.push({ i, stem: s, raw: w.raw, prefix: false, open: w.prefix });
      }
      if (w.prefix && !forExclude && w.raw.length >= 2) scan.push({ i, stem: w.stems[0] ?? '', raw: w.raw, prefix: true });
    });
    if (!scan.length) return res;
    // Collect candidates per word, then keep the most frequent: otherwise "la" matches thousands of words
    const found = words.map(() => new Map<string, number>() as Terms);
    for (const v of this.post.keys()) {
      for (const q of scan) {
        if (q.prefix) {
          if (v.startsWith(q.raw) || (q.stem && v.startsWith(q.stem))) put(found[q.i], v, v === q.stem ? 1 : 0.7);
          continue;
        }
        if (v === q.stem) continue;
        if (v.length > q.stem.length && v.includes(q.stem)) put(found[q.i], v, 0.5);
        else if (!forExclude && v.length >= 5 && q.stem.length > v.length && (q.open ? q.stem.indexOf(v) > 0 || (q.stem.startsWith(v) && q.stem.length - v.length >= 5) : q.stem.includes(v))) put(found[q.i], v, 0.35);
      }
    }
    found.forEach((m, i) => {
      const list = [...m].filter(([t]) => !res[i].has(t));
      // short word prefixes ("la") match very many words: there only the most frequent
      const raw = words[i].prefix ? words[i].raw.length : 9;
      const max = raw <= 2 ? 8 : raw === 3 ? 20 : MAX_EXPAND;
      if (!forExclude && list.length > max) list.sort((a, b) => b[1] - a[1] || this.post.get(b[0])!.size - this.post.get(a[0])!.size || (a[0] < b[0] ? -1 : 1)).length = max;
      for (const [t, w] of list) put(res[i], t, w);
    });
    return res;
  }

  /** Terms of a query, for marking in the page */
  highlight(query: string): HighlightSpec {
    const q = parseQuery(query);
    const words = q.groups.flat();
    const exp = this.expandWords(words);
    const terms = new Set<string>();
    exp.forEach((m) => { for (const t of m.keys()) terms.add(t); });
    for (const w of words) if (!w.phrase) w.stems.forEach((s) => terms.add(s));
    return {
      terms: [...terms],
      prefixes: words.filter((w) => w.prefix).map((w) => w.raw),
      phrases: words.filter((w) => w.phrase && w.raw.includes(' ')).map((w) => w.raw),
    };
  }

  search(query: string, limit = 8, opts: SearchOptions = {}): Hit[] {
    const { scored, spec } = this.rank(query, opts);
    return scored.slice(0, limit).map(({ e, s }) => this.toHit(e.chunk, s, spec));
  }

  /** Ranked sections, best first (without excerpt) */
  private rank(query: string, opts: SearchOptions): { scored: { e: Entry; s: number }[]; spec: HighlightSpec } {
    const mode = opts.mode ?? 'any';
    const q = parseQuery(query);
    // AI questions are whole sentences: there the last word does not count as a word prefix
    if (mode === 'any') q.groups = q.groups.map((g) => g.map((w) => ({ ...w, prefix: false })).filter((w) => w.stems.length || w.phrase)).filter((g) => g.length);
    const exp = this.expandWords(q.groups.flat());
    // Weights per term (across all groups) and per group
    const terms: Terms = new Map();
    let wi = 0;
    let groups = q.groups.map((g) => {
      const alts = g.map((w) => {
        const m = exp[wi++];
        for (const [t, x] of m) if ((terms.get(t) ?? 0) < x) terms.set(t, x);
        return { w, terms: [...m.keys()] };
      });
      return { words: g, alts };
    });
    // A started filler word ("die" …) without hits as a word prefix: ignore it instead of excluding everything
    groups = groups.filter((g) => g.alts.some((a) => a.terms.length || a.w.stems.length || a.w.phrase));
    const words = groups.flatMap((g) => g.words);
    if (!words.length) return { scored: [], spec: { terms: [], prefixes: [], phrases: [] } };
    const phrases = words.filter((w) => w.phrase).map((w) => w.raw);

    const filtered = q.within.length > 0 || q.type !== null;
    const allowed = (e: Entry) =>
      (!q.within.length || q.within.some((w) => inSubtree(e.chunk.path, w)))
      && (!q.type || (q.type === 'viz' ? e.viz || !!e.chunk.block : !e.viz && !e.chunk.block));

    // Points per section, collected over the posting lists of the terms (BM25). At the same time it counts per page
    // how many word groups occur (number arrays instead of maps: much faster with 2,000 pages).
    const N = this.count || 1;
    const avgLen = this.count ? this.totalLen / this.count : 1;
    const k1 = 1.4, b = 0.75;
    const score = new Float64Array(this.nextEntry);
    const touched: Entry[] = [];
    // per page one bit per satisfied group (more than 31 groups: the rest does not count as a condition)
    const groupMask = new Uint32Array(this.nextDoc);
    const full = groups.length >= 31 ? 0x7fffffff : (1 << groups.length) - 1;
    // Term → groups it counts in
    const termGroups = new Map<string, number[]>();
    groups.forEach((g, k) => { for (const a of g.alts) if (!a.w.phrase) for (const t of a.terms) { const l = termGroups.get(t); if (!l) termGroups.set(t, [k]); else if (l[l.length - 1] !== k) l.push(k); } });
    const markGroup = (d: DocEntry, k: number) => { if (k < 31) groupMask[d.id] |= 1 << k; };
    for (const [t, w] of terms) {
      const post = this.post.get(t);
      if (!post) continue;
      const idf = Math.log(1 + (N - post.size + 0.5) / (post.size + 0.5));
      const gs = termGroups.get(t) ?? [];
      for (const [e, f] of post) {
        if (filtered && !allowed(e)) continue;
        let x = w * idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * e.len / avgLen));
        if (e.titleTokens.has(t)) x += w * idf * 0.8; // hits in the title or in the heading count more
        if (score[e.id] === 0) touched.push(e);
        score[e.id] += x;
        if (mode === 'all') for (const k of gs) markGroup(e.doc, k);
      }
    }
    if (phrases.length) {
      // Phrases: sections with the exact sequence count more, phrase groups are satisfied here
      const candDocs = new Set<DocEntry>(touched.map((e) => e.doc));
      if (mode === 'all') for (const d of this.docs.values()) if (!candDocs.has(d) && d.items.some((e) => phrases.some((p) => e.flat.includes(p)))) candDocs.add(d);
      for (const d of candDocs) {
        for (const e of d.items) {
          if (filtered && !allowed(e)) continue;
          if (!phrases.some((p) => e.flat.includes(p))) continue;
          if (score[e.id] === 0) touched.push(e);
          score[e.id] = score[e.id] * 1.5 + 1;
        }
        if (mode === 'all') groups.forEach((g, k) => {
          if (g.alts.some((a) => a.w.phrase && d.items.some((e) => e.flat.includes(a.w.raw)))) markGroup(d, k);
        });
      }
    }

    // Pages with excluded words
    const out = new Uint8Array(this.nextDoc);
    if (q.exclude.length) {
      const exTerms = this.expandWords(q.exclude, true);
      q.exclude.forEach((w, i) => {
        if (!w.phrase) { for (const t of [...exTerms[i].keys(), ...w.stems]) for (const e of this.post.get(t)?.keys() ?? []) out[e.doc.id] = 1; return; }
        for (const d of this.docs.values()) if (d.items.some((e) => e.flat.includes(w.raw))) out[d.id] = 1;
      });
    }

    const scored: { e: Entry; s: number }[] = [];
    for (const e of touched) {
      const x = AI_GUIDES.has(basename(e.chunk.path)) ? score[e.id] * 0.3 : score[e.id];
      if (x <= 0 || out[e.doc.id]) continue;
      if (mode === 'all' && (groupMask[e.doc.id] & full) !== full) continue;
      scored.push({ e, s: x });
    }
    scored.sort((x, y) => y.s - x.s);
    const spec: HighlightSpec = {
      terms: [...terms.keys()],
      prefixes: words.filter((w) => w.prefix).map((w) => w.raw),
      phrases: phrases.filter((p) => p.includes(' ')),
    };
    return { scored, spec };
  }

  private toHit(chunk: Chunk, score: number, spec: HighlightSpec): Hit {
    const hit: Hit = { ...chunk, score, title: titleOf(chunk.path) };
    if (chunk.block?.elements.length) {
      // best element: hits in the name count double
      let best: DiagramElement | undefined, bestScore = 0;
      for (const el of chunk.block.elements) {
        const sc = findRanges(el.name, spec).length * 2 + findRanges(el.text, spec).length;
        if (sc > bestScore) { best = el; bestScore = sc; }
      }
      if (best) {
        hit.element = best;
        const t = best.text ? `${best.name}: ${best.text}` : best.name;
        hit.match = { line: chunk.block.innerLine + best.line, ...excerptAt(t, findRanges(t, spec)) };
        return hit;
      }
    }
    const ranges = findRanges(chunk.text, spec);
    // Line with the most matches (the first one on a tie)
    const perLine = new Map<number, number>();
    let bestLine = ranges.length ? lineAt(chunk.text, ranges[0][0]) : 1;
    for (const [a] of ranges) {
      const l = lineAt(chunk.text, a);
      const n = (perLine.get(l) ?? 0) + 1;
      perLine.set(l, n);
      if (n > (perLine.get(bestLine) ?? 0)) bestLine = l;
    }
    const from = ranges.findIndex(([a]) => lineAt(chunk.text, a) === bestLine);
    hit.match = { line: chunk.block ? chunk.line : chunk.line + bestLine - 1, ...excerptAt(chunk.text, ranges.slice(Math.max(0, from))) };
    return hit;
  }

  /** Best hits, at most `perPage` sections per page. */
  searchPages(query: string, pages = 5, perPage = 2, opts: SearchOptions = {}): Hit[] {
    const { scored, spec } = this.rank(query, opts);
    const out: Hit[] = [];
    const count = new Map<string, number>();
    for (const { e, s } of scored) {
      const path = e.chunk.path;
      const n = count.get(path) ?? 0;
      if (n >= perPage) continue;
      if (n === 0 && count.size >= pages) continue;
      count.set(path, n + 1);
      out.push(this.toHit(e.chunk, s, spec));
    }
    return out;
  }
}

// ---------------------------------------------------------------------------------------------
// Matches and excerpt

/** Ranges [from, to) in the text that match the query (words by their stem, word prefixes, phrases). */
export function findRanges(text: string, spec: HighlightSpec, offset = 0): [number, number][] {
  const out: [number, number][] = [];
  if (!text) return out;
  const terms = new Set(spec.terms);
  if (terms.size || spec.prefixes.length) {
    for (const m of text.matchAll(WORD_RE)) {
      const w = normalizeWord(m[0]);
      if (terms.has(stemWord(w)) || spec.prefixes.some((p) => w.startsWith(p))) out.push([offset + m.index!, offset + m.index! + m[0].length]);
    }
  }
  if (spec.phrases.length) {
    const low = text.toLowerCase();
    for (const p of spec.phrases) {
      // Whitespace in the phrase matches any whitespace
      const re = new RegExp(p.split(' ').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ss/g, '(?:ss|ß)')).join('\\s+'), 'g'); // i18n-ok
      for (const m of low.matchAll(re)) out.push([offset + m.index!, offset + m.index! + m[0].length]);
    }
  }
  out.sort((a, b) => a[0] - b[0]);
  // Merge overlaps
  const merged: [number, number][] = [];
  for (const r of out) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}

/** Excerpt of about `len` characters around the first match; Markdown characters and whitespace are cleaned up. */
export function excerptAt(text: string, ranges: [number, number][], len = 150): { excerpt: string; marks: [number, number][] } {
  const first = ranges[0]?.[0] ?? 0;
  let from = Math.max(0, first - Math.floor(len / 3));
  if (from > 0) { const sp = text.lastIndexOf(' ', first - 1); from = sp >= from - 20 && sp >= 0 ? sp + 1 : from; }
  let to = Math.min(text.length, from + len);
  if (to < text.length) { const sp = text.lastIndexOf(' ', to); if (sp > first) to = sp; }
  // Copy characters, keep track of positions
  let out = '';
  const map: number[] = [];
  let space = false;
  for (let i = from; i < to; i++) {
    const c = text[i];
    if (/\s/.test(c)) { space = out.length > 0; continue; }
    if (/[*_`#>|]/.test(c) && !ranges.some(([a, b]) => i >= a && i < b)) continue;
    if (space) { out += ' '; map.push(i - 0.5); space = false; }
    map.push(i);
    out += c;
  }
  const pos = (i: number) => { let k = 0; while (k < map.length && map[k] < i) k++; return k; };
  const marks: [number, number][] = [];
  for (const [a, b] of ranges) {
    if (b <= from || a >= to) continue;
    const s = pos(Math.max(a, from)), e = pos(Math.min(b, to));
    if (e > s) marks.push([s, e]);
  }
  return { excerpt: (from > 0 ? '… ' : '') + out + (to < text.length ? ' …' : ''), marks: from > 0 ? marks.map(([a, b]) => [a + 2, b + 2]) : marks };
}

// ---------------------------------------------------------------------------------------------
// Find & replace (literal or regular expression, across all pages)

export interface FindOptions { caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean }

export interface TextMatch {
  start: number;
  end: number;
  /** 1-based */
  line: number;
  /** Line with the match (without line break) and position in it */
  lineText: string;
  col: number;
  /** Replacement for this match */
  replacement: string;
}

/** Builds the search pattern. Throws an error with a translated message for an invalid regular expression. */
export function makePattern(find: string, opts: FindOptions = {}): RegExp | null {
  if (!find) return null;
  let src = opts.regex ? find : find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // As in the find in the page (@codemirror/search): a match edge only fails if it cuts a word, so a match may start
  // or end with a space; ^ and $ hold per line
  const w = '[\\p{Alphabetic}\\p{N}_]';
  if (opts.wholeWord) src = `(?:(?<!${w})|(?!${w}))(?:${src})(?:(?!${w})|(?<!${w}))`;
  try {
    return new RegExp(src, `gmu${opts.caseSensitive ? '' : 'i'}`);
  } catch (e) {
    throw new Error(t('content.searchInvalidPattern', { message: (e as Error).message.replace(/^Invalid regular expression: /, '') }), { cause: e });
  }
}

/** Replacement for a match: with $1 … for regular expressions, otherwise literal. */
function replacementFor(m: RegExpExecArray, replace: string, regex: boolean): string {
  if (!regex) return replace;
  return replace.replace(/\$(\$|&|\d{1,2}|<[^>]+>)/g, (all, k: string) => {
    if (k === '$') return '$';
    if (k === '&') return m[0];
    if (k.startsWith('<')) return m.groups?.[k.slice(1, -1)] ?? '';
    const n = Number(k);
    return n < m.length ? m[n] ?? '' : all;
  });
}

export function findMatches(text: string, re: RegExp, replace = '', regex = false, max = 1000): TextMatch[] {
  const out: TextMatch[] = [];
  re.lastIndex = 0;
  let line = 1, lineStart = 0, scanned = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0] === '') { re.lastIndex++; continue; }
    for (let i = text.indexOf('\n', scanned); i >= 0 && i < m.index; i = text.indexOf('\n', i + 1)) { line++; lineStart = i + 1; }
    scanned = m.index;
    const nl = text.indexOf('\n', m.index);
    out.push({ start: m.index, end: m.index + m[0].length, line, col: m.index - lineStart, lineText: text.slice(lineStart, nl < 0 ? text.length : nl), replacement: replacementFor(m, replace, regex) });
    if (out.length >= max) break;
  }
  return out;
}

/** Replaces the selected matches (default: all) and returns the new text. */
export function applyReplacements(text: string, matches: TextMatch[], only?: (m: TextMatch) => boolean): string {
  let out = '';
  let pos = 0;
  for (const m of matches) {
    if (only && !only(m)) continue;
    out += text.slice(pos, m.start) + m.replacement;
    pos = m.end;
  }
  return out + text.slice(pos);
}
