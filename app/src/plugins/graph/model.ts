// Graph base: shared shorthand for all graph diagrams (C4, classes, flow).
//
//   # comment
//   Name [tag, tag]: description          → element
//   A -> B: label [tag]                   → connection (arrows per dialect)
//   A "1" -- "*" B                        → texts at the ends of a connection (multiplicities)
//   A [external] -> B                     → tags right at the name apply to the element
//   Group:                                → group, if indented lines follow below
//     A -> B
//   Class:                                → (classes) members, if indented lines start with + - ~
//     +total(): decimal
//   key = Name [tags]: description        → element with a key; reference with $key.
//                                            This way the same name can appear several times as separate elements.
//   variant: To-be                        → (not indented) what follows is a variant of the diagram: it inherits
//   - A -> B                                 everything before the first variant line (the base) and only names the differences;
//                                            "- " removes an element or connection of the base. A variant line before any
//                                            content only names the base. parseGraph reads the base, variantText one variant.
//   [Name](Page.md) [tags]: description   → element (or group) that links to a page or diagram; the name stays "Name",
//                                            connections name it without the link. The link checker finds the target
//                                            like any Markdown link (core/linkCheck.ts).
//   Name [tag, @Team]: description        → a tag with @ is the team responsible for the element. At a group it holds for
//                                            everything inside that names no team itself (teamsOf).
//   [@Team](Page.md)                      → (a line of its own) page of that team, for the whole diagram; no element
//
// Tags that are kinds of the diagram type are stored in their canonical form (the key in the description
// file), whatever alias or case was written: [extern] and [External] both become 'external' if the
// dialect lists them (Dialect.tagAliases). The written forms are kept, so that editing keeps them.
import { findParts, blankParts, type PartMatch } from '../../core/scan';
import { t as tr } from '../../core/i18n';
import { closest, editDistance } from '../../core/linkCheck';
import { canonicalKeyword } from '../../core/i18n/keywords';
import type { LineProblem } from '../../core/registry';

export interface GNode {
  id: string;                 // name, or "$key" for elements with a key
  label: string;              // displayed name
  tags: string[];             // canonical kinds (see top of file) and other tags as written
  desc: string;
  members: string[];
  group?: string;
  declLine?: number;          // line of the declaration (if any)
  memberLines: number[];
  /** Kinds as written at this element: canonical → written form (only for dialects with tagAliases). */
  tagForms?: Record<string, string>;
  /** Link target as written in "[Name](target)", relative to the file (drill-down to a page or diagram). */
  link?: string;
}

export interface GEdge {
  from: string;
  to: string;
  arrow: string;
  label: string;
  tags: string[];
  line: number;
  fromText: string;           // e.g. "Sage [extern]" as written
  toText: string;
  /** Texts at the start and end (multiplicities), in quotes beside the arrow: A "1" -- "*" B */
  ends?: [string, string];
  /** Written by indentation (Dialect.outline), not as a line of its own: `line` is the child's line. */
  implied?: boolean;
}

export interface GGroup {
  id: string;
  line: number;
  parent?: string;
  indent: number;
  tags: string[];
  desc: string;
  /** Link target as written in "[Group](target):" */
  link?: string;
}

export interface GraphModel {
  /** Pages of teams, "[@Team](target)": team tag with the @ → line and target as written */
  teams: Map<string, { line: number; link: string }>;
  nodes: Map<string, GNode>;
  edges: GEdge[];
  groups: Map<string, GGroup>;
  lines: string[];
  parts: PartMatch[];
  errors: LineProblem[];
  /** First written form of each canonical kind in the whole diagram (canonical → written form). */
  tagForms?: Map<string, string>;
}

export interface Dialect {
  arrows: string[];           // longest first is sorted automatically
  members?: boolean;          // classes: indented +/-/~ lines are members
  outline?: boolean;          // an indented element hangs below the element above it (GEdge.implied), no groups
  /** Kinds of the type: every written form in lower case (key and aliases) → canonical kind. */
  tagAliases?: Record<string, string>;
  /** Form to write for a canonical kind the diagram does not use yet (e.g. in the document language). */
  spellTag?: (kind: string) => string;
}

const TAGS_RE = /\s*\[([^\]]*)\]\s*$/;

export function splitTags(s: string): { text: string; tags: string[] } {
  const m = TAGS_RE.exec(s);
  if (!m) return { text: s.trim(), tags: [] };
  return { text: s.slice(0, m.index).trim(), tags: m[1].split(',').map((t) => t.trim()).filter(Boolean) };
}

