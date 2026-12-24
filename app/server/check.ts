// `dyadox check`: checks docs without a browser. Links and anchors – with the same checker as the app
// (src/core/linkCheck.ts) –, hard line breaks in the middle of a sentence (src/core/hardWraps.ts, warning only),
// collapsible sections (src/core/detailsCheck.ts), front matter, templates and <page-list> (checkPages.ts) as well as
// components, attributes, shorthand, spec files and elements shared by several diagrams (checkComponents.ts).
// Concept: docs/17-ki-werkzeuge.md.
import { isPage } from '../src/core/paths';
import fs from 'node:fs';
import path from 'node:path';
import { checkLinks, isLinkSource } from '../src/core/linkCheck';
import { hardWraps } from '../src/core/hardWraps';
import { detailsIssues } from '../src/core/detailsCheck';
import { IGNORED } from './storage/fsStorage';
import { isSpecFile } from '../src/core/typePaths';
import { loadTypes, checkComponents, checkSharedElements, type TypeTable } from './checkComponents';
import { writeAgents } from './agentDocs';
import { declaredFormat, FORMAT_VERSION } from '../src/core/format';
import { checkPages } from './checkPages';
import { checkCovers } from './coversHint';
import { findMermaidBlocks, convertMermaid } from '../src/core/mermaid';
import { isTemplateFile } from '../src/core/templates';
import { t } from '../src/core/i18n/index';
import { docLang } from '../src/core/i18n/docLang';
import { classify, type Catalog } from '../src/core/catalog';
import catalogJson from '../src/plugins/catalog/catalog.json';

const CATALOG = catalogJson as Catalog;

/** `info`: nothing is wrong, but there is something to do (e.g. an update of a type). Not counted as a warning. */
export type Severity = 'error' | 'warning' | 'info';
export interface CheckIssue {
  file: string; line: number; column: number; severity: Severity;
  code: string; message: string; suggestion?: string;
}
export interface CheckResult { root: string; files: number; issues: CheckIssue[] }

const LABEL = { error: 'cli.checkError', warning: 'cli.checkWarning', info: 'cli.checkInfo' } as const satisfies Record<Severity, string>;
export const errorCount = (r: CheckResult) => r.issues.filter((i) => i.severity === 'error').length;

/** All paths in the folder (files and folders, relative, with "/"). */
export function walk(root: string, rel = '', out: string[] = []): string[] {
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    if (IGNORED.has(e.name)) continue;
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) { out.push(p); walk(root, p, out); }
    else if (e.isFile()) out.push(p);
  }
  return out;
}

export function specFiles(root: string, paths: string[]): Map<string, string> {
  return new Map(paths.filter(isSpecFile).map((p) => [p, fs.readFileSync(path.join(root, p), 'utf8')]));
}

/** All diagram types of the docs (for `dyadox docs`). */
export function readTypes(root: string): TypeTable {
  return loadTypes(specFiles(root, walk(root)));
}

/**
 * Checks `root`; with `select` (paths relative to root) only these files. `select` may also be a function
 * that selects based on the pages read (`--changed`); if it returns undefined, everything is checked.
 */
