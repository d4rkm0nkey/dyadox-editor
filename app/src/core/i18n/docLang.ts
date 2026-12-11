// Document language: the language a documentation is written in. Independent of the UI language.
//
// It controls the `lang` attribute (spell check, hyphenation, static build), number and date formats
// inside diagrams, sorting, search stop words, the language of generated AGENTS.md and the form of new
// format keywords written by editors (./keywords.ts).
//
// Resolution, first match wins:
//   1. `lang:` in the front matter of the page
//   2. `lang:` in dyadox.yaml in the documentation folder (project setting, committed with the docs)
//   3. detected from the text (stop word counts)
//   4. English
//
// The current document language is module state: the browser sets it when a page is opened,
// the static build sets it per page before rendering. Renderers read it via docLang().
import { STOPWORDS } from './stopwords';

/** Languages the detection knows. Any other BCP 47 tag can still be set explicitly. */
export const DOC_LANGUAGES = ['en', 'de'] as const;
export const DEFAULT_DOC_LANG = 'en';

let current = DEFAULT_DOC_LANG;

/** Language of the document currently being shown or rendered, e.g. 'de' or 'en'. */
export function docLang(): string {
  return current;
}

export function setDocLang(lang: string | undefined | null): void {
  current = cleanLang(lang) ?? DEFAULT_DOC_LANG;
}

/** Normalizes a language tag from a file ('DE', 'de-AT', 'en_US') to its primary subtag, or null if invalid. */
export function cleanLang(tag: string | undefined | null): string | null {
  if (!tag) return null;
  const m = /^\s*([a-zA-Z]{2,3})(?:[-_][a-zA-Z0-9]+)*\s*$/.exec(String(tag));
  return m ? m[1].toLowerCase() : null;
}

const SETS = new Map(Object.entries(STOPWORDS).map(([l, w]) => [l, new Set(w)]));

/**
 * Detects the language of a text by counting stop words. Returns null for short or unclear texts.
 * Code blocks, tags and URLs are ignored.
 */
