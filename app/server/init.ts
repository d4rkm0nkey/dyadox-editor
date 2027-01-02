// `dyadox init [folder]`: sets up docs (in Claude Code: /dyadox:init).
// Only creates what is missing and never overwrites anything: start page, diagram types (those of the handbook), page templates
// (default: the decision template), theme.css, .gitignore for generated files, dyadox.yaml with the document language,
// AGENTS.md and CLAUDE.md for AI agents. Generated content is written in the document language (`--lang`, default English).
import fs from 'node:fs';
import path from 'node:path';
import { pathToWrite } from './storage/inside';
import { START_FILE } from '../src/core/start';
import { COMPONENTS_DIR, SPEC_EXT } from '../src/core/typePaths';
import { catalogOrigin, setOrigin, type Catalog } from '../src/core/catalog';
import catalogJson from '../src/plugins/catalog/catalog.json';

const CATALOG = catalogJson as Catalog;
import { TEMPLATES_DIR } from '../src/core/templates';
import { translate, t } from '../src/core/i18n/index';
import { DEFAULT_DOC_LANG, PROJECT_CONFIG_FILE, parseProjectConfig, setDocLang } from '../src/core/i18n/docLang';
import { readTypes } from './check';
import { writeAgents } from './agentDocs';

/**
 * Writes `origin:` into every copied description that is a catalog version, so that later updates know what the
 * team started from.
 */
export function markOrigins(dir: string) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { markOrigins(p); continue; }
    if (!e.name.endsWith(SPEC_EXT)) continue;
    const text = fs.readFileSync(p, 'utf8');
    const o = catalogOrigin(CATALOG, text);
    if (o) fs.writeFileSync(p, setOrigin(text, o));
  }
}

export interface InitResult { root: string; created: string[]; kept: string[]; lang: string }

/** Templates `dyadox init` brings along without `--templates`, per document language (file names in fixtures/handbuch/templates/ or built in). */
const DEFAULT_TEMPLATES: Record<string, string[]> = { en: ['decision'], de: ['entscheidung'] };

export function defaultTemplates(lang: string): string[] {
  return DEFAULT_TEMPLATES[lang] ?? DEFAULT_TEMPLATES[DEFAULT_DOC_LANG];
}

/**
 * Page templates built into Dyadox, per document language. The bundled handbook only has German templates;
 * a built-in template is used when the starter folder has no file of that name.
 * Placeholders use the forms the template parser knows (src/core/templates.ts).
 */
const BUILTIN_TEMPLATES: Record<string, Record<string, string>> = {
  en: {
    decision: `---
template:
  title: Decision (ADR)
  description: Architecture decision following MADR, with a running number
  folder: Decisions
  name: "{{number}}-{{title|slug}}"
  digits: 4
status: proposed
date: "{{date}}"
deciders: ["{{author}}"]
---
# {{number|number}}. {{title}}

## Context and problem

Which problem are we solving, and why now? Two or three sentences that someone who was not there can understand as well.

## Decision drivers

- …

## Options

1. …
2. …

## Decision

Chosen: …, because …

## Consequences

- Good, because …
- Bad, because …

## More information

Links to tickets, measurements, meetings.
`,
  },
};

/** Document language of an existing project (dyadox.yaml), or undefined. */
export function configuredLang(root: string): string | undefined {
  const file = path.join(root, PROJECT_CONFIG_FILE);
  return fs.existsSync(file) ? parseProjectConfig(fs.readFileSync(file, 'utf8')).lang : undefined;
}

/**
 * Sets up the docs in `root`. `opts.lang`: document language of the generated content; without it the language
 * from an existing dyadox.yaml, otherwise English. `starterTemplates.names` undefined = default templates of that language.
 */
