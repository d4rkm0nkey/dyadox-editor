// Page templates: templates/<name>.md (docs/23-entscheidungen.md, section 1).
// A template is a page with the key `template:` in the front matter. It describes the template and is dropped
// when a page is created; the rest becomes the new page with the placeholders filled in.
//
// The placeholder names are keywords of the format: English canonical form, German aliases (i18n/keywords.ts):
//   {{title}}   title as entered            {{number}}  next number in the target folder (zero-padded)
//   {{date}}    today, YYYY-MM-DD           {{author}}  name from the Git configuration
//   Filters: |slug (for file names) |number (without leading zeros) |lower (lower case) |upper (upper case)
// The German forms ({{titel}}, {{nummer}}, {{datum}}, {{autor}}, |zahl, |klein, |gross) work the same way.
//
// Pure functions without store: the app (ui/TemplateDialog.vue), `superdoc new` and `superdoc check` use them.
import { readFrontmatter, removeFrontmatterKey, asText, frontmatterRange } from './frontmatter';
import { headingSlug } from './linkCheck';
import { basename, dirname, ext, join, normalize, stem } from './paths';
import { t, translate } from './i18n';
import { docLang, compareText } from './i18n/docLang';
import { coreContent } from './i18n/content/core';
import { allKeywordForms, canonicalKeyword } from './i18n/keywords';

export const TEMPLATES_DIR = 'templates';

export function isTemplateFile(path: string): boolean {
  return path.startsWith(TEMPLATES_DIR + '/') && ext(path) === '.md';
}

export interface PageTemplate {
  /** Name of the template = file name without .md (for `superdoc new <name>`) */
  name: string;
  file: string;
  title: string;
  description: string;
  /** suggested target folder, relative to the documentation folder ('' = none) */
  folder: string;
  /** pattern for the file name without .md */
  pattern: string;
  digits: number;
  /** Does the pattern contain {{number}}? Then numbers in the target folder are unique (superdoc check). */
  numbered: boolean;
  /** text of the new page before filling in (without `template:`) */
  body: string;
  /** error in the front matter of the template */
  error?: string;
}

/** Reads a template; null if the page has no key `template`. */
export function parseTemplate(file: string, text: string): PageTemplate | null {
  const fm = readFrontmatter(text);
  const tpl = fm.data.template;
  if (tpl === undefined) return null;
  const spec = (tpl && typeof tpl === 'object' && !Array.isArray(tpl) ? tpl : {}) as Record<string, unknown>;
  const pattern = asText(spec.name) || '{{title}}';
  const body = removeFrontmatterKey(text, 'template');
  const numbered = leftoverPlaceholders(pattern).some((p) => p.name === 'number');
  const digitsRaw = Number(spec.digits);
  return {
    name: stem(file),
    file,
    title: asText(spec.title) || stem(file),
    description: asText(spec.description),
    folder: normalize(asText(spec.folder).replace(/^\/+|\/+$/g, '')),
    pattern,
    digits: Number.isInteger(digitsRaw) && digitsRaw > 0 && digitsRaw < 10 ? digitsRaw : numbered ? 4 : 0,
    numbered,
    body,
    error: fm.error ?? (tpl !== null && typeof tpl !== 'object' ? t('core.templateNeedsKeys') : undefined),
  };
}

/** All templates from the texts of the documentation (path → text), sorted by title. */
export function readTemplates(texts: Iterable<[string, string]>): PageTemplate[] {
  const out: PageTemplate[] = [];
  for (const [p, text] of texts) {
    if (!isTemplateFile(p)) continue;
    const tpl = parseTemplate(p, text);
    if (tpl) out.push(tpl);
  }
  return out.sort((a, b) => compareText(a.title, b.title));
}

// ---------------------------------------------------------------------------------------------
// Numbers

/** Number at the start of a file name: "0007-pulsar.md" → 7, "ADR-7.md" → null. */
export function leadingNumber(path: string): number | null {
  const m = /^(\d+)(?=[^\d]|$)/.exec(basename(path));
  return m ? Number(m[1]) : null;
}

/** Next number: highest number at the start of the file names plus 1 (gaps stay). */
export function nextNumber(paths: Iterable<string>): number {
  let max = 0;
  for (const p of paths) {
    const n = leadingNumber(p);
    if (n !== null && n > max) max = n;
  }
  return max + 1;
}

// ---------------------------------------------------------------------------------------------
// Placeholders

/** Values of the placeholders; the fields are named like the canonical placeholders. */
export interface TemplateVars { title: string; number?: number; date: string; author?: string; digits?: number }

