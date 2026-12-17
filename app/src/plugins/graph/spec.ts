// Reading and checking description files for graph diagrams (*.plugin.yaml). No DOM and no
// drawing, so that the app and the command line (dyadox check) use the same rules.
//
// Texts per language: the text fields (title, description, useWhen, template, label, kind, badge,
// arrow labels, syntax entries, attribute label and help) are either one text for all languages or an
// object with one text per language:
//
//   description:
//     en: Activities and steps as the backbone
//     de: Aktivitäten und Schritte als Rückgrat     # i18n-ok
//
// parseSpec resolves them to plain strings in the UI language (fallback: English, then the first text
// given), so callers keep seeing plain strings. The example (`template`) is kept per language as well:
// exampleFor(spec, lang) and graphTemplate(spec, lang) pick the one for the document language.
//
// Aliases of kinds: a kind (key under `tags`) may have aliases, so that `[extern]` and `[external]` mean
// the same kind (case-insensitive). Simple form: one list per language; the first alias of a language is
// the form written for that language (kindTag). A plain list is accepted too: those aliases are
// understood, but never written.
//
//   tags:
//     external:
//       aliases: { de: extern }          # or { de: [extern, fremd] }, or [extern]
//       label: { en: External, de: Extern }
import YAML from 'yaml';
import type { AttrSpec } from '../../core/registry';
import type { Dialect } from './model';
import { getLocale, t, translate, type MessageKey } from '../../core/i18n';
import { docLang, parseNumber } from '../../core/i18n/docLang';
import { canonicalKeyword, keywordLang, keywordForms, spellKeyword, type KeywordGroupName } from '../../core/i18n/keywords';

export type GraphLayout = 'layered' | 'tree' | 'radial' | 'list';
export const GRAPH_LAYOUTS: GraphLayout[] = ['layered', 'tree', 'radial', 'list'];
/** Fixed looks of a graph (attribute `look`, keywords in i18n/keywords.ts): no styling per element. */
export type GraphLook = 'clear' | 'mono' | 'sketch';
export const GRAPH_LOOKS: GraphLook[] = ['clear', 'mono', 'sketch'];
export type Marker = 'arrow' | 'triangle-open' | 'diamond' | 'diamond-open' | 'crowfoot' | 'one' | 'none';

// ---------------------------------------------------------------------------------------------
// Description format

/** A text in a description file: one text for all languages, or one per language ({ en: …, de: … }). */
export type LocalText = string | Record<string, string>;

/** Aliases of a kind after parsing: language → aliases. Aliases given as a plain list are stored under ANY_LANG. */
export type KindAliases = Record<string, string[]>;
export const ANY_LANG = '*';

export interface LookSpec {
  label?: string;          // name of the kind in the editor (button)
  kind?: string;           // subtitle in the element, e.g. "Person" → [Person]
  badge?: string;          // line above the name, e.g. «interface»
  color?: string;          // theme color (primary, system, person, external, success, warning, danger, surface, plain) or CSS color
  shape?: 'box' | 'rounded' | 'pill' | 'circle' | 'hexagon' | 'cylinder' | 'queue' | 'person' | 'document';
  style?: string;          // additional CSS for the element
  html?: string;           // custom structure of the element with {{name}}, {{desc}}, {{kind}}, {{badge}}, {{tags}}
  aliases?: KindAliases;   // other spellings of the kind, e.g. { de: ['extern'] } (see top of file)
  rank?: 'first' | 'last' | 'side'; // elements of this kind go into the first or last layer (start and end of a flow), or beside their parent in a tree (staff position)
}

export interface ArrowSpec {
  label?: string;
  dashed?: boolean;
  start?: Marker;
  end?: Marker;
}

export interface GraphSpec {
  name: string;
  title: string;
  icon?: string;
  description?: string;
  useWhen?: string;
  direction?: 'tb' | 'lr';
  layout?: GraphLayout;                  // layered (default), tree, radial, list (indented like a file tree)
  /** Indentation makes the tree: an indented element hangs below the element above it (outline, file tree). */
  outline?: boolean;
  lanes?: boolean;                       // top-level groups as swimlanes (bands)
  /** Steps: a number at the start of a connection label is drawn as a circle (Domain Storytelling).
   *  `continue`: kinds from which a new connection keeps the sentence going instead of getting a new number. */
  numbered?: boolean | { continue?: string[] };
  /** Connection labels are transitions "event [guard] / action": event, guard and action each drawn in their own style. */
  transitions?: boolean;
  members?: boolean | 'uml';
  node?: LookSpec;                       // look without a particular kind
  tags?: Record<string, LookSpec>;
  arrows?: Record<string, ArrowSpec>;
  template?: string;
  syntax?: { code: string; text: string }[];
  css?: string;
}

