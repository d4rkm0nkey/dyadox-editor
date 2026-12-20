// `dyadox check`, components part: read spec files in components/ and check every component tag in
// .md and .viz (known type, attributes, values, shorthand). Uses the same parsers as the app:
// spec.ts / block.ts for the specs, the plugins' `validate` for the shorthand.
// Concept: docs/17-ki-werkzeuge.md, section 1.
import '../src/plugins/behaviors';
import { allPlugins, type PluginDef } from '../src/core/registry';
import { parseSpec, graphDialect, graphAttributes, graphSyntax, graphTemplate, SpecError, type GraphSpec } from '../src/plugins/graph/spec';
import { parseGraph, isRef, isTeam, teamsOf, type GraphModel } from '../src/plugins/graph/model';
import { parseBlockSpec, parseExtendSpec, buildBlockPlugin, extendPlugin, specKind } from '../src/plugins/block/block';
import { findElements, findClose } from '../src/core/scan';
import { webPanelProblems } from '../src/core/frameSources';
import { findFences } from '../src/core/codeInfo';
import { lineCol, closest } from '../src/core/linkCheck';
import type { CheckIssue } from './check';
import { t, translate } from '../src/core/i18n/index';
import { requiresNewer, specName, type Catalog } from '../src/core/catalog';
import catalogJson from '../src/plugins/catalog/catalog.json';

const CATALOG = catalogJson as Catalog;
import { APP_VERSION } from '../src/core/version';
import { docLang } from '../src/core/i18n/docLang';
import { KEYWORDS, canonicalKeyword, type KeywordGroupName } from '../src/core/i18n/keywords';

/** What the check needs to know about a type. */
export type TypeInfo = Pick<PluginDef, 'alias' | 'attributes' | 'validate' | 'htmlContent'>
  & Partial<Pick<PluginDef, 'title' | 'description' | 'useWhen' | 'syntax' | 'template'>>
  & {
    file?: string;
    /** Graph types only: shorthand → elements and connections (for dyadox diff), and how each arrow looks (for the export) */
    graph?: (raw: string) => GraphModel; arrows?: GraphSpec['arrows'];
  };

export interface TypeTable {
  types: Map<string, TypeInfo>; issues: CheckIssue[];
  /** Types whose description does not load: name → file (their usages point there instead of "unknown") */
  broken?: Map<string, string>;
}

/**
 * Fixed part of the format, always available (attributes as in src/plugins/codeFile.ts and webPanel.ts).
 * Texts in the document language: they end up in AGENTS.md (dyadox docs).
 */
function coreTypes(): TypeInfo[] {
  const lang = docLang();
  const tr = (key: Parameters<typeof translate>[1]) => translate(lang, key);
  // Texts shared with the codeFile plugin come from its catalog (graph.codeFile*); the description here adds the path rule
  return [
    { alias: 'web-panel', title: tr('graph.webPanelTitle'), description: tr('graph.webPanelDescription'), useWhen: tr('graph.webPanelUseWhen'), template: tr('graph.webPanelTemplate'), attributes: { src: { label: 'URL', type: 'text' }, title: { label: tr('graph.codeFileTitleAttr'), type: 'text' }, height: { label: tr('graph.webPanelHeight'), type: 'text' } }, validate: (_raw, attrs) => webPanelProblems(attrs) },
    { alias: 'code-file', title: tr('graph.codeFileTitle'), description: tr('cli.codeFileDescription'), template: tr('graph.codeFileTemplate'), attributes: { src: { label: tr('common.file'), type: 'text' }, lines: { label: tr('graph.codeFileLines'), type: 'text' }, title: { label: tr('graph.codeFileTitleAttr'), type: 'text' } } },
  ];
}
/** Number of fixed types (see coreTypes). */
const CORE_COUNT = 2;