/**
 * Filters by canonical name (format keywords, German aliases in i18n/keywords.ts):
 * slug, number = without leading zeros, lower = lower case, upper = upper case
 */
const FILTERS: Record<string, (v: string) => string> = {
  slug: (v) => headingSlug(v) || translate(docLang(), 'core.templateSlugFallback'),
  number: (v) => (/^\d+$/.test(v) ? String(Number(v)) : v),
  lower: (v) => v.toLowerCase(),
  upper: (v) => v.toUpperCase(),
};

/** Canonical placeholder names. */
export const PLACEHOLDERS = ['title', 'number', 'date', 'author'] as const;
type Placeholder = typeof PLACEHOLDERS[number];

/** All forms of the placeholders (canonical and aliases, case-insensitive), built on first use. */
let placeholderRe: RegExp | undefined;
function placeholderRegExp(): RegExp {
  placeholderRe ??= new RegExp(`\\{\\{\\s*(${allKeywordForms('templatePlaceholder').join('|')})((?:\\s*\\|\\s*[a-z]+)*)\\s*\\}\\}`, 'gi');
  return placeholderRe;
}

/** Fills in the placeholders (any form); unknown ones (`{{xyz}}`) stay. */
export function fillPlaceholders(text: string, v: TemplateVars): string {
  return text.replace(placeholderRegExp(), (all, written: string, filters: string) => {
    const name = canonicalKeyword('templatePlaceholder', written) as Placeholder;
    let val: string;
    if (name === 'number') {
      if (v.number === undefined) return all;
      val = String(v.number).padStart(v.digits ?? 0, '0');
    } else val = String(v[name] ?? '');
    for (const f of filters.split('|').map((x) => x.trim()).filter(Boolean)) {
      const filter = FILTERS[canonicalKeyword('filter', f) ?? f];
      if (filter) val = filter(val);
    }
    return val;
  });
}

/** Placeholders still in the text (for superdoc check), with position and canonical name. */
export function leftoverPlaceholders(text: string): { index: number; text: string; name: Placeholder }[] {
  const out: { index: number; text: string; name: Placeholder }[] = [];
  const re = placeholderRegExp();
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push({ index: m.index, text: m[0], name: canonicalKeyword('templatePlaceholder', m[1]) as Placeholder });
  return out;
}

/** Today as YYYY-MM-DD (local time). */
export function today(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------------------------
// Creating

/**
 * In the template `date: "{{date}}"` must be in quotes (otherwise it would not be valid YAML).
 * In the new page `date: 2026-12-03` is enough.
 */
function unquoteDates(text: string): string {
  const r = frontmatterRange(text);
  if (!r) return text;
  const head = text.slice(0, r.to).replace(/^([\w-]+:[ \t]*)"(\d{4}-\d{2}-\d{2})"[ \t]*$/gm, '$1$2');
  return head + text.slice(r.to);
}

/** `number`: the number of the new page (if the template is numbered) */
export interface NewPage { path: string; text: string; number?: number }

/**
 * Path and text of a new page. `files`: all paths of the documentation (for the number and free names),
 * `folder`: target folder (default: the one of the template).
 */
export function instantiate(tpl: PageTemplate, opts: { title: string; folder?: string; files: Iterable<string>; date?: string; author?: string }): NewPage {
  const folder = normalize((opts.folder ?? tpl.folder).replace(/^\/+|\/+$/g, ''));
  const all = [...opts.files];
  const inFolder = all.filter((p) => dirname(p) === folder && (ext(p) === '.md' || ext(p) === ''));
  const number = tpl.numbered ? nextNumber(inFolder) : undefined;
  const vars: TemplateVars = { title: opts.title.trim(), number, date: opts.date ?? today(), author: opts.author ?? '', digits: tpl.digits };
  const base = fillPlaceholders(tpl.pattern, vars).replace(/[\\/:*?"<>|]/g, '-').trim() || translate(docLang(), 'core.opsDefaultName');
  const taken = new Set(all.map((p) => p.toLowerCase()));
  let path = join(folder, base + '.md');
  for (let i = 2; taken.has(path.toLowerCase()) || taken.has(path.slice(0, -3).toLowerCase()); i++) path = join(folder, `${base} ${i}.md`);
  return { path, text: unquoteDates(fillPlaceholders(tpl.body, vars)), number };
}

/** Start content of a new template (tree: "Templates" → "New template"), in the document language. */
export function templateStarter(title: string, lang = docLang()): string {
  return coreContent(lang).templateStarter(title);
}