/** Is the tag a team ("@Shop")? */
export const isTeam = (tag: string) => /^@\S/.test(tag);

/** Teams responsible for an element, as tags with the @: its own, otherwise those of the nearest group around it that names some. */
export function teamsOf(m: Pick<GraphModel, 'groups'>, n: Pick<GNode, 'tags' | 'group'>): string[] {
  let teams = n.tags.filter(isTeam);
  for (let g = m.groups.get(n.group ?? ''); g && !teams.length; g = m.groups.get(g.parent ?? '')) teams = g.tags.filter(isTeam);
  return teams;
}

/** Name written as a Markdown link: "[Name](target)" (the target without spaces, as in linkCheck.ts). */
const LINK_NAME_RE = /^\[([^\]]+)\]\(\s*<?([^)\s>]+)>?\s*\)/;

/** Splits "[Name](target)" into name and target; any other text stays as it is. */
export function splitLink(s: string): { text: string; link?: string } {
  const m = LINK_NAME_RE.exec(s.trim());
  if (!m || s.trim().length !== m[0].length) return { text: s.trim() };
  return { text: m[1].trim(), link: m[2] };
}

/** End of a link name at the start of `t` ("key = [Name](target)" included), so that a ":" in the target does not end the name. */
function linkNameEnd(t: string): number {
  const def = /^[A-Za-z_][\w-]*\s*=\s*/.exec(t);
  const at = def ? def[0].length : 0;
  const m = LINK_NAME_RE.exec(t.slice(at));
  return m ? at + m[0].length : 0;
}

/** Key definition "key = Name …" */
export const DEF_RE = /^([A-Za-z_][\w-]*)\s*=\s*(.*)$/;
export const isRef = (id: string) => id.startsWith('$');
/** Head of a declaration line: "Name" or "key = Name". */
export function declHead(n: Pick<GNode, 'id' | 'label' | 'link'>): string {
  const name = isRef(n.id) ? n.label : n.id;
  const shown = n.link ? `[${name}](${n.link})` : name;
  return isRef(n.id) ? `${n.id.slice(1)} = ${shown}` : shown;
}

/** Arrow-like token between two name parts, e.g. "--" in "A -- B": at least two of - . = < > | o * x, one of them - . or =. An ellipsis "..." is text. */
const ARROW_LIKE_RE = /\S\s+(?=[-.=<>|ox*]{2,}\s)(?!\.{3,}\s)([<>|ox*]*[-.=][-.=<>|ox*]*)\s+\S/;

/** A token in `text` that looks like an arrow but is none of `arrows`: where it stands, and the one probably meant. */
export function unknownArrow(text: string, arrows: string[]): { span: [number, number]; message: string; fix?: string } | null {
  const m = ARROW_LIKE_RE.exec(text);
  if (!m) return null;
  const arrow = m[1], from = m.index + 1 + /^\s+/.exec(m[0].slice(1))![0].length;
  const suggestion = closest(arrow, arrows);
  return {
    span: [from, from + arrow.length], fix: suggestion,
    message: tr(suggestion ? 'graph.modelArrowUnknownSuggest' : 'graph.modelArrowUnknown', { arrow, suggestion: suggestion ?? '', arrows: arrows.join(', ') }),
  };
}

function escRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseGraph(raw: string, dialect: Dialect): GraphModel {
  const parts = findParts(raw);
  const text = blankParts(raw, parts);
  const lines = text.split('\n');
  const variants = variantSections(lines);
  const baseEnd = variants[0]?.end ?? lines.length;
  const nodes = new Map<string, GNode>();
  const groups = new Map<string, GGroup>();
  const teams: GraphModel['teams'] = new Map();
  const edges: GEdge[] = [];
  const errors: GraphModel['errors'] = [];
  const defined = new Set<string>(); // $keys
  const arrows = [...dialect.arrows].sort((a, b) => b.length - a.length);
  const edgeRe = new RegExp(`^(.+?)\\s+(${arrows.map(escRe).join('|')})\\s+([^:]+?)\\s*(?::\\s*(.*))?$`);

  const tagForms = new Map<string, string>();
  /** Canonical form of a tag; remembers the written form on the node (if given) and in the diagram. */
  const canon = (tags: string[], n?: GNode): string[] => tags.map((tag) => {
    const c = dialect.tagAliases?.[tag.toLowerCase()];
    if (c === undefined) return tag;
    if (!tagForms.has(c)) tagForms.set(c, tag);
    if (n) (n.tagForms ??= {})[c] = tag;
    return c;
  });

  const ensure = (id: string, group?: string): GNode => {
    let n = nodes.get(id);
    if (!n) {
      n = { id, label: (isRef(id) && id.slice(1)) || id, tags: [], desc: '', members: [], group, memberLines: [] };
      nodes.set(id, n);
    }
    return n;
  };

  // stack of open blocks (group or class with members), by indentation
  const stack: { indent: number; kind: 'group' | 'class'; id: string }[] = [];
  // outline: the elements above the current line, by indentation
  const outline: { indent: number; id: string }[] = [];

  const indentOf = (l: string) => /^\s*/.exec(l)![0].replace(/\t/g, '  ').length;
  const nextIndented = (i: number, ind: number) => {
    for (let j = i + 1; j < lines.length; j++) {
      const t = lines[j].trim();
      if (!t || t.startsWith('#')) continue;
      return indentOf(lines[j]) > ind ? j : -1;
    }
    return -1;
  };

  for (let i = 0; i < baseEnd; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t || t.startsWith('#') || t.startsWith('//') || (i === variants[0]?.start && variants[0].name)) continue;
    const ind = indentOf(line), col = line.length - line.trimStart().length;
    while (stack.length && stack[stack.length - 1].indent >= ind) stack.pop();
    const top = stack[stack.length - 1];

    if (top?.kind === 'class') {
      const n = nodes.get(top.id)!;
      n.members.push(t);
      n.memberLines.push(i);
      continue;
    }
    const group = [...stack].reverse().find((s) => s.kind === 'group')?.id;

    const em = edgeRe.exec(t);
    if (em) {
      const fe = /\s+"([^"]*)"$/.exec(em[1]), te = /^"([^"]*)"\s+/.exec(em[3]);
      const fromText = fe ? em[1].slice(0, fe.index) : em[1], toText = te ? em[3].slice(te[0].length) : em[3];
      const f = splitTags(fromText), fl = splitLink(f.text);
      const to = splitTags(toText), tl = splitLink(to.text);
      f.text = fl.text; to.text = tl.text;
      const lab = splitTags(em[4] ?? '');
      const fn = ensure(f.text, group);
      const tn = ensure(to.text, group);
      if (fl.link) fn.link ??= fl.link;
      if (tl.link) tn.link ??= tl.link;
      for (const tg of canon(f.tags, fn)) if (!fn.tags.includes(tg)) fn.tags.push(tg);
      for (const tg of canon(to.tags, tn)) if (!tn.tags.includes(tg)) tn.tags.push(tg);
      edges.push({ from: f.text, to: to.text, arrow: em[2], label: lab.text, tags: lab.tags, line: i, fromText: fromText.trim(), toText: toText.trim(), ...(fe || te ? { ends: [fe?.[1] ?? '', te?.[1] ?? ''] as [string, string] } : {}) });
      continue;
    }

    // declaration: Name [tags]: description
    const ci = t.indexOf(':', linkNameEnd(t));
    const head = ci >= 0 ? t.slice(0, ci) : t;
    const desc = ci >= 0 ? t.slice(ci + 1).trim() : '';
    const h = splitTags(head);
    // key = Name
    const def = DEF_RE.exec(h.text);
    let label: string | undefined, link: string | undefined;
    if (def) {
      const named = splitLink(def[2]);
      h.text = '$' + def[1];
      label = named.text;
      link = named.link;
      if (!label) { errors.push({ line: i, message: tr('graph.modelRefNameMissing', { ref: h.text, key: def[1] }) }); continue; }
      if (defined.has(h.text)) errors.push({ line: i, span: [col, col + def[1].length], message: tr('graph.modelRefDuplicate', { ref: h.text }) });
      defined.add(h.text);
    } else ({ text: h.text, link } = splitLink(h.text));
    if (!h.text) { errors.push({ line: i, message: tr('graph.modelNameMissing') }); continue; }
    // without a link "@Shop" stays an element, as in any other diagram
    if (link && !def && isTeam(h.text)) { if (!teams.has(h.text)) teams.set(h.text, { line: i, link }); continue; }
    const child = ci >= 0 && !desc && !dialect.outline ? nextIndented(i, ind) : -1;
    if (child >= 0) {
      const childLine = lines[child].trim();
      if (dialect.members && !edgeRe.test(childLine)) {
        const n = ensure(h.text, group);
        if (n.declLine === undefined) n.group = group;
        n.declLine = i;
        if (label) n.label = label;
        if (link) n.link = link;
        n.tags = canon(h.tags, n);
        stack.push({ indent: ind, kind: 'class', id: h.text });
      } else {
        groups.set(h.text, { id: h.text, line: i, parent: group, indent: ind, tags: canon(h.tags), desc: '', ...(link ? { link } : {}) });
        stack.push({ indent: ind, kind: 'group', id: h.text });
      }
      continue;
    }
    const arrow = unknownArrow(head, dialect.arrows);
    if (arrow) {
      errors.push({ ...arrow, line: i, span: [col + arrow.span[0], col + arrow.span[1]] });
      continue;
    }
    const n = ensure(h.text, group);
    // The declaration determines the group, even if a connection has named the element before
    if (n.declLine === undefined) n.group = group;
    n.declLine = i;
    if (label) n.label = label;
    if (link) n.link = link;
    n.tags = [...new Set([...n.tags, ...canon(h.tags, n)])];
    n.desc = desc;
    if (dialect.outline) {
      while (outline.length && outline[outline.length - 1].indent >= ind) outline.pop();
      const up = outline[outline.length - 1]?.id;
      if (up) edges.push({ from: up, to: h.text, arrow: dialect.arrows[0], label: '', tags: [], line: i, fromText: up, toText: h.text, implied: true });
      outline.push({ indent: ind, id: h.text });
    }
  }

  // report references without a definition
  const reported = new Set<string>();
  for (const e of edges) for (const id of [e.from, e.to]) {
    if (isRef(id) && !defined.has(id) && !reported.has(id)) {
      const at = lines[e.line].indexOf(id), fix = closest(id, defined);
      errors.push({ line: e.line, ...(at < 0 ? {} : { span: [at, at + id.length] }), ...(fix ? { fix } : {}), message: tr('graph.modelRefUndefined', { ref: id, key: id.slice(1) }) });
      reported.add(id);
    }
  }

  // elements that only exist as a group are not listed again as nodes
  for (const g of groups.keys()) if (nodes.has(g) && nodes.get(g)!.declLine === undefined) nodes.delete(g);

  return { nodes, edges, groups, teams, lines: raw.split('\n'), parts, errors, tagForms };
}

