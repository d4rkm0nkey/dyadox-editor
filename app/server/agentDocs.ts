// `dyadox docs`: concise reference of all components for AI agents, generated from components/ (never
// maintained by hand, so it does not go stale). Lands between markers in AGENTS.md; text outside belongs to the team.
// Written in the document language of the project (dyadox.yaml, otherwise detected from the pages, otherwise English),
// because AGENTS.md lives next to the docs and is read by the team as well.
import fs from 'node:fs';
import path from 'node:path';
import type { TypeInfo, TypeTable } from './checkComponents';
import { COMMON_SYNTAX, commonSyntax } from '../src/plugins/graph/spec';
import { readTemplates, TEMPLATES_DIR, type PageTemplate } from '../src/core/templates';
import { readFrontmatter, asText } from '../src/core/frontmatter';
import { translate, withLocale, type MessageKey, type Params } from '../src/core/i18n/index';
import { DEFAULT_DOC_LANG, PROJECT_CONFIG_FILE, detectLang, docLang, parseProjectConfig, withDocLang } from '../src/core/i18n/docLang';
import { IGNORED } from './storage/fsStorage';
import { pathToRead, pathToWrite } from './storage/inside';

/** Start marker of the generated part, in the document language. Any `<!-- dyadox:begin … -->` is recognized. */
export function beginMarker(lang = docLang()): string {
  return translate(lang, 'cli.agentsBegin');
}
export const END = '<!-- dyadox:end -->';
const BEGIN_RE = /<!-- dyadox:begin[^>]*-->/;

/** Pages read at most to detect the document language. */
const DETECT_PAGES = 200;

/**
 * Document language of a docs folder: `lang` in dyadox.yaml, otherwise detected from the text of the pages,
 * otherwise English.
 */
export function projectDocLang(root: string): string {
  const cfg = path.join(root, PROJECT_CONFIG_FILE);
  if (fs.existsSync(cfg)) {
    const lang = parseProjectConfig(fs.readFileSync(cfg, 'utf8')).lang;
    if (lang) return lang;
  }
  const texts: string[] = [];
  const visit = (dir: string) => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (texts.length >= DETECT_PAGES) return;
      if (IGNORED.has(e.name) || e.name === TEMPLATES_DIR) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) visit(p);
      else if (e.isFile() && e.name.endsWith('.md')) texts.push(fs.readFileSync(p, 'utf8'));
    }
  };
  visit(root);
  return detectLang(texts.join('\n\n')) ?? DEFAULT_DOC_LANG;
}

/** Attribute list of a type: "`direction` (tb | lr), `layout` (…)" */
function attrList(t: TypeInfo): string | null {
  const a = Object.entries(t.attributes ?? {});
  if (!a.length) return null;
  return a.map(([k, s]) => {
    const vals = s.type === 'enum' && s.values?.length ? ` (${s.values.join(' | ')})` : '';
    return `\`${k}\`${vals}`;
  }).join(', ');
}

/** Attributes every graph type has; they are described once in the shared section. */
const GRAPH_ATTRS = '`direction` (tb | lr), `layout` (layered | tree | radial)';

/** One section per type: description, use, attributes, cheat sheet, example. */
function typeSection(t: TypeInfo, tr: (key: MessageKey, params?: Params) => string, lang: string): string {
  const out = [`### ${t.alias}${t.title && t.title !== t.alias ? ` – ${t.title}` : ''}`];
  const text = [t.description, t.useWhen].filter(Boolean).map((x) => x!.trim().replace(/([^.!?:])$/, '$1.')).join(' ');
  if (text) out.push(text);
  const list = attrList(t);
  if (list && list !== GRAPH_ATTRS) out.push(tr('cli.agentsAttributes', { list }));
  // Cheat sheet without what the example shows anyway; multi-line entries on one line with ⏎
  // (the shared entries in the document language and in the UI language the cheat sheets were built in)
  const common = new Set([...commonSyntax(lang), ...COMMON_SYNTAX].map((c) => c.code));
  const syntax = (t.syntax ?? []).filter((s) => !common.has(s.code)).map((s) => `\`${s.code.replace(/\n\s*/g, ' ⏎ ')}\` ${s.text}`);
  if (syntax.length) out.push(syntax.map((s) => `- ${s}`).join('\n'));
  if (t.template) out.push('```html\n' + t.template.trim() + '\n```');
  return out.join('\n\n');
}

