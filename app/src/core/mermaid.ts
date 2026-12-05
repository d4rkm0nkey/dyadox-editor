// Mermaid → SuperDoc (concept: docs/27-mermaid.md).
//
// SuperDoc does not ship Mermaid. Mermaid blocks are read with our own parser and turned into the shorthand
// of a SuperDoc diagram type, so that they follow the theme and the checks. The same conversion serves
// three places: the app shows a ```mermaid block as the converted diagram (read-only), `superdoc check`
// warns about it, and `superdoc convert` / the MCP tool `convert_mermaid` write the converted diagram into
// the file.
//
// Supported so far: flowchart / graph → flow. Other Mermaid types are recognized (MERMAID_TYPES) so that the
// check can name the matching SuperDoc type; they stay code blocks until a converter exists.
//
// Purely functional (no DOM, no store): runs in the app, in the CLI and in tests.

/** Mermaid diagram type (first word) → matching SuperDoc type. */
export const MERMAID_TYPES: Record<string, string> = {
  flowchart: 'flow',
  graph: 'flow',
  sequencediagram: 'sequence',
  classdiagram: 'classes',
  erdiagram: 'erd',
  statediagram: 'states',
  'statediagram-v2': 'states',
  gantt: 'timeline',
  mindmap: 'mindmap',
};

/** What a conversion had to leave out; the caller words it for the user. */
export type Dropped =
  | 'styling'        // classDef, class, style, linkStyle, :::class
  | 'click'          // click handlers and links
  | 'shape'          // shapes without a counterpart (only the text is kept)
  | 'arrowhead'      // undirected lines, circle and cross ends, arrows in both directions
  | 'subgraph-edge'  // connections from or to a subgraph
  | 'unparsed';      // a line the converter did not understand

export interface Converted {
  ok: true;
  /** SuperDoc type, e.g. "flow" */
  tag: string;
  attrs: Record<string, string>;
  /** Shorthand of the SuperDoc type */
  body: string;
  /** Left out, with the line in the Mermaid code (1-based), each kind once per line */
  dropped: { kind: Dropped; line: number }[];
}
export interface NotConverted {
  ok: false;
  /** Mermaid type as written (first word), '' if empty */
  type: string;
  /** Matching SuperDoc type, if there is one */
  target?: string;
  reason: 'empty' | 'unsupported' | 'unknown';
}
export type MermaidResult = Converted | NotConverted;

/** Converts the content of a Mermaid block. */
export function convertMermaid(code: string): MermaidResult {
  const stmts = statements(code);
  if (!stmts.length) return { ok: false, type: '', reason: 'empty' };
  const type = stmts[0].text.split(/\s+/)[0];
  const target = MERMAID_TYPES[type.toLowerCase()];
  if (target === 'flow') return convertFlowchart(stmts);
  return target ? { ok: false, type, target, reason: 'unsupported' } : { ok: false, type, reason: 'unknown' };
}

// ---------------------------------------------------------------------------------------------
// Statements: lines without %% comments, split at ";" outside quotes and brackets

interface Stmt { text: string; line: number }