/** What is wrong in the shorthand: errors of the base and of every variant, and kinds with a typo. */
export function graphProblems(raw: string, dialect: Dialect): LineProblem[] {
  // An error in the base would come once per variant
  const texts = [raw, ...variantSections(raw.split('\n')).slice(1).map((v) => variantText(raw, dialect, v.name))];
  const errors = new Map(texts.flatMap((text) => parseGraph(text, dialect).errors).map((e) => [`${e.line} ${e.message}`, e]));
  return [...errors.values(), ...kindTypos(raw, dialect)];
}

/**
 * The same letters in another order, or one letter wrong, missing or too many. Strict, as free tags are words too: a
 * longer form (`[errors]`), another first letter (`[gone]`, a kind is `zone`) and short words (`[code]`) are left alone.
 */
function isTypo(word: string, of: string): boolean {
  if (word.length < 4 || word[0] !== of[0] || word.startsWith(of) || of.startsWith(word)) return false;
  const letters = (w: string) => [...w].sort().join('');
  return letters(word) === letters(of) || (Math.min(word.length, of.length) > 4 && editDistance(word, of) === 1);
}

/**
 * Tags that are almost a kind of the type, `[desicion]`. Any other word is a free tag and fine; a typo would silently
 * turn the kind into one, and the element loses its shape and color.
 */
function kindTypos(raw: string, dialect: Dialect): LineProblem[] {
  const kinds = Object.keys(dialect.tagAliases ?? {});
  const g = parseGraph(raw, dialect);
  const typos = new Map<string, string>();
  for (const tag of new Set([...g.nodes.values(), ...g.groups.values(), ...g.edges].flatMap((x) => x.tags))) {
    const word = tag.toLowerCase();
    const kind = isTeam(tag) || kinds.includes(word) ? undefined : kinds.find((k) => isTypo(word, k));
    if (kind) typos.set(word, kind);
  }
  if (!typos.size) return [];
  return blankParts(raw, g.parts).split('\n').flatMap((text, line) => (/^\s*(#|\/\/)/.test(text) ? [] : [...text.matchAll(/\[([^\]]*)\]/g)].flatMap((m) =>
    [...m[1].matchAll(/[^,]+/g)].flatMap((x): LineProblem[] => {
      const word = x[0].trim(), fix = typos.get(word.toLowerCase());
      if (!fix) return [];
      const from = m.index + 1 + x.index + x[0].indexOf(word);
      return [{ line, severity: 'warning', span: [from, from + word.length], fix, message: tr('graph.modelKindTypo', { tag: word, kind: fix }) }];
    }))));
}