const MARKERS: Marker[] = ['arrow', 'triangle-open', 'diamond', 'diamond-open', 'crowfoot', 'one', 'none'];
const PLACEHOLDERS = ['name', 'desc', 'kind', 'badge', 'tags'];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * Filters for placeholders: {{value|filter}}. Keys are the canonical (English) filter names; the German
 * aliases (`richtung`, `pfeil`, `klein`, `gross`) are format keywords too (i18n/keywords.ts, group `filter`).
 * `fn` gets the language of the name used, so `|richtung` returns `steigt` and `|direction` returns `up`.
 */
export const FILTERS: Record<string, { help: string; fn: (v: string, lang: string) => string }> = {
  direction: {
    get help() { return t('graph.filterDirectionHelp'); },
    fn: (v, lang) => spellKeyword('trendDirection', /^\s*[-−]/.test(v) ? 'down' : /^\s*[+]|^\s*[1-9]/.test(v) ? 'up' : 'same', lang),
  },
  arrow: { get help() { return t('graph.filterArrowHelp'); }, fn: (v) => (/^\s*[-−]/.test(v) ? '▼' : /^\s*[+]|^\s*[1-9]/.test(v) ? '▲' : '▶') },
  lower: { get help() { return t('graph.filterLowerHelp'); }, fn: (v) => v.toLowerCase() },
  upper: { get help() { return t('graph.filterUpperHelp'); }, fn: (v) => v.toUpperCase() },
  /** `<polyline points="{{history|sparkline}}">` in a viewBox of 0 0 100 24: lowest value at the bottom, highest at the top. */
  sparkline: {
    get help() { return t('graph.filterSparklineHelp'); },
    fn: (v) => {
      const ns = v.split(/[;|]|,\s+/).map(parseNumber).filter((n): n is number => n !== null);
      const min = Math.min(...ns), span = Math.max(...ns) - min || 1;
      return ns.map((n, i) => `${+((i / (ns.length - 1 || 1)) * 100).toFixed(1)},${+(24 - ((n - min) / span) * 24).toFixed(1)}`).join(' ');
    },
  },
};

/** Filter for a written name (any form, case-insensitive) with the language of that form, or undefined. */
function filterFor(name: string): { fn: (v: string, lang: string) => string; lang: string } | undefined {
  const canon = canonicalKeyword('filter', name);
  const f = canon ? FILTERS[canon] : undefined;
  return f ? { fn: f.fn, lang: keywordLang('filter', name) ?? 'en' } : undefined;
}

/** Keyword groups whose values become CSS classes in block HTML: every form is set, so custom CSS for either keeps working. */
const CLASS_GROUPS: KeywordGroupName[] = ['tone', 'trendDirection'];

/** Classes for one word of a class attribute: the word and, for a keyword, all its other forms (`gut` → `gut good`). */
function classForms(word: string): string[] {
  for (const g of CLASS_GROUPS) {
    const canon = canonicalKeyword(g, word);
    if (canon) return [word, ...keywordForms(g, canon).filter((f) => f.toLowerCase() !== word.toLowerCase())];
  }
  return [word];
}