export function initDocs(
  root: string, starterComponents: string | Record<string, string>, starterTemplates?: { dir: string; names?: string[] }, opts: { lang?: string } = {},
): InitResult {
  const created: string[] = [], kept: string[] = [];
  const rel = (p: string) => path.relative(root, p) || '.';
  const inside = (file: string) => pathToWrite(root, path.relative(root, file));
  const make = (file: string, text: string) => {
    if (fs.existsSync(file)) { kept.push(rel(file)); return; }
    fs.writeFileSync(inside(file), text);
    created.push(rel(file));
  };

  if (!fs.existsSync(root)) { fs.mkdirSync(root, { recursive: true }); created.push('.'); }
  const lang = opts.lang ?? configuredLang(root) ?? DEFAULT_DOC_LANG;
  // Type descriptions (and anything else rendered for the docs) follow the document language
  setDocLang(lang);
  // Project settings: a new file gets the language; an existing one is never overwritten
  make(path.join(root, PROJECT_CONFIG_FILE), `lang: ${lang}\n`);

  const hasPages = fs.readdirSync(root).some((f) => f.endsWith('.md') && f !== 'AGENTS.md' && f !== 'CLAUDE.md');
  if (!hasPages) make(path.join(root, START_FILE), translate(lang, 'cli.initStartPage', { name: projectName(root) }));

  const comp = path.join(root, COMPONENTS_DIR);
  // Starter diagram types per document language (falls back to English)
  if (typeof starterComponents !== 'string') starterComponents = starterComponents[lang] ?? starterComponents.en;
  if (fs.existsSync(comp)) kept.push(COMPONENTS_DIR + '/');
  else if (fs.existsSync(starterComponents)) {
    fs.cpSync(starterComponents, inside(comp), { recursive: true });
    markOrigins(comp);
    created.push(COMPONENTS_DIR + '/');
  }
  // Page templates: only the chosen ones; an existing file of the same name stays
  if (starterTemplates) {
    const names = starterTemplates.names ?? defaultTemplates(lang);
    const builtin = BUILTIN_TEMPLATES[lang] ?? {};
    const source = (n: string) => path.join(starterTemplates.dir, `${n}.md`);
    const missing = names.filter((n) => !fs.existsSync(source(n)) && !(n in builtin));
    if (missing.length) {
      const available = [...new Set([...listTemplates(starterTemplates.dir), ...Object.keys(builtin)])].sort();
      throw new Error(t('cli.initTemplateMissing', { names: missing.join(', '), available: available.join(', ') }));
    }
    if (names.length) fs.mkdirSync(inside(path.join(root, TEMPLATES_DIR)), { recursive: true });
    for (const n of names) {
      const to = path.join(root, TEMPLATES_DIR, `${n}.md`);
      if (fs.existsSync(to)) { kept.push(rel(to)); continue; }
      if (fs.existsSync(source(n))) fs.copyFileSync(source(n), inside(to));
      else fs.writeFileSync(inside(to), builtin[n]);
      created.push(rel(to));
    }
  }
  make(path.join(root, 'theme.css'), translate(lang, 'cli.initTheme'));

  // Generated files (renderings, reports) do not belong in the repo
  const gi = path.join(root, '.gitignore');
  const giText = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : null;
  if (giText === null) { fs.writeFileSync(inside(gi), '.dyadox/\n'); created.push('.gitignore'); }
  else if (!/^\/?\.dyadox\/?\s*$/m.test(giText)) { fs.writeFileSync(inside(gi), giText.replace(/\n?$/, '\n') + '.dyadox/\n'); created.push('.gitignore (+ .dyadox/)'); }
  else kept.push('.gitignore');

  const agents = writeAgents(root, readTypes, { lang });
  if (agents.created) created.push('AGENTS.md');
  else if (agents.changed) created.push(t('cli.initAgentsUpdated'));
  else kept.push('AGENTS.md');
  if (agents.claude === 'created') created.push('CLAUDE.md');
  else kept.push('CLAUDE.md');
  return { root, created, kept, lang };
}

/** Name for the example: the repo folder if the docs live in docs/. */
function projectName(root: string): string {
  const base = path.basename(root);
  return base === 'docs' ? path.basename(path.dirname(root)) : base;
}

/** Names of the bundled templates. */
export function listTemplates(dir: string): string[] {
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort() : [];
}
