// `dyadox check`, components part: read spec files in components/ and check every component tag in
// .md and .viz (known type, attributes, values, shorthand). Uses the same parsers as the app:
// spec.ts / block.ts for the specs, the plugins' `validate` for the shorthand.
import '../src/plugins/behaviors';
import { allPlugins, type PluginDef } from '../src/core/registry';
import { parseSpec, graphDialect, graphAttributes, graphSyntax, graphTemplate, SpecError, type GraphSpec } from '../src/plugins/graph/spec';
import { parseGraph, graphProblems, isRef, isTeam, teamsOf, type Dialect, type GraphModel } from '../src/plugins/graph/model';
import { parseBlockSpec, parseExtendSpec, buildBlockPlugin, extendPlugin, specKind } from '../src/plugins/block/block';
import { findElements } from '../src/core/scan';
import { webPanelProblems } from '../src/core/frameSources';
import { lineCol } from '../src/core/linkCheck';
import { maskCode, tagProblems, type TagTable } from '../src/core/problems';
import type { CheckIssue } from './check';
import { t, translate } from '../src/core/i18n/index';
import { requiresNewer, specName, type Catalog } from '../src/core/catalog';
import catalogJson from '../src/plugins/catalog/catalog.json';

const CATALOG = catalogJson as Catalog;
import { APP_VERSION } from '../src/core/version';
import { docLang } from '../src/core/i18n/docLang';

/** What the check needs to know about a type. */
export type TypeInfo = Pick<PluginDef, 'alias' | 'attributes' | 'validate' | 'htmlContent'>
  & Partial<Pick<PluginDef, 'title' | 'description' | 'useWhen' | 'syntax' | 'template'>>
  & {
    file?: string;
    /** Graph types only: shorthand → elements and connections (for dyadox diff), how each arrow looks and how kinds are written (for dyadox convert) */
    graph?: (raw: string) => GraphModel; arrows?: GraphSpec['arrows']; dialect?: Dialect;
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
          validate: (raw) => graphProblems(raw, dialect),
          graph: (raw) => parseGraph(raw, dialect), arrows: spec.arrows, dialect,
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

/** Colors only via --doc-* variables, so the theme applies. */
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

/** The types of the docs as the shared rules need them (src/core/problems.ts). */
function tagTable({ types, broken }: TypeTable): TagTable {
  return {
    type: (name) => { const n = name.toLowerCase(); return types.get(n) ?? types.get(n.replace(/^sd-/, '')); },
    names: () => [...types.keys()],
    list: types.size > CORE_COUNT ? [...types.keys()] : [],
    missing: (name) => {
      const file = broken?.get(name);
      if (file) return { code: 'component-broken', message: t('content.componentBroken', { tag: name, file }) };
      // A type of the catalog that the docs deleted (or never added): say how to get it back
      const entry = CATALOG.types[name];
      return entry && !entry.removed ? { code: 'type-missing', message: t('content.typeMissing', { tag: name, command: `dyadox types add ${name}` }) } : undefined;
    },
  };
}

/** Checks all component tags of a .md or .viz file. */
export function checkComponents(file: string, text: string, table: TypeTable): CheckIssue[] {
  return tagProblems(text, tagTable(table)).map((p) => ({
    file, ...lineCol(text, p.from), severity: p.severity, code: p.code, message: p.tag ? `<${p.tag}>: ${p.message}` : p.message, suggestion: p.suggestion,
  }));
}

// ---------------------------------------------------------------------------------------------
// Diagrams of a file (also for dyadox diff) and elements shared by several diagrams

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