/** Loads all types from the spec files (path → text). Faulty files are reported. */
export function loadTypes(specFiles: Map<string, string>): TypeTable {
  // Texts of the spec files (title, description, example) in the document language: they end up in AGENTS.md
  const lang = docLang();
  const behaviors = new Map(allPlugins().filter((d) => !d.core).map((d) => [d.alias, d]));
  const types = new Map<string, TypeInfo>(coreTypes().map((x) => [x.alias, x]));
  const broken = new Map<string, string>();
  const issues: CheckIssue[] = [];
  const fail = (file: string, message: string, line = 1, code = 'component-spec') =>
    issues.push({ file, line, column: 1, severity: 'error', code, message });

  for (const [file, text] of [...specFiles].sort(([a], [b]) => a.localeCompare(b))) {
    let info: TypeInfo;
    try {
      // Needs a newer Dyadox: say so instead of failing on a field this version does not know
      const newer = requiresNewer(text, APP_VERSION);
      if (newer) throw new SpecError(t('core.typeRequiresNewer', { version: newer.required, current: APP_VERSION }), newer.line);
      const kind = specKind(text);
      if (kind === 'extends') {
        const s = parseExtendSpec(text, (n) => behaviors.has(n), lang);
        info = extendPlugin(behaviors.get(s.extends)!, s);
        fixedColors(file, text, s.css, issues);
      } else if (kind === 'block') {
        const s = parseBlockSpec(text, lang);
        info = buildBlockPlugin(s);
        fixedColors(file, text, s.css, issues);
      } else {
        const spec: GraphSpec = parseSpec(text, lang);
        const dialect = graphDialect(spec);
        info = {
          alias: spec.name, title: spec.title, description: spec.description, useWhen: spec.useWhen,
          attributes: graphAttributes(spec), syntax: graphSyntax(spec), template: graphTemplate(spec, lang),
          validate: (raw) => parseGraph(raw, dialect).errors,
          graph: (raw) => parseGraph(raw, dialect), arrows: spec.arrows,
        };
        fixedColors(file, text, spec.css, issues);
      }
    } catch (e) {
      fail(file, e instanceof SpecError || e instanceof Error ? e.message : String(e), e instanceof SpecError ? e.line ?? 1 : 1);
      const name = specName(text);
      if (name) broken.set(name, file);
      continue;
    }
    const clash = types.get(info.alias);
    if (clash) {
      fail(file, clash.file
        ? t('cli.componentNameTaken', { name: info.alias, file: clash.file })
        : t('cli.componentNameFixed', { name: info.alias }), 1, 'component-name');
      continue;
    }
    types.set(info.alias, { ...info, file });
  }
  return { types, issues, broken };
}