const PH_RE = /\{\{\s*([#^/]?)([\w-]+)(?:\s*\|\s*([\w-]+))?\s*\}\}/g;

/**
 * Fills an html template. {{field}} is inserted (as text, not as HTML), {{field|filter}} with a filter.
 * {{#field}} … {{/field}} only appears if the field is not empty; {{^field}} … {{/field}} only if it is empty.
 * `classAliases`: inside `class="…"`, keyword values get all their forms as classes (`good` → `good gut`).
 */
export function fillHtml(tpl: string, values: Record<string, string>, opts: { classAliases?: boolean } = {}): string {
  // resolve sections from the outside in (also nested)
  let sections = tpl, prev = '';
  while (sections !== prev) {
    prev = sections;
    sections = sections.replace(/\{\{\s*([#^])([\w-]+)\s*\}\}([\s\S]*?)\{\{\s*\/\2\s*\}\}/,
      (_, mode: string, k: string, inner: string) => ((mode === '#') === !!values[k] ? inner : ''));
  }
  const fill = (text: string) => text.replace(PH_RE, (all, mode: string, k: string, f?: string) => {
    if (mode) return '';
    const v = values[k] ?? '';
    const filter = f ? filterFor(f) : undefined;
    return esc(filter ? filter.fn(v, filter.lang) : v);
  });
  if (!opts.classAliases) return fill(sections);
  return sections.split(/(\bclass="[^"]*")/).map((part, i) => {
    if (i % 2 === 0) return fill(part);
    const words = fill(part.slice(7, -1)).split(/\s+/).filter(Boolean);
    return `class="${[...new Set(words.flatMap(classForms))].join(' ')}"`;
  }).join('');
}

/** Checks placeholders and filters of a template; returns an error message or null. */
export function checkTemplate(tpl: string, allowed: string[]): string | null {
  for (const m of tpl.matchAll(PH_RE)) {
    if (m[1] === '/') continue;
    if (!allowed.includes(m[2])) return t('graph.specUnknownPlaceholder', { placeholder: `{{${m[1]}${m[2]}}}`, allowed: allowed.map((x) => `{{${x}}}`).join(', ') });
    if (m[3] && !filterFor(m[3])) return t('graph.specUnknownFilter', { filter: `|${m[3]}`, allowed: Object.keys(FILTERS).map((f) => `|${f}`).join(', ') });
  }
  return null;
}

/** Reads YAML; returns the data and a fail function that knows the line of a path. */
export function readYaml<T>(text: string): { data: T; fail: (msg: string, path: (string | number)[]) => never } {
  const doc = YAML.parseDocument(text, { prettyErrors: true });
  if (doc.errors.length) {
    const e = doc.errors[0];
    throw new SpecError(e.message.split('\n')[0], e.linePos?.[0]?.line);
  }
  const data = doc.toJS() as T;
  if (!data || typeof data !== 'object') throw new SpecError(t('graph.specEmpty'));
  const lineOf = (path: (string | number)[]) => {
    const node = doc.getIn(path, true) as { range?: [number, number] } | undefined;
    if (!node?.range) return undefined;
    return text.slice(0, node.range[0]).split('\n').length;
  };
  return { data, fail: (msg, path) => { throw new SpecError(msg, lineOf(path)); } };
}

const SHAPES = ['box', 'rounded', 'pill', 'circle', 'hexagon', 'cylinder', 'queue', 'person', 'document'];
const RANKS = ['first', 'last', 'side'];

export class SpecError extends Error {
  constructor(message: string, readonly line?: number) { super(message); }
}

// ---------------------------------------------------------------------------------------------
// Texts per language

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Is `v` a text: a string, or an object with one string per language? */
export function isLocalText(v: unknown): v is LocalText {
  if (typeof v === 'string') return true;
  if (!isPlainObject(v)) return false;
  const values = Object.values(v);
  return values.length > 0 && values.every((x) => typeof x === 'string');
}

/** Text for `lang`: that language, then English, then the first text given. Plain strings apply to every language. */
export function pickText(v: LocalText | undefined, lang: string): string | undefined {
  if (v === undefined || typeof v === 'string') return v;
  return v[lang] ?? v.en ?? Object.values(v)[0];
}

/** Original texts per language, kept by localizeFields (key: the object holding the fields). */
const originals = new WeakMap<object, Record<string, LocalText>>();

type Fail = (msg: string, path: (string | number)[]) => never;

/**
 * Resolves the text fields `fields` of `obj` in place to plain strings in `lang`. A value that is neither
 * a text nor an object of texts per language is an error. The texts per language are kept (textIn, exampleFor).
 */
export function localizeFields(obj: object, fields: readonly string[], lang: string, fail: Fail, path: (string | number)[] = []): void {
  const o = obj as Record<string, unknown>;
  for (const f of fields) {
    const v = o[f];
    if (v === undefined || v === null) continue;
    if (typeof v === 'number' || typeof v === 'boolean') { o[f] = String(v); continue; }
    if (!isLocalText(v)) fail(t('graph.specTextOrLanguages', { field: f }), [...path, f]);
    if (!originals.has(obj)) originals.set(obj, {});
    originals.get(obj)![f] = v;
    o[f] = pickText(v, lang);
  }
}

/** Resolves the `syntax` list of a description (code and text may be given per language). */
export function localizeSyntax(obj: { syntax?: unknown }, lang: string, fail: Fail): void {
  if (obj.syntax === undefined) return;
  if (!Array.isArray(obj.syntax)) fail(t('graph.specSyntaxList'), ['syntax']);
  (obj.syntax as unknown[]).forEach((entry, i) => {
    if (!isPlainObject(entry)) fail(t('graph.specSyntaxList'), ['syntax', i]);
    localizeFields(entry, ['code', 'text'], lang, fail, ['syntax', i]);
  });
}

/** Text field of a parsed object in `lang`, e.g. an arrow label in the document language. */
export function textIn(obj: object, field: string, lang: string): string | undefined {
  return pickText(originals.get(obj)?.[field] ?? (obj as Record<string, string | undefined>)[field], lang);
}

/** Example of a parsed description in `lang` (document language), or undefined if it has none. */
export function exampleFor(spec: object, lang: string): string | undefined {
  return textIn(spec, 'template', lang);
}

// ---------------------------------------------------------------------------------------------
// Aliases of kinds

const ALIAS_RE = /^[^\s,[\]]+$/;

/** Checks and normalizes `aliases` of a kind (raw: list or object per language) to KindAliases. */
function parseAliases(raw: unknown, fail: Fail, path: (string | number)[]): KindAliases {
  const out: KindAliases = {};
  const add = (lang: string, v: unknown, p: (string | number)[]) => {
    const list = Array.isArray(v) ? v : [v];
    for (const a of list) {
      if ((typeof a !== 'string' && typeof a !== 'number') || !ALIAS_RE.test(String(a))) fail(t('graph.specAliasInvalid', { alias: String(a) }), p);
      (out[lang] ??= []).push(String(a));
    }
  };
  if (Array.isArray(raw) || typeof raw === 'string') add(ANY_LANG, raw, path);
  else if (isPlainObject(raw)) for (const [lang, v] of Object.entries(raw)) add(lang, v, [...path, lang]);
  else fail(t('graph.specAliasesForm'), path);
  return out;
}

/** Form of `kind` to write in `lang`: the first alias of that language, otherwise the kind key itself. */
export function kindTag(spec: GraphSpec, kind: string, lang: string): string {
  return spec.tags?.[kind]?.aliases?.[lang]?.[0] ?? kind;
}

/** Kind key for a written tag (any form, case-insensitive), or undefined if the tag is no kind of `spec`. */
export function kindOf(spec: GraphSpec, tag: string): string | undefined {
  return graphDialect(spec).tagAliases?.[tag.toLowerCase()];
}

// ---------------------------------------------------------------------------------------------
// Reading

/**
 * Reads and checks a description. Errors carry the line number where possible.
 * Texts are resolved to `lang` (default: the UI language).
 */
export function parseSpec(text: string, lang: string = getLocale()): GraphSpec {
  const doc = YAML.parseDocument(text, { prettyErrors: true });
  if (doc.errors.length) {
    const e = doc.errors[0];
    throw new SpecError(e.message.split('\n')[0], e.linePos?.[0]?.line);
  }
  const s = doc.toJS() as GraphSpec | null;
  const lineOf = (path: (string | number)[]) => {
    const node = doc.getIn(path, true) as { range?: [number, number] } | undefined;
    if (!node?.range) return undefined;
    return text.slice(0, node.range[0]).split('\n').length;
  };
  const fail: Fail = (msg, path) => { throw new SpecError(msg, lineOf(path)); };
  if (!s || typeof s !== 'object') throw new SpecError(t('graph.specEmpty'));
  if (!s.name || !/^[a-z][a-z0-9-]*$/.test(s.name)) fail(t('graph.specNameInvalid'), ['name']);
  localizeFields(s, ['title', 'description', 'useWhen', 'template'], lang, fail);
  if (!s.title) fail(t('graph.specTitleMissing'), ['title']);
  if (s.direction && !['tb', 'lr'].includes(s.direction)) fail(t('graph.specDirectionInvalid'), ['direction']);
  if (s.layout && !GRAPH_LAYOUTS.includes(s.layout)) fail(t('graph.specLayoutInvalid'), ['layout']);
  if (s.lanes !== undefined && typeof s.lanes !== 'boolean') fail(t('graph.specLanesInvalid'), ['lanes']);
  if (s.lanes && s.layout && s.layout !== 'layered') fail(t('graph.specLanesLayout'), ['layout']);
  const checkLook = (l: LookSpec | undefined, path: (string | number)[]) => {
    if (!l) return;
    if (typeof l !== 'object') fail(t('graph.specLookExpected'), path);
    localizeFields(l, ['label', 'kind', 'badge'], lang, fail, path);
    if (l.shape && !SHAPES.includes(l.shape)) fail(t('graph.specShapeInvalid', { shapes: SHAPES.join(', ') }), [...path, 'shape']);
    if (l.html !== undefined && typeof l.html !== 'string') fail(t('graph.specHtmlNotText'), [...path, 'html']);
    if (typeof l.html === 'string') {
      const problem = checkTemplate(l.html, PLACEHOLDERS);
      if (problem) fail(t('graph.specHtmlProblem', { problem }), [...path, 'html']);
    }
  };
  checkLook(s.node, ['node']);
  // every form of every kind, lower case → kind key (aliases must be unique)
  const forms = new Map<string, string>();
  for (const [k, l] of Object.entries(s.tags ?? {})) {
    if (l && typeof l === 'object' && l.aliases !== undefined) l.aliases = parseAliases(l.aliases, fail, ['tags', k, 'aliases']);
    checkLook(l ?? {}, ['tags', k]);
    if (l?.rank !== undefined && !RANKS.includes(l.rank)) fail(t('graph.specRankInvalid'), ['tags', k, 'rank']);
    for (const form of [k, ...Object.values(l?.aliases ?? {}).flat()]) {
      const other = forms.get(form.toLowerCase());
      if (other !== undefined && other !== k) fail(t('graph.specAliasTaken', { alias: form, kind: other }), ['tags', k]);
      forms.set(form.toLowerCase(), k);
    }
  }
  if (s.numbered !== undefined) {
    const n = s.numbered;
    const ok = typeof n === 'boolean' || (n !== null && typeof n === 'object' && !Array.isArray(n)
      && Object.keys(n).every((k) => k === 'continue')
      && (n.continue === undefined || (Array.isArray(n.continue) && n.continue.every((x) => typeof x === 'string'))));
    if (!ok) fail(t('graph.specNumberedInvalid'), ['numbered']);
    if (typeof n === 'object') {
      for (const k of n.continue ?? []) {
        if (!forms.has(k.toLowerCase())) fail(t('graph.specNumberedUnknownKind', { kind: k }), ['numbered', 'continue']);
      }
      // canonical kind keys, so that aliases work too
      n.continue = (n.continue ?? []).map((k) => forms.get(k.toLowerCase())!);
    }
  }
  const arrows = Object.entries(s.arrows ?? {});
  if (!arrows.length) s.arrows = { '->': { label: t('graph.connection') } };
  for (const [a, sp] of arrows) {
    if (!/^[^\s:\[\]]+$/.test(a) || !/[-.]{2}|->|<-|-<|>-/.test(a) || /^\w{2}|\w{2}$/.test(a)) fail(t('graph.specArrowInvalid', { arrow: a }), ['arrows', a]);
    if (sp && typeof sp === 'object') localizeFields(sp, ['label'], lang, fail, ['arrows', a]);
    for (const k of ['start', 'end'] as const) {
      const m = sp?.[k];
      if (m && !MARKERS.includes(m)) fail(t('graph.specMarkerInvalid', { arrow: a, field: k, markers: MARKERS.join(', ') }), ['arrows', a, k]);
    }
  }
  localizeSyntax(s, lang, fail);
  return s;
}

/** Shorthand of a type: which arrows, whether indented members are allowed, which forms each kind has. */
export function graphDialect(spec: GraphSpec): Dialect {
  const tagAliases: Record<string, string> = {};
  for (const [k, l] of Object.entries(spec.tags ?? {})) {
    tagAliases[k.toLowerCase()] = k;
    for (const a of Object.values(l?.aliases ?? {}).flat()) tagAliases[a.toLowerCase()] = k;
  }
  return {
    arrows: Object.keys(spec.arrows ?? { '->': {} }),
    members: !!spec.members,
    outline: !!spec.outline,
    tagAliases,
    spellTag: (kind) => kindTag(spec, kind, docLang()),
  };
}

/** Attributes every graph type understands in the document. */
export function graphAttributes(spec: GraphSpec): Record<string, AttrSpec> {
  const yes = spellKeyword('yesNo', 'yes', docLang());
  return {
    direction: { label: t('graph.attrDirection'), type: 'enum', values: ['tb', 'lr'], default: spec.direction ?? 'tb', help: t('graph.attrDirectionHelp') },
    layout: { label: t('graph.attrLayout'), type: 'enum', values: GRAPH_LAYOUTS, default: spec.layout ?? 'layered', help: t('graph.attrLayoutHelp') },
    look: { label: t('graph.attrLook'), type: 'enum', values: GRAPH_LOOKS.map((l) => spellKeyword('graphLook', l, docLang())), default: spellKeyword('graphLook', 'clear', docLang()), help: t('graph.attrLookHelp') },
    legend: { label: t('graph.attrLegend'), type: 'enum', values: [yes, spellKeyword('yesNo', 'no', docLang())], default: yes, help: t('graph.attrLegendHelp') },
  };
}

/** Applies to all graph types (cheat sheet, AGENTS.md). Texts in the UI language, read when used. */
export const COMMON_SYNTAX: { code: string; text: string }[] = [
  { code: 'A -> B', get text() { return t('graph.connection'); } },
  { code: 'A -> B: Text', get text() { return t('graph.syntaxEdgeLabel'); } },
  { code: 'Name: Text', get text() { return t('graph.syntaxNodeDesc'); } },
  { get code() { return t('graph.syntaxGroupCode'); }, get text() { return t('graph.syntaxGroup'); } },
  { get code() { return t('graph.syntaxLinkCode'); }, get text() { return t('graph.syntaxLink'); } },
  { code: 'Name [@Team]', get text() { return t('graph.syntaxTeam'); } },
  { get code() { return t('graph.syntaxTeamPageCode'); }, get text() { return t('graph.syntaxTeamPage'); } },
  { code: '<part for="Name">…</part>', get text() { return t('graph.syntaxPart'); } },
];

/** COMMON_SYNTAX with the texts in `lang`, e.g. the document language for AGENTS.md. */
export function commonSyntax(lang: string): { code: string; text: string }[] {
  const tr = (key: MessageKey) => translate(lang, key);
  return [
    { code: 'A -> B', text: tr('graph.connection') },
    { code: 'A -> B: Text', text: tr('graph.syntaxEdgeLabel') },
    { code: 'Name: Text', text: tr('graph.syntaxNodeDesc') },
    { code: tr('graph.syntaxGroupCode'), text: tr('graph.syntaxGroup') },
    { code: tr('graph.syntaxLinkCode'), text: tr('graph.syntaxLink') },
    { code: 'Name [@Team]', text: tr('graph.syntaxTeam') },
    { code: tr('graph.syntaxTeamPageCode'), text: tr('graph.syntaxTeamPage') },
    { code: '<part for="Name">…</part>', text: tr('graph.syntaxPart') },
  ];
}

/** Cheat sheet of a type: own entries, kinds, arrows, then what all graph types share. */
export function graphSyntax(spec: GraphSpec): { code: string; text: string }[] {
  const tags = spec.tags ?? {};
  const arrows = spec.arrows ?? { '->': {} };
  return [
    ...(spec.syntax ?? []),
    ...Object.entries(tags).map(([k, l]) => ({ code: `Name [${kindTag(spec, k, getLocale())}]`, text: l?.label ?? l?.kind ?? k })),
    ...Object.keys(arrows).map((a) => ({ code: `A ${a} B`, text: arrows[a]?.label ?? t('graph.connection') })),
    ...(spec.numbered ? [{ code: t('graph.syntaxStepCode'), text: t('graph.syntaxStep') }] : []),
    ...(spec.members ? [{ code: t('graph.syntaxMembersCode'), text: t('graph.syntaxMembers') }] : []),
    ...COMMON_SYNTAX.map((c) => ({ code: c.code, text: c.text })),
  ].filter((x, i, all) => all.findIndex((y) => y.code === x.code) === i);
}

/** Example to insert, always wrapped in the tag. In `lang` (default: the document language). */
export function graphTemplate(spec: GraphSpec, lang: string = docLang()): string {
  const tpl = (exampleFor(spec, lang) ?? 'A -> B').trim();
  return tpl.startsWith('<') ? tpl : `<${spec.name}>\n${tpl.split('\n').map((l) => `  ${l}`).join('\n')}\n</${spec.name}>`;
}