/** Section "Templates" (templates/): how to create pages from them, for decisions also the rules for them. */
export function templateSection(templates: PageTemplate[], lang = docLang()): string {
  if (!templates.length) return '';
  const tr = (key: MessageKey, params?: Params) => translate(lang, key, params);
  const out = [tr('cli.agentsTemplatesHeading'), '',
    tr('cli.agentsTemplatesIntro'), '',
    ...templates.map((t) => `- \`${t.name}\` – ${t.title}${t.description ? `: ${t.description.replace(/\.$/, '')}` : ''}${t.folder ? ` → \`${t.folder}/\`` : ''}`)];
  // Templates with a status: decisions (ADRs) or similar with a life cycle
  const withStatus = templates.filter((t) => readFrontmatter(t.body).data.status !== undefined);
  if (withStatus.length) {
    const where = withStatus.map((t) => (t.folder ? `\`${t.folder}/\`` : tr('cli.agentsPagesFrom', { name: t.name }))).join(', ');
    const first = asText(readFrontmatter(withStatus[0].body).data.status) || tr('cli.agentsDefaultStatus');
    out.push('', tr('cli.agentsStatusHeading'), '',
      tr('cli.agentsStatusRead', { where }),
      tr('cli.agentsStatusSupersede'),
      tr('cli.agentsStatusNew', { status: first }),
      tr('cli.agentsStatusCovers'));
  }
  return out.join('\n');
}

/** Templates from templates/ in the docs folder. */
export function readTemplatesIn(root: string): PageTemplate[] {
  const dir = path.join(root, TEMPLATES_DIR);
  if (!fs.existsSync(dir)) return [];
  const texts: [string, string][] = [];
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.md')) continue;
    const rel = `${TEMPLATES_DIR}/${f}`;
    try { texts.push([rel, fs.readFileSync(pathToRead(root, rel), 'utf8')]); } catch { /* a link that leads out or nowhere is no template */ }
  }
  return readTemplates(texts);
}

/** The generated part between the markers, in document language `lang`. */
export function generateSection(table: TypeTable, templates: PageTemplate[] = [], lang = docLang()): string {
  // Texts of built-in types (syntax, descriptions) normally follow the UI; here everything follows the docs
  return withLocale(lang, () => withDocLang(lang, () => {
    const tr = (key: MessageKey, params?: Params) => translate(lang, key, params);
    const types = [...table.types.values()].sort((a, b) => a.alias.localeCompare(b.alias));
    const shared = tr('cli.agentsSharedHeading') + '\n\n' + commonSyntax(lang).map((s) => `- \`${s.code.replace(/\n\s*/g, ' ⏎ ')}\` ${s.text}`).join('\n')
      + '\n' + tr('cli.agentsSharedExtra');
    const tpl = templateSection(templates, lang);
    return [beginMarker(lang), '', tr('cli.agentsRules'), '', ...(tpl ? [tpl, ''] : []), tr('cli.agentsComponentsHeading'), '', shared, '', types.map((t) => typeSection(t, tr, lang)).join('\n\n'), '', END].join('\n');
  }));
}

/**
 * Reads the types with UI and document language set to `lang`: descriptions and syntax of the types are
 * resolved while reading, and AGENTS.md must not depend on the language of the person running the command.
 */
export function typesInLang(root: string, read: (root: string) => TypeTable, lang: string): TypeTable {
  return withLocale(lang, () => withDocLang(lang, () => read(root)));
}

/** Existing AGENTS.md: replace the generated part, keep the rest. Without markers it is appended. */
export function mergeAgents(existing: string | null, section: string, lang = docLang()): string {
  if (existing === null) return `${translate(lang, 'cli.agentsHeader')}\n${section}\n${translate(lang, 'cli.agentsTeam')}`;
  const b = existing.search(BEGIN_RE);
  const e = existing.indexOf(END);
  if (b >= 0 && e > b) return existing.slice(0, b) + section + existing.slice(e + END.length);
  return existing.replace(/\s*$/, '\n\n') + section + '\n';
}

export interface DocsResult { file: string; changed: boolean; created: boolean; claude?: 'created' | 'missing-reference' }

/**
 * Writes or checks `AGENTS.md` in the docs folder. Also creates a CLAUDE.md with `@AGENTS.md` if there is
 * none, so that Claude Code loads the instructions. With `check` nothing is written.
 * `lang`: document language; without it the language of the project (see projectDocLang).
 */
export function writeAgents(root: string, types: TypeTable | ((root: string) => TypeTable), opts: { check?: boolean; lang?: string } = {}): DocsResult {
  const lang = opts.lang ?? projectDocLang(root);
  const table = typeof types === 'function' ? typesInLang(root, types, lang) : types;
  const file = path.join(root, 'AGENTS.md');
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const next = mergeAgents(existing, generateSection(table, readTemplatesIn(root), lang), lang);
  const result: DocsResult = { file, changed: next !== existing, created: existing === null };
  if (opts.check) return result;
  if (result.changed) fs.writeFileSync(pathToWrite(root, 'AGENTS.md'), next);
  const claude = path.join(root, 'CLAUDE.md');
  if (!fs.existsSync(claude)) {
    fs.writeFileSync(pathToWrite(root, 'CLAUDE.md'), '@AGENTS.md\n');
    result.claude = 'created';
  } else if (!/@AGENTS\.md|AGENTS\.md/.test(fs.readFileSync(claude, 'utf8'))) {
    result.claude = 'missing-reference';
  }
  return result;
}