/** Indentation of the least indented line: variant lines and "- " lines stand there (the content of a tag is often indented). */
const outerIndent = (lines: string[]) => Math.min(...lines.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length));

/** Base and variants with their lines [start, end); the base comes first (name '' unless a variant line before any content names it). Empty without variants. */
export function variantSections(lines: string[]): { name: string; start: number; end: number }[] {
  const ind = outerIndent(lines);
  const heads = lines.flatMap((l, i) => {
    const m = /^(\s*)(\p{L}+):\s*(\S.*?)\s*$/u.exec(l);
    return m && m[1].length === ind && canonicalKeyword('graphVariant', m[2]) ? [{ name: m[3], start: i }] : [];
  });
  if (!heads.length) return [];
  const secs = heads.map((h, i) => ({ ...h, end: heads[i + 1]?.start ?? lines.length }));
  const named = lines.slice(0, heads[0].start).every((l) => !l.trim() || /^\s*(#|\/\/)/.test(l));
  return named ? secs : [{ name: '', start: 0, end: heads[0].start }, ...secs];
}

/**
 * Text of variant `name`: the base plus the lines of the variant, without the elements and connections its "- " lines remove.
 * Every other line is blank, so line numbers stay those of `raw` (errors, editor). Unknown name: `raw`, which parseGraph reads as the base.
 */
export function variantText(raw: string, dialect: Dialect, name: string): string {
  const lines = raw.split('\n');
  const secs = variantSections(lines);
  const own = secs.slice(1).find((s) => s.name === name);
  if (!own) return raw;
  const heads = new Set(secs.filter((s) => s.name).map((s) => s.start)), ind = outerIndent(lines);
  const out = lines.map((l, i) => (i < secs[0].end || (i > own.start && i < own.end)) && !heads.has(i) ? l : '');
  const removed: string[] = [];
  for (let i = own.start + 1; i < own.end; i++) {
    const m = /^-\s+(\S.*)$/.exec(lines[i].slice(ind));
    if (m) { removed.push(m[1]); out[i] = ''; }
  }
  if (!removed.length) return out.join('\n');
  const gone = parseGraph(removed.join('\n'), dialect);
  const goneNodes = new Set([...gone.nodes.values()].filter((n) => n.declLine !== undefined).map((n) => n.id));
  const goneEdges = new Set(gone.edges.map((e) => `${e.from}\n${e.to}`));
  const base = parseGraph(raw, dialect);
  for (const e of base.edges) if (goneEdges.has(`${e.from}\n${e.to}`) || goneNodes.has(e.from) || goneNodes.has(e.to)) out[e.line] = '';
  for (const id of goneNodes) {
    const n = base.nodes.get(id);
    for (const i of [n?.declLine, ...n?.memberLines ?? []]) if (i !== undefined) out[i] = '';
  }
  return out.join('\n');
}

/** A table column (members: true), "customer_id: uuid FK": name, type and the keys PK and FK written at the end. */
export function splitColumn(m: string): { name: string; type: string; keys: string[] } {
  const k = /(?:[\s,]+(?:PK|FK))+\s*$/.exec(m);
  const rest = k ? m.slice(0, k.index) : m, ci = rest.indexOf(':');
  return { name: (ci < 0 ? rest : rest.slice(0, ci)).trim(), type: ci < 0 ? '' : rest.slice(ci + 1).trim(), keys: k ? k[0].split(/[\s,]+/).filter(Boolean) : [] };
}

/** Same name apart from case, separators and a plural ending: customer_id → Customers. */
function namedAfter(column: string, table: string): boolean {
  const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const c = flat(column.replace(/_?(id|fk)$/i, '')), t = flat(table);
  return !!c && t.startsWith(c) && t.length - c.length <= 2;
}

/**
 * Column of table `n` at which a relationship to `other` attaches: the foreign key named after `other`
 * (customer_id → Customer), otherwise the primary key if `other` has such a foreign key to `n`.
 */
export function keyRow(n: GNode, other: GNode): number | undefined {
  const refersTo = (m: string, table: GNode) => { const c = splitColumn(m); return c.keys.includes('FK') && namedAfter(c.name, table.label); };
  const fk = n.members.findIndex((m) => refersTo(m, other));
  if (fk >= 0) return fk;
  const pk = n.members.findIndex((m) => splitColumn(m).keys.includes('PK'));
  return pk >= 0 && other.members.some((m) => refersTo(m, n)) ? pk : undefined;
}

export function nodePart(model: GraphModel, id: string): PartMatch | undefined {
  return model.parts.find((p) => p.forName === id);
}