function statements(code: string): Stmt[] {
  const out: Stmt[] = [];
  code.replace(/\r\n?/g, '\n').split('\n').forEach((raw, i) => {
    const l = raw.replace(/%%.*$/, '');
    let depth = 0, quote = false, start = 0;
    for (let j = 0; j < l.length; j++) {
      const c = l[j];
      if (c === '"') quote = !quote;
      else if (quote) continue;
      else if ('[({'.includes(c)) depth++;
      else if (')]}'.includes(c)) depth = Math.max(0, depth - 1);
      else if (c === ';' && depth === 0) { push(l.slice(start, j)); start = j + 1; }
    }
    push(l.slice(start));
    function push(s: string) { const t = s.trim(); if (t) out.push({ text: t, line: i + 1 }); }
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Flowchart

interface FNode { id: string; label?: string; decision: boolean; group?: string; order: number }
interface FGroup { id: string; title: string; parent?: string }
interface FEdge { from: string; to: string; dashed: boolean; label: string }

/** Shapes: opening → closing. Longest first. */
const SHAPES: [string, string, string][] = [
  ['(((', ')))', 'circle'], ['([', '])', 'stadium'], ['((', '))', 'circle'], ['[[', ']]', 'subroutine'],
  ['[(', ')]', 'database'], ['[/', '/]', 'parallelogram'], ['[\\', '\\]', 'parallelogram'], ['{{', '}}', 'hexagon'],
  ['(', ')', 'round'], ['[', ']', 'box'], ['{', '}', 'decision'], ['>', ']', 'flag'],
];
/** Shapes that look like a plain box in flow: no loss worth reporting. */
const PLAIN = new Set(['box', 'round', 'stadium']);

const ID_RE = /[\p{L}\p{N}_]+(?:[.\-][\p{L}\p{N}_]+)*/uy;
/** Connection with text in the middle: "-- text -->", "== text ==>", "-. text .->" */
const TEXT_EDGE_RE = /(<)?(--|==|-\.)\s+(.+?)\s*(--+>|---+|--[ox](?![\w])|==+>|===+|\.-+>|\.-+)/y;
/** Plain connection, optionally with |text| */
const EDGE_RE = /(<)?(-\.+->|-\.+-|==+>|==+[ox](?![\w])|===+|--+>|--+[ox](?![\w])|---+)\s*(?:\|([^|]*)\|)?/y;

function convertFlowchart(stmts: Stmt[]): MermaidResult {
  const head = /^(?:flowchart|graph)(?:\s+(TD|TB|BT|LR|RL))?\s*$/i.exec(stmts[0].text);
  const dir = (head?.[1] ?? 'TB').toUpperCase();
  const dropped: Converted['dropped'] = [];
  const drop = (kind: Dropped, line: number) => { if (!dropped.some((d) => d.kind === kind && d.line === line)) dropped.push({ kind, line }); };
  if (!head) drop('unparsed', stmts[0].line);

  const nodes = new Map<string, FNode>();
  const groups = new Map<string, FGroup>();
  const edges: FEdge[] = [];
  const stack: string[] = [];

  const node = (id: string): FNode => {
    let n = nodes.get(id);
    if (!n) { n = { id, decision: false, group: stack[stack.length - 1], order: nodes.size }; nodes.set(id, n); }
    // As in Mermaid: naming an element inside a subgraph moves it there, if it is in no subgraph yet
    else if (!n.group && stack.length) n.group = stack[stack.length - 1];
    return n;
  };

  for (const s of stmts.slice(1)) {
    const t = s.text;
    const sub = /^subgraph\s+(.+)$/i.exec(t);
    if (sub) {
      const m = /^([\p{L}\p{N}_.\-]+)\s*\[\s*"?(.*?)"?\s*\]$/u.exec(sub[1].trim());
      const id = m ? m[1] : sub[1].trim().replace(/^"|"$/g, '');
      const title = cleanText(m ? m[2] : id) || id;
      groups.set(id, { id, title, parent: stack[stack.length - 1] });
      stack.push(id);
      continue;
    }
    if (/^end$/i.test(t)) { stack.pop(); continue; }
    if (/^direction\s+\w+$/i.test(t)) continue;   // direction inside a subgraph: flow has one direction
    if (/^(classDef|class|style|linkStyle)\s/i.test(t)) { drop('styling', s.line); continue; }
    if (/^click\s/i.test(t)) { drop('click', s.line); continue; }
    if (/^acc(Title|Descr)\b/i.test(t)) continue;
    if (!chain(t, s.line)) drop('unparsed', s.line);
  }

  /** "A & B --> C -->|x| D": node groups joined by connections. Returns false if the line is not understood. */
  function chain(t: string, line: number): boolean {
    let pos = 0;
    const ws = () => { while (pos < t.length && /\s/.test(t[pos])) pos++; };
    const readNodes = (): string[] | null => {
      const ids: string[] = [];
      for (;;) {
        ws();
        const id = readNode();
        if (!id) return null;
        ids.push(id);
        ws();
        if (t[pos] !== '&') return ids;
        pos++;
      }
    };
    const readNode = (): string | null => {
      ID_RE.lastIndex = pos;
      const m = ID_RE.exec(t);
      if (!m) return null;
      pos = ID_RE.lastIndex;
      const n = node(m[0]);
      // New syntax A@{ shape: …, label: "…" }
      if (t.startsWith('@{', pos)) {
        const end = t.indexOf('}', pos);
        if (end < 0) return null;
        const body = t.slice(pos + 2, end);
        const label = /label\s*:\s*"([^"]*)"/.exec(body)?.[1];
        const shape = /shape\s*:\s*([\w-]+)/.exec(body)?.[1];
        if (label !== undefined && n.label === undefined) n.label = cleanText(label);
        if (shape === 'diamond' || shape === 'decision' || shape === 'diam') n.decision = true;
        else if (shape && !['rect', 'rounded', 'stadium', 'process'].includes(shape)) drop('shape', line);
        pos = end + 1;
      } else {
        for (const [open, close, kind] of SHAPES) {
          if (!t.startsWith(open, pos)) continue;
          let p = pos + open.length;
          let text: string;
          if (t[p] === '"') {
            const q = t.indexOf('"', p + 1);
            if (q < 0) return null;
            text = t.slice(p + 1, q);
            p = q + 1;
            if (!t.startsWith(close, p)) return null;
          } else {
            const c = t.indexOf(close, p);
            if (c < 0) return null;
            text = t.slice(p, c);
            p = c;
          }
          pos = p + close.length;
          if (n.label === undefined) n.label = cleanText(text);
          if (kind === 'decision') n.decision = true;
          else if (!PLAIN.has(kind)) drop('shape', line);
          break;
        }
      }
      if (t.startsWith(':::', pos)) {
        ID_RE.lastIndex = pos + 3;
        if (ID_RE.exec(t)) pos = ID_RE.lastIndex;
        drop('styling', line);
      }
      return m[0];
    };
    const readEdge = (): { dashed: boolean; label: string } | null => {
      ws();
      for (const re of [TEXT_EDGE_RE, EDGE_RE]) {
        re.lastIndex = pos;
        const m = re.exec(t);
        if (!m) continue;
        pos = re.lastIndex;
        const arrow = re === TEXT_EDGE_RE ? m[2] + m[4] : m[2];
        const label = cleanText(m[3] ?? '');   // text in the middle or |text|
        if (m[1] || !/>$/.test(arrow)) drop('arrowhead', line);
        return { dashed: arrow.includes('.'), label };
      }
      return null;
    };

    let left = readNodes();
    if (!left) return false;
    for (;;) {
      ws();
      if (pos >= t.length) return true;
      const e = readEdge();
      if (!e) return false;
      const right = readNodes();
      if (!right) return false;
      for (const a of left) for (const b of right) edges.push({ from: a, to: b, dashed: e.dashed, label: e.label });
      left = right;
    }
  }

  // Connections from or to a subgraph: flow connects elements only
  const kept = edges.filter((e) => {
    if (!groups.has(e.from) && !groups.has(e.to)) return true;
    drop('subgraph-edge', stmts.find((s) => s.text.includes(e.from) && s.text.includes(e.to))?.line ?? 1);
    return false;
  });
  for (const g of groups.keys()) {
    const n = nodes.get(g);
    // A subgraph id used in a connection created a node: it is the group, not an element
    if (n && n.label === undefined) nodes.delete(g);
  }

  return { ok: true, tag: 'flow', attrs: { direction: dir === 'LR' || dir === 'RL' ? 'lr' : 'tb' }, body: writeFlow(nodes, groups, kept), dropped: dropped.sort((a, b) => a.line - b.line) };
}

/** Text of a label: without quotes, Markdown backticks and line breaks. */
function cleanText(s: string): string {
  return s
    .replace(/^"|"$/g, '')
    .replace(/^`|`$/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/#quot;/g, '"').replace(/#amp;/g, '&').replace(/#lt;/g, '<').replace(/#gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A name in the shorthand must not contain what the shorthand uses itself: colon, tag brackets, arrows. */
function safeName(s: string): string {
  return s
    .replace(/\s*:\s*/g, ' – ')
    .replace(/\[/g, '(').replace(/\]/g, ')')
    .replace(/\s+(-+>|--+|\.\.+>?|<-+|o--|--o)\s+/g, ' → ')
    .replace(/^[#$/]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function writeFlow(nodes: Map<string, FNode>, groups: Map<string, FGroup>, edges: FEdge[]): string {
  const name = new Map<string, string>();
  for (const n of nodes.values()) name.set(n.id, safeName(n.label ?? n.id) || n.id);
  const titles = new Map<string, string>();
  for (const g of groups.values()) titles.set(g.id, safeName(g.title) || g.id);

  // Equal names would merge into one element: those get a key ("k = Name", connected via $k)
  const count = new Map<string, number>();
  for (const v of [...name.values(), ...titles.values()]) count.set(v.toLowerCase(), (count.get(v.toLowerCase()) ?? 0) + 1);
  const keys = new Map<string, string>();
  const usedKeys = new Set<string>();
  for (const n of nodes.values()) {
    if ((count.get(name.get(n.id)!.toLowerCase()) ?? 0) < 2) continue;
    let k = /^[A-Za-z_][\w-]*$/.test(n.id) ? n.id : `n${n.order + 1}`;
    while (usedKeys.has(k)) k += '_';
    usedKeys.add(k);
    keys.set(n.id, k);
  }
  for (const g of groups.values()) {
    const tl = titles.get(g.id)!;
    if ((count.get(tl.toLowerCase()) ?? 0) > 1) titles.set(g.id, `${tl} (${g.id})`);
  }

  const ref = (id: string) => (keys.has(id) ? `$${keys.get(id)}` : name.get(id)!);
  const decl = (n: FNode) => `${keys.has(n.id) ? `${keys.get(n.id)} = ` : ''}${name.get(n.id)}${n.decision ? ' [decision]' : ''}`;
  const inEdge = new Set(edges.flatMap((e) => [e.from, e.to]));
  const out: string[] = [];

  // Groups with their elements, nested by indentation
  const hasContent = (g: string): boolean =>
    [...nodes.values()].some((n) => n.group === g) || [...groups.values()].some((c) => c.parent === g && hasContent(c.id));
  const writeGroup = (g: FGroup, indent: string) => {
    if (!hasContent(g.id)) return;
    out.push(`${indent}${titles.get(g.id)}:`);
    for (const n of nodes.values()) if (n.group === g.id) out.push(`${indent}  ${decl(n)}`);
    for (const c of groups.values()) if (c.parent === g.id) writeGroup(c, indent + '  ');
  };
  for (const g of groups.values()) if (!g.parent || !groups.has(g.parent)) writeGroup(g, '');

  // Elements outside groups that need a line of their own: key, tag or no connection
  for (const n of nodes.values()) {
    if (n.group && groups.has(n.group)) continue;
    if (keys.has(n.id) || n.decision || !inEdge.has(n.id)) out.push(decl(n));
  }
  if (out.length && edges.length) out.push('');
  for (const e of edges) out.push(`${ref(e.from)} ${e.dashed ? '-->' : '->'} ${ref(e.to)}${e.label ? `: ${e.label}` : ''}`);
  return out.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Mermaid blocks in a page

export interface MermaidBlock {
  /** Offsets of the whole block in the text, fence lines included; end after the closing line break */
  start: number;
  end: number;
  /** Line of the opening fence (1-based) */
  line: number;
  /** Indentation of the fence (blocks in lists) */
  indent: string;
  code: string;
}

/** Fenced blocks with the language "mermaid", not inside other fences. */
export function findMermaidBlocks(text: string): MermaidBlock[] {
  const out: MermaidBlock[] = [];
  const lines = text.split('\n');
  let pos = 0;
  let open: { ch: string; len: number; indent: string; mermaid: boolean; start: number; line: number; body: string[] } | null = null;
  lines.forEach((l, i) => {
    const lineStart = pos;
    pos += l.length + 1;
    const f = /^(\s*)(`{3,}|~{3,})\s*([^`\s]*)?.*$/.exec(l.replace(/\r$/, ''));
    if (!open) {
      if (f && f[1].length <= 12) open = { ch: f[2][0], len: f[2].length, indent: f[1], mermaid: (f[3] ?? '').toLowerCase() === 'mermaid', start: lineStart, line: i + 1, body: [] };
      return;
    }
    const close = /^(\s*)(`{3,}|~{3,})\s*$/.exec(l.replace(/\r$/, ''));
    if (close && close[2][0] === open.ch && close[2].length >= open.len) {
      if (open.mermaid) {
        const ind = open.indent;
        out.push({ start: open.start, end: Math.min(pos, text.length), line: open.line, indent: ind, code: open.body.map((b) => (b.startsWith(ind) ? b.slice(ind.length) : b.trimStart())).join('\n') });
      }
      open = null;
      return;
    }
    open.body.push(l.replace(/\r$/, ''));
  });
  return out;
}

/** The converted diagram as a component tag, indented like the block. */
export function componentFor(c: Converted, indent = ''): string {
  const attrs = Object.entries(c.attrs).map(([k, v]) => ` ${k}="${v}"`).join('');
  const body = c.body.split('\n').map((l) => (l ? `${indent}  ${l}` : '')).join('\n');
  return `${indent}<${c.tag}${attrs}>\n${body}\n${indent}</${c.tag}>`;
}

export interface TextConversion {
  text: string;
  /** Every Mermaid block with its result; converted ones are replaced in `text` */
  blocks: (MermaidBlock & { result: MermaidResult; replaced: boolean })[];
}

/**
 * Replaces convertible Mermaid blocks. `available` says whether the docs have the target type
 * (a converted block without its type would only be an unknown tag).
 */
export function convertMermaidInText(text: string, available: (tag: string) => boolean): TextConversion {
  const blocks = findMermaidBlocks(text).map((b) => {
    const result = convertMermaid(b.code);
    return { ...b, result, replaced: result.ok && available(result.tag) };
  });
  let out = text;
  for (const b of [...blocks].reverse()) {
    if (!b.replaced || !b.result.ok) continue;
    const nl = text.slice(b.start, b.end).endsWith('\n') ? '\n' : '';
    out = out.slice(0, b.start) + componentFor(b.result, b.indent) + nl + out.slice(b.end);
  }
  return { text: out, blocks };
}