/** Rule 4 (docs/03-komponenten.md): colors only via --doc-* variables, so the theme applies. */
function fixedColors(file: string, text: string, css: string | undefined, issues: CheckIssue[]) {
  if (!css) return;
  const lines = text.split('\n');
  const seen = new Set<string>();
  // Allowed: shadows (semi-transparent black works in both modes) and black/white in color-mix(),
  // to darken or lighten a theme or type color
  const plain = css
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))   // do not check comments (often examples)
    .replace(/(?:box|text)-shadow\s*:[^;}]*|drop-shadow\([^)]*\)\)?/g, '')
    .replace(/color-mix\((?:[^()]|\([^()]*\))*\)/g, (m) => m.replace(/#(?:000|fff)(?:000|fff)?\b|\b(?:black|white)\b/gi, ''));
  for (const m of plain.matchAll(/#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)/g)) {
    if (seen.has(m[0])) continue;
    seen.add(m[0]);
    const idx = lines.findIndex((l) => l.includes(m[0]));
    issues.push({
      file, line: idx + 1 || 1, column: idx >= 0 ? lines[idx].indexOf(m[0]) + 1 : 1, severity: 'warning', code: 'fixed-color',
      message: t('cli.fixedColor', { color: m[0] }),
    });
  }
}

// ---------------------------------------------------------------------------------------------
// Tags in the document

/** HTML and SVG elements: everything else is either a component or a typo. */
const HTML_TAGS = new Set((
  'a abbr address area article aside audio b base bdi bdo blockquote body br button canvas caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd label legend li link main map mark menu meta meter nav noscript object ol optgroup option output p param picture pre progress q rp rt ruby s samp script search section select slot small source span strong style sub summary sup table tbody td template textarea tfoot th thead time title tr track u ul var video wbr center font big tt strike nobr marquee '
  + 'svg g path rect circle ellipse line polyline polygon text tspan textpath defs use symbol marker lineargradient radialgradient stop clippath mask pattern filter foreignobject image desc animate animatemotion animatetransform set fegaussianblur feoffset feblend fecolormatrix femerge femergenode feflood fecomposite '
  + 'math mi mn mo ms mrow msup msub mfrac msqrt '
  + 'part '   // <part> in diagrams, part of the format
  + 'column'  // <column> in <columns>, part of the format
).split(/\s+/).filter(Boolean));

const GLOBAL_ATTRS = new Set(['id', 'class', 'style', 'title', 'hidden', 'lang', 'dir', 'slot', 'tabindex', 'role']);
const isGlobalAttr = (a: string) => GLOBAL_ATTRS.has(a) || a.startsWith('data-') || a.startsWith('aria-');
/** Components without content whose closing tag may be missing (as in core/scan.ts). */
const OPTIONAL_CLOSE = new Set(['code-file']);

/** Replace code, inline code and front matter with spaces (lines and positions stay the same). */
export function maskCode(text: string): string {
  const chars = text.split('');
  const blank = (from: number, to: number) => { for (let i = from; i < to; i++) if (chars[i] !== '\n') chars[i] = ' '; };
  // Front matter (YAML): description: "… <name> …" is text, not a tag
  const fm = /^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/.exec(text);
  if (fm) blank(0, fm[0].length);
  for (const f of findFences(text)) blank(f.from, f.to);
  // `inline code` within a line, backtick runs of equal length open and close
  for (const m of chars.join('').matchAll(/(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/g)) blank(m.index!, m.index! + m[0].length);
  return chars.join('');
}

/** Is `value` another spelling of an allowed value (format keyword alias, e.g. `ja` for `yes`)? */
function sameKeyword(value: string, allowed: string[]): boolean {
  return (Object.keys(KEYWORDS) as KeywordGroupName[]).some((g) => {
    const c = canonicalKeyword(g, value);
    return c !== undefined && allowed.some((v) => canonicalKeyword(g, v) === c);
  });
}

/** Checks all component tags of a .md or .viz file. */
export function checkComponents(file: string, text: string, table: TypeTable): CheckIssue[] {
  const issues: CheckIssue[] = [];
  const { types } = table;
  const masked = maskCode(text);
  const typeOf = (name: string) => { const n = name.toLowerCase(); return types.get(n) ?? types.get(n.replace(/^sd-/, '')); };
  const isCandidate = (name: string) => !!typeOf(name) || !HTML_TAGS.has(name.toLowerCase());
  const at = (pos: number) => lineCol(text, pos);
  const push = (pos: number, severity: CheckIssue['severity'], code: string, message: string, suggestion?: string) =>
    issues.push({ file, ...at(pos), severity, code, message, suggestion });

  const visit = (from: number, to: number) => {
    for (const el of findElements(masked, isCandidate, from, to)) {
      const tag = el.name.toLowerCase();
      const def = typeOf(tag);
      if (!def) {
        // A type of the catalog that the docs deleted (or never added): say how to get it back
        const catalogName = tag.replace(/^sd-/, '');
        const brokenIn = table.broken?.get(catalogName);
        if (brokenIn) {
          push(el.outerStart, 'error', 'component-broken', t('cli.componentBroken', { tag: el.name, file: brokenIn }));
          continue;
        }
        const entry = CATALOG.types[catalogName];
        if (entry && !entry.removed) {
          push(el.outerStart, 'error', 'type-missing', t('cli.typeMissing', { tag: el.name, command: `dyadox types add ${catalogName}` }));
          continue;
        }
        const hint = closest(tag, types.keys());
        push(el.outerStart, 'error', 'unknown-component',
          t('cli.unknownComponent', { tag: el.name, known: types.size > CORE_COUNT ? t('cli.unknownComponentKnown', { names: [...types.keys()].sort().join(', ') }) : t('cli.unknownComponentNone') }),
          hint && `<${hint}>`);
        continue;
      }
      // Closing tag missing: the scanner then takes the rest of the file as content
      if (!el.selfClosing && !OPTIONAL_CLOSE.has(def.alias) && !findClose(masked, el.name, el.innerStart)) {
        push(el.outerStart, 'error', 'unclosed-component', t('cli.unclosedComponent', { tag: el.name }));
        continue;
      }
      const attrs: Record<string, string> = {};
      const known = def.attributes ?? {};
      for (const a of el.attrs) {
        attrs[a.name] = a.value;
        const pos = el.outerStart + Math.max(0, text.slice(el.outerStart, el.innerStart).indexOf(a.name));
        const spec = known[a.name];
        if (!spec) {
          if (isGlobalAttr(a.name)) continue;
          const names = Object.keys(known);
          push(pos, 'error', 'unknown-attribute',
            t('cli.unknownAttribute', { tag: def.alias, name: a.name, options: names.length ? t('cli.attributeOptions', { values: names.join(', ') }) : t('cli.noAttributes') }),
            closest(a.name, names));
          continue;
        }
        if (spec.type === 'enum' && spec.values?.length && !spec.values.includes(a.value) && !sameKeyword(a.value, spec.values)) {
          push(pos, 'error', 'attribute-value', t('cli.attributeValue', { name: a.name, tag: def.alias, value: a.value, values: spec.values.join(', ') }), closest(a.value, spec.values));
        } else if (spec.type === 'number' && a.value.trim() !== '' && !Number.isFinite(Number(a.value.replace(',', '.')))) {
          push(pos, 'warning', 'attribute-value', t('cli.attributeNotNumber', { name: a.name, tag: def.alias, value: a.value }));
        }
      }
      if (def.validate && !el.selfClosing) {
        const first = at(el.innerStart).line;
        for (const e of def.validate(text.slice(el.innerStart, el.innerEnd), attrs)) {
          issues.push({ file, line: first + e.line, column: 1, severity: e.severity ?? 'error', code: 'syntax', message: `<${def.alias}>: ${e.message}` });
        }
      }
      if (def.htmlContent && !el.selfClosing) visit(el.innerStart, el.innerEnd);
    }
  };
  visit(0, text.length);
  return issues;
}

// ---------------------------------------------------------------------------------------------
// Diagrams of a file (also for dyadox diff) and elements shared by several diagrams (docs/32-gemeinsame-elemente.md)

/** A diagram in a file: component tag with shorthand. */
export interface Diagram { type: string; key: string; at: number; line: number; raw: string; attrs: Record<string, string> }

/** All diagrams of a .md or .viz file; containers (columns, card …) are searched, not counted themselves. */
export function diagramsIn(text: string, table: TypeTable): Diagram[] {
  text = text.replace(/\r\n/g, '\n');
  const masked = maskCode(text);
  const typeOf = (name: string) => { const n = name.toLowerCase(); return table.types.get(n) ?? table.types.get(n.replace(/^sd-/, '')); };
  const out: Diagram[] = [];
  const count = new Map<string, number>();
  const visit = (from: number, to: number) => {
    for (const el of findElements(masked, (n) => !!typeOf(n), from, to)) {
      const def = typeOf(el.name)!;
      // Order as layoutKeyFor in src/core/render.ts: all occurrences of the tag before
      const n = count.get(def.alias) ?? 0;
      count.set(def.alias, n + 1);
      if (def.htmlContent) { visit(el.innerStart, el.innerEnd); continue; }
      if (def.alias === 'code-file') continue;
      const attrs = Object.fromEntries(el.attrs.map((a) => [a.name, a.value]));
      out.push({
        type: def.alias, key: attrs.id || `${def.alias}#${n}`, at: el.outerStart, line: lineCol(text, el.outerStart).line,
        raw: el.selfClosing ? '' : text.slice(el.innerStart, el.innerEnd), attrs,
      });
    }
  };
  visit(0, masked.length);
  return out;
}

/** Name without case, spaces and punctuation: "Order API" and "order-api" are spellings of one name. */
const spelling = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') || name;

/**
 * Compares the elements of all graph diagrams by name; keyed elements (`key = Name`) stay in their diagram.
 * The first occurrence (path, then line) sets the spelling; per diagram type it sets the kind, and the first
 * one with a description sets the description. Reports what differs, only in `only` if given.
 */
export function checkSharedElements(texts: Map<string, string>, table: TypeTable, only?: string[]): CheckIssue[] {
  interface Seen { file: string; line: number; type: string; name: string; desc: string; kind: string; shown: string; teams: string }
  const all: Seen[] = [];
  for (const [file, text] of texts) {
    if (!/\.(md|viz)$/.test(file)) continue;
    for (const d of diagramsIn(text, table)) {
      const g = table.types.get(d.type)?.graph?.(d.raw);
      for (const n of g?.nodes.values() ?? []) {
        if (isRef(n.id)) continue;
        const at = n.declLine ?? g!.edges.find((e) => e.from === n.id || e.to === n.id)?.line ?? 0;
        const kinds = n.tags.filter((k) => !isTeam(k));
        all.push({
          file, line: d.line + at, type: d.type, name: n.id, desc: n.desc,
          kind: [...kinds].sort().join(), shown: kinds.length ? `[${kinds.map((k) => n.tagForms?.[k] ?? k).join(', ')}]` : t('cli.elementNoKind'),
          teams: teamsOf(g!, n).sort().join(', '),
        });
      }
    }
  }
  all.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const issues: CheckIssue[] = [];
  const report = (s: Seen, code: string, message: string, suggestion?: string) => {
    if (!only || only.includes(s.file)) issues.push({ file: s.file, line: s.line, column: 1, severity: 'warning', code, message, suggestion });
  };
  const where = (s: Seen) => `${s.file}:${s.line}`;
  const names = new Map<string, Seen>(), kinds = new Map<string, Seen>(), descs = new Map<string, Seen>(), teams = new Map<string, Seen>();
  for (const s of all) {
    const named = names.get(spelling(s.name));
    if (!named) names.set(spelling(s.name), s);
    else if (named.name !== s.name) {
      report(s, 'element-name', t('cli.elementName', { name: s.name, other: named.name, at: where(named) }), named.name);
      continue;
    }
    // the team holds for the element in every type of diagram; naming it in one of them is enough
    const team = s.teams ? teams.get(s.name) : undefined;
    if (s.teams && !team) teams.set(s.name, s);
    else if (team && team.teams !== s.teams) report(s, 'element-team', t('cli.elementTeam', { name: s.name, teams: s.teams, other: team.teams, at: where(team) }));
    const key = `${s.type}\n${s.name}`;
    const kind = kinds.get(key);
    if (!kind) kinds.set(key, s);
    else if (kind.kind !== s.kind) report(s, 'element-kind', t('cli.elementKind', { name: s.name, kind: s.shown, other: kind.shown, at: where(kind) }));
    if (!s.desc) continue;
    const desc = descs.get(key);
    if (!desc) descs.set(key, s);
    else if (desc.desc !== s.desc) report(s, 'element-description', t('cli.elementDescription', { name: s.name, other: desc.desc, at: where(desc) }));
  }
  return issues;
}
