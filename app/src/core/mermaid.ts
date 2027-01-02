// Mermaid → Dyadox, and back for graph and sequence diagrams (end of file).
//
// Mermaid blocks are drawn with Mermaid itself (mermaidElement.ts). This file turns them into a Dyadox diagram for
// whoever wants one: read with our own parser and written as the shorthand of a Dyadox type. Used by the button
// "Convert" in the Mermaid editor, `dyadox convert` and the MCP tool `convert_mermaid`.
//
// Supported so far: flowchart / graph → flow, sequenceDiagram → sequence, pie and xychart → bars,
// gantt → gantt, gitGraph → git-graph. For other Mermaid types MERMAID_TYPES names the matching Dyadox type, so that
// the convert command can say what to rebuild by hand.
//
// Purely functional (no DOM, no store): runs in the app, in the CLI and in tests.
import type { Dialect, GraphModel, GNode, GGroup } from '../plugins/graph/model';
import type { ArrowSpec } from '../plugins/graph/spec';
import type { parseSequence } from '../plugins/charts';
import { canonicalKeyword, keywordForms, type KEYWORDS } from './i18n/keywords';
import { mermaidType } from './mermaidBlocks';

/** Mermaid diagram type (first word) → matching Dyadox type. */
export const MERMAID_TYPES: Record<string, string> = {
  flowchart: 'flow',
  graph: 'flow',
  sequencediagram: 'sequence',
  classdiagram: 'classes',
  erdiagram: 'erd',
  statediagram: 'states',
  'statediagram-v2': 'states',
  gantt: 'gantt',
  gitgraph: 'git-graph',
  mindmap: 'mindmap',
  pie: 'bars',
  xychart: 'bars',
  'xychart-beta': 'bars',
};

/** What a conversion had to leave out; the caller words it for the user. */
export type Dropped =
  | 'styling'        // classDef, class, style, linkStyle, :::class
  | 'click'          // click handlers and links
  | 'shape'          // shapes without a counterpart (only the text is kept)
  | 'arrowhead'      // undirected lines, circle and cross ends, arrows in both directions
  | 'subgraph-edge'  // connections from or to a subgraph
  | 'axis'           // axis titles and ranges of a chart (bars starts at 0 and has no axis titles)
  | 'series'         // further data series of a chart (bars stacks several values, Mermaid draws them side by side)
  | 'title'          // title inside the picture: the heading of the page says it
  | 'time'           // times of day: a Gantt chart has whole days
  | 'unparsed'       // a line the converter did not understand
  | 'kind'           // export: kinds (tags) other than "decision", "db" and, in a sequence, "person"
  | 'description'    // export: descriptions, members, texts at the ends of a connection
  | 'link';          // export: links to pages

export interface Converted {
  ok: true;
  /** Dyadox type, e.g. "flow" */
  tag: string;
  attrs: Record<string, string>;
  /** Shorthand of the Dyadox type */
  body: string;
  /** Left out, with the line in the Mermaid code (1-based), each kind once per line */
  dropped: { kind: Dropped; line: number }[];
}
export interface NotConverted {
  ok: false;
  /** Mermaid type as written (first word), '' if empty */
  type: string;
  /** Matching Dyadox type, if there is one */
  target?: string;
  reason: 'empty' | 'unsupported' | 'unknown';
}
export type MermaidResult = Converted | NotConverted;


/** Kinds of flow that a shape of Mermaid stands for. */
type FlowKind = keyof (typeof KEYWORDS)['flowKind'];
/** How the docs write a kind of flow; undefined if their flow does not have it. */
export type KindForm = (kind: FlowKind) => string | undefined;

/**
 * The kinds as the flow of the docs knows them: German docs may say `frage` for `decision`, and docs with an older
 * version of the type do not have all of them.
 */
export const kindForm = (flow: Dialect): KindForm => (kind) => {
  const key = keywordForms('flowKind', kind).map((form) => flow.tagAliases?.[form]).find((k) => k !== undefined);
  return key === undefined ? undefined : flow.spellTag?.(key) ?? key;
};

/** Converts the content of a Mermaid block. `form`: how the kinds of flow are written (default: in English). */
export function convertMermaid(code: string, form: KindForm = (kind) => kind): MermaidResult {
  const stmts = statements(code);
  if (!stmts.length) return { ok: false, type: '', reason: 'empty' };
  const type = mermaidType(code);
  const target = MERMAID_TYPES[type.toLowerCase()];
  if (target === 'flow') return convertFlowchart(stmts, form);
  if (target === 'sequence') return convertSequence(stmts);
  if (type.toLowerCase() === 'pie') return convertPie(stmts);
  if (target === 'bars') return convertXyChart(stmts);
  if (target === 'gantt') return convertGantt(stmts, type);
  if (target === 'git-graph') return convertGitGraph(stmts, code);
  return target ? { ok: false, type, target, reason: 'unsupported' } : { ok: false, type, reason: 'unknown' };
}

// ---------------------------------------------------------------------------------------------
// Statements: lines without %% comments, split at ";" outside quotes and brackets

interface Stmt { text: string; line: number }