export function detectLang(text: string): string | null {
  const prose = text
    .replace(/^(```|~~~)[\s\S]*?^\1/gm, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ');
  const words = prose.toLowerCase().match(/[\p{L}]+/gu) ?? [];
  if (words.length < 8) return null;
  let best: string | null = null;
  let bestCount = 0;
  let second = 0;
  for (const [lang, set] of SETS) {
    let n = 0;
    for (const w of words) if (set.has(w)) n++;
    if (n > bestCount) { second = bestCount; bestCount = n; best = lang; } else if (n > second) second = n;
  }
  // at least 3 hits and clearly ahead of the runner-up
  return bestCount >= 3 && bestCount >= second * 1.5 ? best : null;
}

export interface DocLangSources {
  /** `lang` from the page's front matter */
  page?: unknown;
  /** `lang` from dyadox.yaml */
  project?: unknown;
  /** page text for detection */
  text?: string;
}

/** Document language of a page from its sources, see the order at the top of this file. */
export function resolveDocLang(src: DocLangSources): string {
  return cleanLang(typeof src.page === 'string' ? src.page : null)
    ?? cleanLang(typeof src.project === 'string' ? src.project : null)
    ?? (src.text ? detectLang(src.text) : null)
    ?? DEFAULT_DOC_LANG;
}

/** Project settings from dyadox.yaml in the documentation folder. */
export interface ProjectConfig {
  lang?: string;
}

export const PROJECT_CONFIG_FILE = 'dyadox.yaml';

/**
 * Reads dyadox.yaml. Only simple top-level `key: value` lines are needed so far, so no YAML parser
 * is pulled into the start bundle. Unknown keys are ignored.
 */
export function parseProjectConfig(text: string): ProjectConfig {
  const cfg: ProjectConfig = {};
  for (const line of text.split('\n')) {
    const m = /^([A-Za-z_][\w-]*)\s*:\s*(.*?)\s*(?:#.*)?$/.exec(line);
    if (!m) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (m[1] === 'lang') { const l = cleanLang(value); if (l) cfg.lang = l; }
  }
  return cfg;
}

/**
 * Text of dyadox.yaml with `lang` set to `lang`, or without the key (null: the language is detected from the text).
 * Only the `lang:` line changes: comments, unknown keys and a comment behind the value stay as they are.
 */
export function withProjectLang(text: string, lang: string | null): string {
  const line = /^(lang[ \t]*:[ \t]*)(.*?)([ \t]*(?:#.*)?)$/gm;
  if (!lang) return text.replace(/^lang[ \t]*:.*(?:\r?\n|$)/gm, '');
  if (line.test(text)) { line.lastIndex = 0; return text.replace(line, (_m, key: string, _old: string, rest: string) => `${key}${lang}${rest}`); }
  return `${text}${text && !text.endsWith('\n') ? '\n' : ''}lang: ${lang}\n`;
}

/** Locale for Intl formatting in the document language ('de' → 'de-DE', 'en' → 'en-US'). */
export function intlLocale(lang = current): string {
  return lang === 'de' ? 'de-DE' : lang === 'en' ? 'en-US' : lang;
}

/** Number formatted for the current document language. */
export function formatNumber(n: number, opts?: Intl.NumberFormatOptions, lang = current): string {
  return n.toLocaleString(intlLocale(lang), opts);
}

/** Date formatted for the current document language. */
export function formatDate(d: Date, opts?: Intl.DateTimeFormatOptions, lang = current): string {
  return d.toLocaleDateString(intlLocale(lang), opts);
}

const collators = new Map<string, Intl.Collator>();
/** Compares two strings for sorting in the current document language (same as localeCompare with that locale). */
export function compareText(a: string, b: string, lang = current): number {
  let c = collators.get(lang);
  if (!c) { c = new Intl.Collator(intlLocale(lang)); collators.set(lang, c); }
  return c.compare(a, b);
}

/** Runs `fn` with another document language (synchronous only), e.g. to generate AGENTS.md for a project. */
export function withDocLang<T>(lang: string, fn: () => T): T {
  const prev = current;
  setDocLang(lang);
  try { return fn(); } finally { current = prev; }
}

/**
 * Number as written in a document, German or English: "1.234" = 1234, "2,5" = 2.5, "1,234.5" = 1234.5,
 * "1.234,5" = 1234.5, "-12", also with "%".
 * Both separators: the last one is the decimal separator. Only dots: thousands separators if there are
 * several or each is followed by three digits ("1.234", "1.234.567"), else a decimal point ("2.5").
 * Only commas: several commas are thousands separators (groups of three); a single comma is a decimal
 * comma, except "1,234" (three digits after it) outside German documents.
 */
export function parseNumber(s: string): number | null {
  const m = /^([-+−]?)([\d.,]+)$/.exec(s.trim().replace(/\s*%$/, ''));
  if (!m || !/\d/.test(m[2])) return null;
  const body = m[2];
  const hasDot = body.includes('.'), hasComma = body.includes(',');
  let dec: '.' | ',' | null = null;
  if (hasDot && hasComma) dec = body.lastIndexOf('.') > body.lastIndexOf(',') ? '.' : ',';
  else if (hasDot) dec = /^\d{1,3}(\.\d{3})+$/.test(body) || /\..*\./.test(body) ? null : '.';
  else if (hasComma) {
    const grouped = /^\d{1,3}(,\d{3})+$/.test(body);
    if (/,.*,/.test(body)) { if (!grouped) return null; } else dec = grouped && docLang() !== 'de' ? null : ',';
  }
  let int = body, frac = '';
  if (dec) {
    const i = body.lastIndexOf(dec);
    int = body.slice(0, i); frac = body.slice(i + 1);
    if (frac && !/^\d+$/.test(frac)) return null;
  }
  int = int.replace(/[.,]/g, '') || (frac ? '0' : '');
  if (!/^\d+$/.test(int)) return null;
  const n = Number(frac ? `${int}.${frac}` : int);
  return m[1] === '-' || m[1] === '−' ? -n : n;
}