export function runCheck(root: string, select?: string[] | ((texts: Map<string, string>) => string[] | undefined)): CheckResult {
  const paths = walk(root);
  const texts = new Map<string, string>();
  for (const p of paths) if (isLinkSource(p)) texts.set(p, fs.readFileSync(path.join(root, p), 'utf8'));
  const only = typeof select === 'function' ? select(texts) : select;
  // Embedded code may lie outside the space (<code-file src="../src/X.cs">)
  const codeLines = (p: string) => {
    try {
      const t = fs.readFileSync(path.resolve(root, p), 'utf8');
      return t === '' ? 0 : t.split('\n').length - (t.endsWith('\n') ? 1 : 0);
    } catch { return null; }
  };
  const issues: CheckIssue[] = checkLinks(paths, texts, { only, codeLines }).map((i) => ({
    file: i.file, line: i.line, column: i.column, severity: 'error', code: i.code, message: i.message, suggestion: i.suggestion,
  }));
  for (const file of (only ?? [...texts.keys()]).filter((p) => isPage(p))) {
    const text = texts.get(file);
    if (text === undefined) continue;
    for (const w of hardWraps(text)) {
      issues.push({ file, line: w.line, column: w.column, severity: 'warning', code: 'hard-wrap', message: t('content.hardWrap') });
    }
    for (const d of detailsIssues(text)) issues.push({ file, ...d });
  }
  // Components: load types from components/, then check every tag in .md and .viz
  const specs = specFiles(root, paths);
  const table = loadTypes(specs);
  issues.push(...table.issues.filter((i) => !only || only.includes(i.file)));
  for (const file of only ?? [...texts.keys()]) {
    const text = texts.get(file);
    if (text !== undefined) issues.push(...checkComponents(file, text, table));
  }
  // The same element in several diagrams: spelling, kind and description must match (docs/32-gemeinsame-elemente.md)
  issues.push(...checkSharedElements(texts, table, only));
  // Types from the catalog: updates and types Dyadox no longer maintains (docs/28-diagrammtypen-aktualisieren.md)
  for (const st of classify(CATALOG, [...specs].map(([file, text]) => ({ file, text })), { lang: docLang() })) {
    if (!st.file || (only && !only.includes(st.file))) continue;
    const command = `dyadox types update ${st.name}`;
    if (st.state === 'outdated') {
      issues.push({ file: st.file, line: 1, column: 1, severity: 'info', code: 'type-update', message: t('cli.checkTypeUpdate', { name: st.name, from: st.base ?? 1, to: st.latest, command }) });
    } else if (st.state === 'diverged') {
      issues.push({ file: st.file, line: 1, column: 1, severity: 'info', code: 'type-update', message: t('cli.checkTypeUpdateChanged', { name: st.name, to: st.latest, command: `${command} --merge`, keep: `dyadox types keep ${st.name}` }) });
    } else if (st.state === 'retired') {
      issues.push({ file: st.file, line: 1, column: 1, severity: 'warning', code: 'type-deprecated',
        message: st.replacedBy ? t('cli.checkTypeRetiredBy', { name: st.name, successor: st.replacedBy }) : t('cli.checkTypeRetired', { name: st.name }) });
    }
  }
  // Mermaid blocks: Dyadox has its own type for them (docs/27-mermaid.md). Agents write Mermaid out of habit;
  // the warning in the hook or MCP result makes them switch. Mermaid types without a counterpart (gitGraph,
  // journey …) are named as info: they stay code blocks, and the reader should know why.
  for (const file of (only ?? [...texts.keys()]).filter((p) => /\.(md|viz)$/.test(p))) {
    const text = texts.get(file);
    if (text === undefined) continue;
    for (const b of findMermaidBlocks(text)) {
      const r = convertMermaid(b.code);
      if (!r.ok && r.reason === 'unknown') {
        issues.push({ file, line: b.line, column: 1, severity: 'info', code: 'mermaid-unsupported', message: t('cli.checkMermaidNoType', { type: r.type }) });
        continue;
      }
      const target = r.ok ? r.tag : r.target;
      if (!target || !table.types.has(target)) continue;
      const message = r.ok
        ? t('cli.checkMermaidConvertible', { tag: target, command: `dyadox convert ${file} --write` })
        : t('cli.checkMermaidUseType', { type: r.type, tag: target });
      issues.push({ file, line: b.line, column: 1, severity: 'warning', code: 'mermaid', message });
    }
  }
  // Front matter, page templates and <page-list> (docs/23-entscheidungen.md)
  issues.push(...checkPages(paths, texts, only));
  // Pages that name code files only as text: `dyadox drift` cannot compare them
  issues.push(...checkCovers(root, texts, only));
  // Format version: do not silently misread files from a newer Dyadox version
  for (const [file, text] of [...texts].filter(([p]) => isPage(p)).concat([...specs])) {
    if (only && !only.includes(file)) continue;
    const f = declaredFormat(text, isPage(file) ? 'md' : 'yaml');
    if (!f || f.version === FORMAT_VERSION) continue;
    issues.push(f.version === null
      ? { file, line: f.line, column: 1, severity: 'error', code: 'format-invalid', message: t('cli.checkFormatInvalid', { value: String(f.value), version: FORMAT_VERSION }) }
      : { file, line: f.line, column: 1, severity: 'error', code: 'format-newer', message: t('cli.checkFormatNewer', { required: f.version, version: FORMAT_VERSION }) });
  }
  // Generated AGENTS.md no longer matches components/ (only if there is one; check when everything or a type is checked)
  const agents = path.join(root, 'AGENTS.md');
  if ((!only || only.some((p) => isSpecFile(p) || isTemplateFile(p))) && fs.existsSync(agents) && fs.readFileSync(agents, 'utf8').includes('<!-- dyadox:begin')
    && writeAgents(root, readTypes, { check: true }).changed) {
    issues.push({ file: 'AGENTS.md', line: 1, column: 1, severity: 'warning', code: 'agents-stale', message: t('cli.checkAgentsStale') });
  }
  issues.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
  return { root, files: only?.length ?? texts.size + specs.size, issues };
}

/** Message with the suggestion, if any: "… – did you mean x?" */
export const withSuggestion = (i: CheckIssue) => `${i.message}${i.suggestion ? t('cli.checkSuggestion', { suggestion: i.suggestion }) : ''}`;

/** Output for humans: "file:line:column  Error  message – did you mean …?" */
export function formatText(r: CheckResult): string {
  const rows = r.issues.map((i) => [`${i.file}:${i.line}:${i.column}`, t(LABEL[i.severity]), withSuggestion(i)]);
  const w = Math.max(0, ...rows.map((x) => x[0].length));
  const lw = Math.max(0, ...rows.map((x) => x[1].length));
  const lines = rows.map(([loc, label, msg]) => `${loc.padEnd(w)}  ${label.padEnd(lw)}  ${msg}`);
  const errors = errorCount(r), infos = r.issues.filter((i) => i.severity === 'info').length, warnings = r.issues.length - errors - infos;
  const files = t('cli.checkFiles', { n: r.files });
  const parts = [errors ? t('cli.checkErrors', { n: errors }) : '', warnings ? t('cli.checkWarnings', { n: warnings }) : '', infos ? t('cli.checkInfos', { n: infos }) : ''].filter(Boolean);
  lines.push('', parts.length ? t('cli.checkSummary', { counts: parts.join(', '), files }) : t('cli.checkNoErrors', { files }));
  return lines.join('\n') + '\n';
}

/** Output for agents and CI (fields as in the concept). */
export function formatJson(r: CheckResult): string {
  return JSON.stringify(r.issues.map((i) => ({
    file: i.file, line: i.line, column: i.column, severity: i.severity, code: i.code, message: i.message, suggestion: i.suggestion ?? null,
  })), null, 2) + '\n';
}