function statements(code: string): Stmt[] {
  const out: Stmt[] = [];
  code.replace(/\r\n?/g, '\n')
    // Front matter (title, config such as layout and look) and %%{init}%% (a comment below): Dyadox draws
    // with its own layout and theme, so Mermaid's defaults and settings do not apply. Lines keep their numbers.
    .replace(/^\s*---\n[\s\S]*?\n---[ \t]*(?=\n|$)/, (m) => m.replace(/[^\n]/g, ''))
    .split('\n').forEach((raw, i) => {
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

interface FNode { id: string; label?: string; kind?: FlowKind; group?: string; order: number }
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
/**
 * Names of shapes, `A@{ shape: … }` (Mermaid 11.3), by what they mean in flow. `terminal` is a start or an end, which
 * the connections tell. All other names have no counterpart: the text stays, in a box.
 */
const SHAPE_NAMES: Record<FlowKind | 'plain' | 'terminal', string[]> = {
  plain: ['rect', 'rectangle', 'proc', 'process', 'rounded', 'event', 'stadium', 'pill'],
  terminal: ['terminal'],
  start: ['start', 'sm-circ', 'small-circle'],
  end: ['stop', 'fr-circ', 'framed-circle'],
  decision: ['decision', 'diamond', 'diam', 'question'],
  db: ['database', 'db', 'cylinder', 'cyl', 'datastore', 'data-store'],
  document: ['document', 'doc', 'documents', 'docs', 'st-doc', 'stacked-document', 'lin-doc', 'lined-document', 'tag-doc', 'tagged-document'],
  person: ['person'],
};
const MEANING = new Map(Object.entries(SHAPE_NAMES).flatMap(([kind, names]) => names.map((n) => [n, kind as keyof typeof SHAPE_NAMES] as const)));

const ID_RE = /[\p{L}\p{N}_]+(?:[.\-][\p{L}\p{N}_]+)*/uy;
/** Connection with text in the middle: "-- text -->", "== text ==>", "-. text .->" */
const TEXT_EDGE_RE = /(<)?(--|==|-\.)\s+(.+?)\s*(--+>|---+|--[ox](?![\w])|==+>|===+|\.-+>|\.-+)/y;
/** Plain connection, optionally with |text| */
const EDGE_RE = /(<)?(-\.+->|-\.+-|==+>|==+[ox](?![\w])|===+|--+>|--+[ox](?![\w])|---+)\s*(?:\|([^|]*)\|)?/y;

function convertFlowchart(stmts: Stmt[], form: KindForm): MermaidResult {
  const head = /^(?:flowchart|graph)(?:\s+(TD|TB|BT|LR|RL))?\s*$/i.exec(stmts[0].text);
  const dir = (head?.[1] ?? 'TB').toUpperCase();
  const dropped: Converted['dropped'] = [];
  const drop = (kind: Dropped, line: number) => { if (!dropped.some((d) => d.kind === kind && d.line === line)) dropped.push({ kind, line }); };
  if (!head) drop('unparsed', stmts[0].line);

  const nodes = new Map<string, FNode>();
  const groups = new Map<string, FGroup>();
  const edges: FEdge[] = [];
  const stack: string[] = [];
  /** Elements that are a start or an end, with their line */
  const terminals = new Map<FNode, number>();
  /** Gives an element a kind, or reports its shape if the flow of the docs has no such kind. */
  const setKind = (n: FNode, kind: FlowKind, line: number) => { if (form(kind)) n.kind = kind; else drop('shape', line); };

  const node = (id: string): FNode => {
    let n = nodes.get(id);
    if (!n) { n = { id, group: stack[stack.length - 1], order: nodes.size }; nodes.set(id, n); }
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
        const meaning = shape && MEANING.get(shape);
        if (meaning === 'terminal') terminals.set(n, line);
        else if (meaning && meaning !== 'plain') setKind(n, meaning, line);
        else if (shape && !meaning) drop('shape', line);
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
          if (kind === 'decision') setKind(n, 'decision', line);
          else if (kind === 'database') setKind(n, 'db', line);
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
  // "terminal": nothing leads to it or nothing leaves it. In between it is a step like any other
  for (const [n, line] of terminals) {
    const into = kept.some((e) => e.to === n.id), out = kept.some((e) => e.from === n.id);
    if (into !== out) setKind(n, into ? 'end' : 'start', line);
  }
  for (const g of groups.keys()) {
    const n = nodes.get(g);
    // A subgraph id used in a connection created a node: it is the group, not an element
    if (n && n.label === undefined) nodes.delete(g);
  }

  return { ok: true, tag: 'flow', attrs: { direction: dir === 'LR' || dir === 'RL' ? 'lr' : 'tb' }, body: writeFlow(nodes, groups, kept, form), dropped: dropped.sort((a, b) => a.line - b.line) };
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

function writeFlow(nodes: Map<string, FNode>, groups: Map<string, FGroup>, edges: FEdge[], form: KindForm): string {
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
  const decl = (n: FNode) => `${keys.has(n.id) ? `${keys.get(n.id)} = ` : ''}${name.get(n.id)}${n.kind ? ` [${form(n.kind)}]` : ''}`;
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
    if (keys.has(n.id) || n.kind || !inEdge.has(n.id)) out.push(decl(n));
  }
  if (out.length && edges.length) out.push('');
  for (const e of edges) out.push(`${ref(e.from)} ${e.dashed ? '-->' : '->'} ${ref(e.to)}${e.label ? `: ${e.label}` : ''}`);
  return out.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Sequence diagram

/** Mermaid arrows, longest first: dashed ("--") or solid, head ">>" (arrow), ")" (async), "x" (cross) or none. */
const SEQ_MSG_RE = /^(.+?)\s*(<<-->>|<<->>|-->>|->>|--[x)]|-[x)]|-->|->)\s*([+-]?)\s*(.+?)\s*(?::\s*(.*))?$/;

/**
 * sequenceDiagram → sequence. Participants keep their order (declared ones up front, actors as [person]),
 * frames (loop, alt/else, opt, par/and) keep their nesting, activations follow from call and reply in Dyadox,
 * so activate/deactivate and +/- are not needed.
 */
function convertSequence(stmts: Stmt[]): MermaidResult {
  const dropped: Converted['dropped'] = [];
  const drop = (kind: Dropped, line: number) => { if (!dropped.some((d) => d.kind === kind && d.line === line)) dropped.push({ kind, line }); };
  const attrs: Record<string, string> = {};
  const names = new Map<string, string>();
  const name = (id: string) => names.get(id) ?? (safeName(cleanText(id)) || id);
  const decls: string[] = [];
  const body: string[] = [];
  /** Open frames: true if written (loop, alt …), false if left out (box, rect, critical, break) */
  const stack: boolean[] = [];
  const indent = () => '  '.repeat(stack.filter(Boolean).length);
  if (!/^sequenceDiagram\s*$/i.test(stmts[0].text)) drop('unparsed', stmts[0].line);
  for (const s of stmts.slice(1)) {
    const t = s.text;
    let m: RegExpExecArray | null;
    if (/^(title|acc(Title|Descr))\b/i.test(t) || /^(de)?activate\s/i.test(t)) continue;
    if (/^autonumber\b/i.test(t)) { attrs.numbered = 'yes'; continue; }
    if ((m = /^(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/i.exec(t))) {
      const n = safeName(cleanText(m[3] ?? m[2])) || m[2];
      names.set(m[2], n);
      decls.push(`${n}${m[1].toLowerCase() === 'actor' ? ' [person]' : ''}`);
      continue;
    }
    if ((m = /^(loop|alt|opt|par)\b\s*(.*)$/i.exec(t))) {
      body.push(`${indent()}${m[1].toLowerCase()}: ${cleanText(m[2])}`.trimEnd());
      stack.push(true);
      continue;
    }
    if ((m = /^(else|and)\b\s*(.*)$/i.exec(t)) && stack.at(-1)) {
      body.push(`${indent().slice(2)}else: ${cleanText(m[2])}`.trimEnd());
      continue;
    }
    if (/^(box|rect|critical|break|option)\b/i.test(t)) {
      drop(/^(box|rect)/i.test(t) ? 'styling' : 'unparsed', s.line);
      if (!/^option\b/i.test(t)) stack.push(false);
      continue;
    }
    if (/^end$/i.test(t)) {
      if (stack.pop()) body.push(`${indent()}end`);
      continue;
    }
    if ((m = /^note\s+(?:over|left of|right of)\s+([^:]+?)\s*:\s*(.*)$/i.exec(t))) {
      body.push(`${indent()}note ${m[1].split(',').map((x) => name(x.trim())).join(', ')}: ${cleanText(m[2])}`);
      continue;
    }
    if ((m = SEQ_MSG_RE.exec(t))) {
      const arrow = m[2];
      if (!/(>>|\))$/.test(arrow) || arrow.startsWith('<<')) drop('arrowhead', s.line);
      const label = cleanText(m[5] ?? '');
      body.push(`${indent()}${name(m[1])} ${arrow.includes('--') || arrow.endsWith(')') ? '-->' : '->'} ${name(m[4])}${label ? `: ${label}` : ''}`);
      continue;
    }
    drop('unparsed', s.line);
  }
  while (stack.length) if (stack.pop()) body.push(`${indent()}end`);
  return { ok: true, tag: 'sequence', attrs, body: [...decls, ...body].join('\n'), dropped: dropped.sort((a, b) => a.line - b.line) };
}

// ---------------------------------------------------------------------------------------------
// Charts: pie and xychart → bars

/** Label of a bars row: no leading "#" or "//" (comment in the shorthand), no line breaks. */
function barLabel(s: string): string {
  return cleanText(s).replace(/^(#|\/\/)+\s*/, '').trim();
}

/** Attribute value: no double quotes (componentFor writes them unescaped). */
const attrText = (s: string) => cleanText(s).replace(/"/g, "'");

/**
 * Number as written in Mermaid (always with a decimal point) in a form bars reads the same in every document
 * language: "1.234" would be 1234 in bars, so it becomes "1.2340". Null if it is no number.
 */
function barNumber(s: string): string | null {
  let v = s.trim().replace(/^\+/, '');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(v)) return null;
  v = v.replace(/^(-?)\./, '$10.').replace(/\.$/, '');
  return /^-?\d{1,3}(\.\d{3})+$/.test(v) ? `${v}0` : v;
}

/** Items of "[a, "b, c", 3]": split at commas outside quotes. Null if it is no list. */
function listItems(s: string): string[] | null {
  const m = /^\[(.*)\]$/.exec(s.trim());
  if (!m) return null;
  const out: string[] = [];
  let cur = '', quote = false;
  for (const c of m[1]) {
    if (c === '"') { quote = !quote; cur += c; } else if (c === ',' && !quote) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  if (cur.trim() || out.length) out.push(cur.trim());
  return out;
}

/** pie [showData] [title …], lines "Label" : value → bars with scale="share" (each bar its share of the total). */
function convertPie(stmts: Stmt[]): MermaidResult {
  const dropped: Converted['dropped'] = [];
  const drop = (kind: Dropped, line: number) => { if (!dropped.some((d) => d.kind === kind && d.line === line)) dropped.push({ kind, line }); };
  const attrs: Record<string, string> = {};
  const head = /^pie(?:\s+showData)?(?:\s+title\s+(.*))?$/i.exec(stmts[0].text);
  if (!head) drop('unparsed', stmts[0].line);
  else if (head[1]) attrs.title = attrText(head[1]);
  const rows: string[] = [];
  for (const s of stmts.slice(1)) {
    const t = s.text;
    if (/^showData$/i.test(t) || /^acc(Title|Descr)\b/i.test(t)) continue;
    const title = /^title\s+(.*)$/i.exec(t);
    if (title) { attrs.title = attrText(title[1]); continue; }
    const m = /^"([^"]*)"\s*:\s*(\S+)$/.exec(t) ?? /^([^":]+?)\s*:\s*(\S+)$/.exec(t);
    const value = m && barNumber(m[2]);
    if (!m || value === null) { drop('unparsed', s.line); continue; }
    rows.push(`${barLabel(m[1]) || '?'}: ${value}`);
  }
  attrs.scale = 'share';
  return { ok: true, tag: 'bars', attrs, body: rows.join('\n'), dropped };
}

/**
 * xychart-beta [horizontal]: x-axis categories (or a number range), bar and line series → bars. bars shows one
 * series as bars or columns; several values per row would be stacked, while Mermaid draws them side by side.
 * So the first bar series is kept (or, without bars, the first line, drawn as a line) and the rest is reported.
 */
function convertXyChart(stmts: Stmt[]): MermaidResult {
  const dropped: Converted['dropped'] = [];
  const drop = (kind: Dropped, line: number) => { if (!dropped.some((d) => d.kind === kind && d.line === line)) dropped.push({ kind, line }); };
  const head = /^xychart(?:-beta)?(?:\s+(horizontal|vertical))?\s*$/i.exec(stmts[0].text);
  if (!head) drop('unparsed', stmts[0].line);
  const attrs: Record<string, string> = {};
  let labels: string[] | null = null;
  let range: [number, number] | null = null;
  const series: { kind: 'bar' | 'line'; values: string[]; line: number }[] = [];
  for (const s of stmts.slice(1)) {
    const t = s.text;
    if (/^acc(Title|Descr)\b/i.test(t)) continue;
    const title = /^title\s+(.*)$/i.exec(t);
    if (title) { attrs.title = attrText(title[1]); continue; }
    if (/^y-axis\b/i.test(t)) { drop('axis', s.line); continue; }
    if (/^x-axis\b/i.test(t)) {
      // x-axis ["Title"] [a, b] | ["Title"] 0 --> 10; a title without quotes is one word
      let rest = t.slice(6).trim();
      const title = /^("[^"]*"|[^\s"[\d-][^\s]*)\s*(?=[[\d-]|$)/.exec(rest);
      if (title) { drop('axis', s.line); rest = rest.slice(title[0].length).trim(); }
      const items = listItems(rest);
      const r = /^(-?[\d.]+)\s*-->\s*(-?[\d.]+)$/.exec(rest);
      if (items) labels = items.map(barLabel);
      else if (r) range = [Number(r[1]), Number(r[2])];
      else if (rest) drop('unparsed', s.line);
      continue;
    }
    const d = /^(bar|line)\s*(?:"[^"]*"\s*)?(\[.*\])$/i.exec(t);
    const items = d && listItems(d[2]);
    const values = items?.map(barNumber);
    if (!d || !values || values.some((v) => v === null)) { drop('unparsed', s.line); continue; }
    series.push({ kind: d[1].toLowerCase() as 'bar' | 'line', values: values as string[], line: s.line });
  }
  const kept = series.find((x) => x.kind === 'bar') ?? series[0];
  for (const x of series) if (x !== kept) drop('series', x.line);
  const n = kept?.values.length ?? 0;
  const label = (i: number): string => {
    if (labels?.[i]) return labels[i];
    if (range) {
      const v = n > 1 ? range[0] + ((range[1] - range[0]) * i) / (n - 1) : range[0];
      return String(Math.round(v * 100) / 100);
    }
    return String(i + 1);
  };
  const rows = (kept?.values ?? []).map((v, i) => `${label(i)}: ${v}`);
  // Mermaid draws vertical columns by default; "horizontal" gives bars, the default of bars
  if (kept?.kind === 'line') attrs.form = 'line';
  else if (head?.[1]?.toLowerCase() !== 'horizontal') attrs.form = 'columns';
  dropped.sort((a, b) => a.line - b.line);
  return { ok: true, tag: 'bars', attrs, body: rows.join('\n'), dropped };
}

// ---------------------------------------------------------------------------------------------
// gantt

/** What a `dateFormat` may contain; everything else (times alone, timestamps, quarters, day of the year) is no date. */
const DATE_TOKEN_RE = /YYYY|YY|MMMM|MMM|MM|M|Do|DD|D|HH|H|hh|h|mm|m|ss|s|SSS|A|a|\[[^\]]*\]|[^A-Za-z]+|[A-Za-z]+/g;
const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const DURATION_RE = /^(\d+(?:\.\d+)?)(ms|[smhdwMy])$/;
/** Length of a duration unit in days; months and years follow the calendar */
const UNIT_DAYS: Record<string, number> = { ms: 1 / 864e5, s: 1 / 86400, m: 1 / 1440, h: 1 / 24, d: 1, w: 7 };
/** Times below a few seconds are rounding errors */
const SAME = 1e-4;

/** Reader for dates in a `dateFormat`: days since 1970, with the time as the part of the day. Null if the format has no year. */
function dateReader(format: string): ((s: string) => number | null) | null {
  const tokens = format.match(DATE_TOKEN_RE) ?? [];
  const keys: string[] = [];
  let re = '';
  for (const k of tokens) {
    const part: Record<string, string> = {
      YYYY: '(\\d{4})', YY: '(\\d{2})', MMMM: '(\\p{L}+)', MMM: '(\\p{L}{3})', MM: '(\\d{1,2})', M: '(\\d{1,2})',
      DD: '(\\d{1,2})', D: '(\\d{1,2})', Do: '(\\d{1,2})(?:st|nd|rd|th)', HH: '(\\d{1,2})', H: '(\\d{1,2})', hh: '(\\d{1,2})', h: '(\\d{1,2})',
      mm: '(\\d{1,2})', m: '(\\d{1,2})', ss: '(\\d{1,2})', s: '(\\d{1,2})', SSS: '(\\d{3})', A: '([AP]M)', a: '([ap]m)',
    };
    if (part[k]) { re += part[k]; keys.push(k); }
    else if (/^[A-Za-z]/.test(k) && k !== 'T' && k !== 'Z') return null;
    else re += k.replace(/^\[|\]$/g, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  if (!keys.some((k) => k[0] === 'Y')) return null;
  const own = new RegExp(`^${re}$`, 'iu');
  const day = (y: number, mo: number, d: number, time = 0) => {
    const at = new Date(Date.UTC(y, mo - 1, d));
    return at.getUTCMonth() === mo - 1 && at.getUTCDate() === d ? at.getTime() / 864e5 + time : null;
  };
  return (s) => {
    const m = own.exec(s);
    if (!m) {
      // as in Mermaid: an ISO date is understood in every format
      const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
      return iso ? day(+iso[1], +iso[2], +iso[3]) : null;
    }
    let y = 0, mo = 1, d = 1, h = 0, sec = 0, pm: boolean | null = null;
    keys.forEach((k, i) => {
      const v = m[i + 1];
      if (k === 'YYYY') y = +v;
      else if (k === 'YY') y = +v + (+v > 68 ? 1900 : 2000);
      else if (k === 'MMM' || k === 'MMMM') mo = MONTH_KEYS.indexOf(v.slice(0, 3).toLowerCase()) + 1;
      else if (k[0] === 'M') mo = +v;
      else if (k[0] === 'D') d = +v;
      else if (k[0] === 'H' || k[0] === 'h') h = +v;
      else if (k[0] === 'm') sec += +v * 60;
      else if (k[0] === 's') sec += +v;
      else if (k === 'A' || k === 'a') pm = v.toLowerCase() === 'pm';
    });
    if (pm !== null) h = (h % 12) + (pm ? 12 : 0);
    return mo ? day(y, mo, d, h / 24 + sec / 86400) : null;
  };
}

function addDuration(start: number, n: number, unit: string): number {
  if (unit !== 'M' && unit !== 'y') return start + n * UNIT_DAYS[unit];
  const day = Math.floor(start), at = new Date(day * 864e5), months = Math.round(unit === 'y' ? n * 12 : n);
  const y = at.getUTCFullYear(), m = at.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(at.getUTCDate(), last)) / 864e5 + start - day;
}

interface GanttTask {
  name: string;
  tags: string[];
  kind: 'bar' | 'milestone' | 'vert';
  id?: string;
  /** As written: a date, "after a b", or undefined (right after the task before) */
  from?: string;
  /** As written: a date, a duration or "until a b" */
  to: string;
  section: number;
  line: number;
  /** Resolved times in days since 1970. `shown`: where the bar ends; `end` also counts excluded days behind it */
  start?: number;
  end?: number;
  shown?: number;
}

/**
 * gantt → <gantt>. Mermaid computes most dates (durations, "after", excluded days); Dyadox has the dates in the text, so
 * they are computed here the way Mermaid does, and "after" also becomes a dependency line. Dyadox counts in whole days.
 */
function convertGantt(stmts: Stmt[], type: string): MermaidResult {
  const dropped: Converted['dropped'] = [];
  const drop = (kind: Dropped, line: number) => { if (!dropped.some((d) => d.kind === kind && d.line === line)) dropped.push({ kind, line }); };
  const attrs: Record<string, string> = {};
  const sections: string[] = [], tasks: GanttTask[] = [];
  const excludes: string[] = [], includes: string[] = [];
  let format = 'YYYY-MM-DD', inclusive = false, weekend = 5;
  if (!/^gantt\s*$/i.test(stmts[0].text)) drop('unparsed', stmts[0].line);
  for (const s of stmts.slice(1)) {
    const t = s.text;
    let m: RegExpExecArray | null;
    if ((m = /^dateFormat\s+(.+)$/i.exec(t))) { format = m[1].trim(); continue; }
    if (/^inclusiveEndDates\b/i.test(t)) { inclusive = true; continue; }
    if ((m = /^(excludes|includes)\s+(.+)$/i.exec(t))) { (m[1].toLowerCase() === 'excludes' ? excludes : includes).push(...m[2].toLowerCase().split(/[\s,]+/).filter(Boolean)); continue; }
    if ((m = /^weekend\s+(friday|saturday)$/i.exec(t))) { weekend = WEEKDAYS.indexOf(m[1].toLowerCase()); continue; }
    if ((m = /^todayMarker\s+(.+)$/i.exec(t))) { if (m[1].trim().toLowerCase() === 'off') attrs.today = 'off'; else drop('styling', s.line); continue; }
    // Dyadox divides the axis by its width
    if (/^(axisFormat|tickInterval|weekday|topAxis|displayMode)\b/i.test(t) || /^acc(Title|Descr)\b/i.test(t)) continue;
    if (/^title\s/i.test(t)) { drop('title', s.line); continue; }
    if (/^click\s/i.test(t)) { drop('click', s.line); continue; }
    if ((m = /^section\s+(.+)$/i.exec(t))) { sections.push(taskName(m[1]) || '?'); continue; }
    const ci = t.indexOf(':');
    const name = taskName(t.slice(0, Math.max(0, ci)));
    if (!name) { drop('unparsed', s.line); continue; }
    const data = t.slice(ci + 1).split(',').map((x) => x.trim());
    const task: GanttTask = { name, tags: [], kind: 'bar', to: '', section: sections.length - 1, line: s.line };
    for (; data.length && /^(active|done|crit|milestone|vert)$/.test(data[0]); data.shift()) {
      if (data[0] === 'milestone' || data[0] === 'vert') task.kind = data[0];
      else task.tags.push({ active: 'in-progress', done: 'done', crit: 'critical' }[data[0]]!);
    }
    if (!data.length || data.length > 3) { drop('unparsed', s.line); continue; }
    task.to = data.pop()!;
    task.from = data.pop();
    task.id = data.pop();
    tasks.push(task);
  }

  const read = dateReader(format);
  // Only times of day or plain numbers: a picture of hours, which <gantt> does not have
  if (!read) return { ok: false, type, reason: 'unknown' };
  const isExcluded = (day: number) => {
    const wd = (((day + 3) % 7) + 7) % 7;
    const listed = (list: string[]) => list.includes(WEEKDAYS[wd]) || list.some((x) => read(x) === day);
    return !listed(includes) && (listed(excludes) || (excludes.includes('weekends') && (wd === weekend || wd === weekend + 1)));
  };
  const ids = (s: string) => s.trim().split(/\s+/);
  const byId = new Map(tasks.filter((x) => x.id).map((x) => [x.id!, x]));
  const busy = new Set<GanttTask>();
  /** Computes start and end of a task and, before it, of the tasks it refers to. False if something is missing. */
  const resolve = (k: number): boolean => {
    const task = tasks[k];
    if (!task || busy.has(task)) return false;
    if (task.end !== undefined) return true;
    busy.add(task);
    const others = (list: string) => ids(list).map((id) => byId.get(id)).filter((x): x is GanttTask => !!x && resolve(tasks.indexOf(x)));
    const startOf = (): number | null => {
      if (task.from === undefined) return resolve(k - 1) ? tasks[k - 1].end! : null;
      const after = /^after\s+(.+)$/i.exec(task.from);
      if (!after) return read(task.from);
      const ends = others(after[1]).map((x) => x.end!);
      return ends.length ? Math.max(...ends) : null;
    };
    const start = startOf();
    let end: number | null = null, shown: number | null = null;
    if (start !== null) {
      const until = /^until\s+(.+)$/i.exec(task.to), dur = DURATION_RE.exec(task.to), date = read(task.to);
      if (until) { const starts = others(until[1]).map((x) => x.start!); if (starts.length) end = Math.min(...starts); }
      else if (date !== null) end = date + (inclusive ? 1 : 0);
      else if (dur) {
        end = shown = addDuration(start, +dur[1], dur[2]);
        // Excluded days inside make the task longer, those right behind it only move the next one
        let out = false;
        for (let d = start + 1; excludes.length && d <= end + SAME && end - start < 20000; d++) {
          if (!out) shown = end;
          out = isExcluded(Math.floor(d + SAME));
          if (out) end++;
        }
      }
    }
    busy.delete(task);
    if (start === null || end === null) return false;
    task.start = start;
    task.end = Math.max(start, end);
    task.shown = Math.max(start, shown ?? end);
    return true;
  };
  const known = tasks.filter((x, k) => { const r = resolve(k); if (!r) drop('unparsed', x.line); return r; });
  if (tasks.length && !known.length) return { ok: false, type, target: 'gantt', reason: 'unsupported' };

  // "after": dependencies. They go by name, so a name that occurs several times gets its section or a number
  const edges = known.flatMap((b) => {
    const after = /^after\s+(.+)$/i.exec(b.from ?? '');
    return after ? [...new Set(ids(after[1]))].map((id) => byId.get(id)).filter((a): a is GanttTask => !!a && known.includes(a) && a !== b).map((a) => [a, b] as const) : [];
  });
  const used = new Set(known.map((x) => x.name));
  known.forEach((x, k) => {
    if (!edges.some((e) => e.includes(x)) || known.findIndex((y) => y.name === x.name) === k) return;
    const section = x.section >= 0 ? `${x.name} (${sections[x.section]})` : x.name;
    let name = section;
    for (let n = 2; used.has(name); n++) name = `${x.name} (${n})`;
    used.add(x.name = name);
  });

  const iso = (day: number) => new Date(day * 864e5).toISOString().slice(0, 10);
  const whole = (x: number) => Math.abs(x - Math.round(x)) < SAME;
  const lineOf = (x: GanttTask) => {
    const tags = x.tags.length ? ` [${x.tags.join(', ')}]` : '';
    // A milestone lies in the middle of its duration
    if (x.kind !== 'bar') return `◆ ${x.name}${tags}: ${iso(Math.floor((x.start! + x.shown!) / 2 + SAME))}`;
    if (!whole(x.start!) || !whole(x.shown!)) drop('time', x.line);
    // after a task that ends within a day: the next day, so the two do not overlap
    const first = /^after\s/i.test(x.from ?? '') ? Math.ceil(x.start! - SAME) : Math.floor(x.start! + SAME);
    const last = Math.max(first, Math.ceil(x.shown! - SAME) - 1);
    return `${x.name}${tags}: ${iso(first)}${last > first ? ` .. ${iso(last)}` : ''}`;
  };
  // Vertical markers and tasks without a section stand before the first area, where they apply to all
  const common = known.filter((x) => x.section < 0 || x.kind === 'vert').map(lineOf);
  const blocks = [common, ...sections.map((name, i) => [`== ${name} ==`, ...known.filter((x) => x.section === i && x.kind !== 'vert').map(lineOf)])];
  const chains: GanttTask[][] = [];
  for (const [a, b] of edges) { const c = chains.find((x) => x[x.length - 1] === a); if (c) c.push(b); else chains.push([a, b]); }
  blocks.push(chains.map((c) => c.map((x) => x.name).join(' -> ')));
  return { ok: true, tag: 'gantt', attrs, body: blocks.filter((b) => b.length).map((b) => b.join('\n')).join('\n\n'), dropped: dropped.sort((a, b) => a.line - b.line) };
}

/** Name of a task or section: also without the signs a milestone or an area starts with in the shorthand. */
const taskName = (s: string) => safeName(cleanText(s)).replace(/->/g, '→').replace(/^(◆|\*|<>|=+)\s*/, '').trim();

// ---------------------------------------------------------------------------------------------
// gitGraph

const GIT_ATTR_RE = /\b(id|msg|tag|type|order|parent)\s*:\s*(?:"([^"]*)"|(\S+))|"([^"]*)"/gi;

/**
 * gitGraph → <git-graph>. Mermaid has a current branch ("checkout"), the shorthand names the branch on every line.
 * A branch or merge is "a -> b" in both cases: the first time it creates b.
 */
function convertGitGraph(stmts: Stmt[], code: string): MermaidResult {
  const dropped: Converted['dropped'] = [];
  const drop = (kind: Dropped, line: number) => { if (!dropped.some((d) => d.kind === kind && d.line === line)) dropped.push({ kind, line }); };
  const attrs: Record<string, string> = {};
  const head = /^gitGraph\s*(LR|TB|BT)?\s*:?\s*$/i.exec(stmts[0].text);
  if (!head) drop('unparsed', stmts[0].line);
  else if (head[1]) attrs.direction = head[1].toUpperCase() === 'LR' ? 'lr' : 'tb';
  const branchName = (s: string) => cleanText(s).replace(/[:[\]]/g, '-').replace(/-+>/g, '→').replace(/^[#/]+/, '');
  // Tags stand in brackets at the end of a line, so a text must not end with one
  const message = (s: string) => cleanText(s).replace(/\[([^\]]*)\]$/, '($1)');
  const main = branchName(/\bmainBranchName["']?\s*:\s*["']?([^"'\s,}]+)/.exec(code)?.[1] ?? 'main');
  const branches = new Set([main]);
  /** Commits by id: for cherry-picks */
  const commits = new Map<string, { branch: string; text: string }>();
  const lines: string[] = [];
  let current = main;

  const attributes = (s: string, line: number) => {
    const a: { id: string; text: string; tags: string[] } = { id: '', text: '', tags: [] };
    let msg = '';
    const rest = s.replace(GIT_ATTR_RE, (_, key: string | undefined, quoted: string | undefined, plain: string | undefined, bare: string | undefined) => {
      const v = quoted ?? plain ?? bare ?? '';
      const k = (key ?? 'msg').toLowerCase();
      if (k === 'id') a.id = v;
      else if (k === 'msg') msg = v;
      else if (k === 'tag') { const tag = cleanText(v).replace(/,/g, ' ').replace(/\[/g, '(').replace(/\]/g, ')').trim(); if (tag) a.tags.push(tag); }
      else if (k === 'order' || (k === 'type' && v.toUpperCase() !== 'NORMAL')) drop('styling', line);
      return '';
    });
    if (rest.trim()) drop('unparsed', line);
    a.text = message(msg || a.id);
    return a;
  };
  const write = (start: string, a: { text: string; tags: string[] }, colon = false) =>
    lines.push(`${start}${colon || a.text ? ':' : ''}${a.text ? ` ${a.text}` : ''}${a.tags.length ? ` [${a.tags.join(', ')}]` : ''}`);

  for (const s of stmts.slice(1)) {
    const t = s.text;
    if (/^acc(Title|Descr)\b/i.test(t)) continue;
    const m = /^(commit|branch|checkout|switch|merge|cherry-pick)(?![\w-])\s*(.*)$/i.exec(t);
    const cmd = m?.[1].toLowerCase();
    if (!m || !cmd) { drop('unparsed', s.line); continue; }
    if (cmd === 'commit') {
      const a = attributes(m[2], s.line);
      if (a.id) commits.set(a.id, { branch: current, text: a.text });
      write(current, a, true);
      continue;
    }
    if (cmd === 'cherry-pick') {
      const a = attributes(m[2], s.line), c = commits.get(a.id);
      if (!c || c.branch === current) { drop('unparsed', s.line); continue; }
      write(`${c.branch} --> ${current}`, { text: c.text, tags: a.tags });
      continue;
    }
    const arg = /^("[^"]*"|\S+)\s*(.*)$/.exec(m[2]);
    const name = arg ? branchName(arg[1]) : '';
    if (!name || branches.has(name) === (cmd === 'branch') || (cmd === 'merge' && name === current)) { drop('unparsed', s.line); continue; }
    if (cmd === 'merge') {
      const a = attributes(arg![2], s.line);
      if (a.id) commits.set(a.id, { branch: current, text: a.text });
      write(`${name} -> ${current}`, a);
      continue;
    }
    if (arg![2]) attributes(arg![2], s.line);
    if (cmd === 'branch') { branches.add(name); lines.push(`${current} -> ${name}`); }
    current = name;
  }
  return { ok: true, tag: 'git-graph', attrs, body: lines.join('\n'), dropped: dropped.sort((a, b) => a.line - b.line) };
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
 * (a converted block without its type would only be an unknown tag), `form` how their flow writes its kinds.
 */
export function convertMermaidInText(text: string, available: (tag: string) => boolean, form?: KindForm): TextConversion {
  const blocks = findMermaidBlocks(text).map((b) => {
    const result = convertMermaid(b.code, form);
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

// ---------------------------------------------------------------------------------------------
// Dyadox → Mermaid (`dyadox convert --to mermaid`)

export interface Exported { code: string; dropped: Converted['dropped'] }

/** Kinds with a shape in every version of Mermaid: what stands around the text. */
const EXPORT_SHAPES: Record<string, [string, string] | undefined> = { decision: ['{', '}'], db: ['[(', ')]'] };

/** Text in quotes: only the quote needs escaping. */
const quoted = (s: string) => `"${s.replace(/"/g, '#quot;')}"`;

/**
 * Graph diagram → flowchart: elements, groups (subgraph), connections with label and dashed line, direction and
 * the kinds "decision" (rhombus) and "db" (cylinder). The front matter fixes layout and look, so that the drawing does not change
 * with the defaults of a Mermaid version (Mermaid 12 changed them). Lines in `dropped` are those of the shorthand.
 */
export function graphToMermaid(g: GraphModel, arrows: Record<string, ArrowSpec>, direction: string): Exported {
  const dropped: Converted['dropped'] = [];
  const drop = (kind: Dropped, line: number) => { if (!dropped.some((d) => d.kind === kind && d.line === line)) dropped.push({ kind, line }); };
  for (const e of g.errors) drop('unparsed', e.line);
  const ids = new Map<string, string>([...[...g.groups.keys()].map((k, i) => [k, `g${i + 1}`] as const), ...[...g.nodes.keys()].map((k, i) => [k, `n${i + 1}`] as const)]);
  const out = ['---', 'config:', '  layout: dagre', '  look: classic', '---', `flowchart ${direction === 'lr' ? 'LR' : 'TB'}`];
  const lost = (x: { tags: string[]; desc: string; link?: string }, line: number, kinds: string[] = []) => {
    if (x.tags.some((k) => !kinds.includes(k))) drop('kind', line);
    if (x.desc) drop('description', line);
    if (x.link) drop('link', line);
  };
  const node = (n: GNode, indent: string) => {
    const line = n.declLine ?? g.edges.find((e) => e.from === n.id || e.to === n.id)?.line ?? 0;
    const shape = n.tags.map((k) => EXPORT_SHAPES[canonicalKeyword('flowKind', k) ?? '']).find(Boolean) ?? ['[', ']'];
    lost(n, line, n.tags.filter((k) => EXPORT_SHAPES[canonicalKeyword('flowKind', k) ?? ''] === shape));
    if (n.members.length) drop('description', line);
    out.push(`${indent}${ids.get(n.id)}${shape[0]}${quoted(n.label)}${shape[1]}`);
  };
  const group = (id: string, gr: GGroup, indent: string) => {
    lost(gr, gr.line);
    out.push(`${indent}subgraph ${ids.get(id)} [${quoted(id)}]`);
    for (const n of g.nodes.values()) if (n.group === id) node(n, indent + '  ');
    for (const [c, cg] of g.groups) if (cg.parent === id) group(c, cg, indent + '  ');
    out.push(`${indent}end`);
  };
  for (const [id, gr] of g.groups) if (!gr.parent || !g.groups.has(gr.parent)) group(id, gr, '  ');
  for (const n of g.nodes.values()) if (!n.group || !g.groups.has(n.group)) node(n, '  ');
  for (const e of g.edges) {
    const a = arrows[e.arrow] ?? {};
    if ((a.start && a.start !== 'none') || (a.end && a.end !== 'arrow' && a.end !== 'none')) drop('arrowhead', e.line);
    if (e.tags.length) drop('kind', e.line);
    if (e.ends) drop('description', e.line);
    const line = (a.dashed ? '-.-' : '--') + (a.end === 'none' ? '-' : '>');
    out.push(`  ${ids.get(e.from)} ${line}${e.label ? `|${quoted(e.label)}|` : ''} ${ids.get(e.to)}`);
  }
  return { code: out.join('\n'), dropped: dropped.sort((a, b) => a.line - b.line) };
}

/** Sequence diagram → sequenceDiagram: participants (person as actor), messages, notes, frames, numbering. */
export function sequenceToMermaid(seq: ReturnType<typeof parseSequence>, numbered: boolean): Exported {
  const dropped: Converted['dropped'] = [];
  const drop = (kind: Dropped, line: number) => { if (!dropped.some((d) => d.kind === kind && d.line === line)) dropped.push({ kind, line }); };
  for (const p of seq.problems) drop('unparsed', p.line);
  const ids = new Map(seq.participants.map((p, i) => [p.name, `p${i + 1}`]));
  const out = ['sequenceDiagram', ...(numbered ? ['  autonumber'] : [])];
  for (const p of seq.participants) {
    const person = p.tags.some((k) => canonicalKeyword('sequenceKind', k) === 'person');
    if (p.tags.length > (person ? 1 : 0)) drop('kind', 0);
    if (p.desc) drop('description', 0);
    out.push(`  ${person ? 'actor' : 'participant'} ${ids.get(p.name)} as ${p.name}`);
  }
  const pids = [...ids.values()];
  /** A divider becomes a note across all participants */
  const all = [...new Set([pids[0], pids.at(-1)])].join(',');
  const open: string[] = [];
  for (const s of seq.steps) {
    const ind = '  '.repeat(open.length + 1);
    if (s.kind === 'msg') out.push(`${ind}${ids.get(s.from)}${s.async ? '-->>' : '->>'}${ids.get(s.to)}${s.label ? `: ${s.label}` : ''}`);
    else if (s.kind === 'note') out.push(`${ind}Note over ${s.over.map((x) => ids.get(x)).join(',')}: ${s.label}`);
    else if (s.kind === 'divider') out.push(`${ind}Note over ${all}: ${s.label}`);
    else if (s.kind === 'block') { out.push(`${ind}${s.op} ${s.label}`.trimEnd()); open.push(s.op); }
    else if (s.kind === 'else') out.push(`${'  '.repeat(open.length)}${open.at(-1) === 'par' ? 'and' : 'else'} ${s.label}`.trimEnd());
    else { open.pop(); out.push(`${'  '.repeat(open.length + 1)}end`); }
  }
  return { code: out.join('\n'), dropped: dropped.sort((a, b) => a.line - b.line) };
}
