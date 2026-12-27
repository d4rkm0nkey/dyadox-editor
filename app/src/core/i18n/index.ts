// UI language: t() looks up user-facing texts in the message catalogs (./messages/*.ts).
//
// Three languages are kept apart (see docs/24-internationalisierung.md):
//   - UI language (this module): menus, dialogs, messages, CLI output. Chosen per person.
//   - Document language (./docLang.ts): spell check, number format, search, sorting. Chosen per project/page.
//   - Format keywords (./keywords.ts): language neutral, English canonical form plus aliases.
//
// The UI language is set once at startup, before the app modules are imported (main.ts, server/cli.ts).
// Switching it reloads the window. Therefore t() may be called at module load time in browser-only
// modules, but modules that also run in the CLI or server must call t() lazily (inside functions).
//
// Framework free: runs in the browser, in the CLI and in tests. Vue templates get `t` as a global
// property (see ./vue.ts).
import { catalogs, type MessageKey, type Msg } from './catalog';
import type { Messages, Translation } from './types';

export type { MessageKey } from './catalog';

/** Languages with a complete catalog. Further languages may be partial and fall back to English. */
export const UI_LANGUAGES = ['en', 'de'] as const;
/** Pseudo language for development: every text marked and lengthened, shows hard-coded texts and tight layouts. */
export const PSEUDO = 'xx';

export type UiLanguageSetting = 'auto' | string;

let current = 'en';

/** Current UI language, e.g. 'en' or 'de'. */
export function getLocale(): string {
  return current;
}

/** Sets the UI language. Unknown languages fall back to English. */
export function setLocale(lang: string): void {
  current = normalize(lang);
}

/** Supported language for a BCP 47 tag or setting value ('de-AT' → 'de', 'fr' → 'en' unless a catalog exists). */
export function normalize(tag: string | undefined | null): string {
  if (!tag) return 'en';
  const l = tag.toLowerCase().split(/[-_.]/)[0];
  if (l === PSEUDO) return PSEUDO;
  return catalogs[l] ? l : 'en';
}

/**
 * UI language from the setting `ui.language` ('auto', 'en', 'de' …) and, for 'auto', the environment:
 * the browser language or the CLI locale variables.
 */
export function resolveLocale(setting: UiLanguageSetting | undefined, env: string | undefined | null): string {
  if (setting && setting !== 'auto') return normalize(setting);
  return normalize(env);
}

/** Locale of the CLI process from LC_ALL, LC_MESSAGES or LANG ('de_DE.UTF-8' → 'de'). */
export function envLocale(env: Record<string, string | undefined>): string | undefined {
  const v = env.LC_ALL || env.LC_MESSAGES || env.LANG;
  return v && v !== 'C' && v !== 'POSIX' ? v : undefined;
}

export type Params = Record<string, string | number>;

const pluralRules = new Map<string, Intl.PluralRules>();
function pluralCategory(lang: string, n: number): Intl.LDMLPluralRule {
  let r = pluralRules.get(lang);
  if (!r) { r = new Intl.PluralRules(lang === PSEUDO ? 'en' : lang); pluralRules.set(lang, r); }
  return r.select(n);
}

function pick(msg: Msg, lang: string, params?: Params): string {
  if (typeof msg === 'string') return msg;
  const n = Number(params?.n ?? 0);
  if (n === 0 && msg.zero !== undefined) return msg.zero;
  return msg[pluralCategory(lang, n)] ?? msg.other;
}

function fill(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

/** Pseudo translation: accented letters, brackets and ~30 % extra length; placeholders stay intact. */
const ACCENT: Record<string, string> = { a: 'å', e: 'é', i: 'ï', o: 'ö', u: 'ü', A: 'Å', E: 'É', I: 'Ï', O: 'Ö', U: 'Ü', c: 'ç', n: 'ñ', s: 'š', y: 'ý' };
export function pseudo(text: string): string {
  const parts = text.split(/(\{\w+\})/);
  const body = parts.map((p) => (p.startsWith('{') ? p : p.replace(/[aeiouAEIOUcnsy]/g, (ch) => ACCENT[ch] ?? ch))).join('');
  return `[${body}${'~'.repeat(Math.ceil(text.length * 0.3))}]`;
}

/**
 * Translated text for `key` in the current UI language.
 * Placeholders `{name}` are replaced from `params`. Plural messages choose their form by `params.n`.
 * A text missing in the current language falls back to English.
 */
export function t(key: MessageKey, params?: Params): string {
  return translate(current, key, params);
}

/** Like t(), but for a given language (e.g. the document language for generated files). */
export function translate(lang: string, key: MessageKey, params?: Params): string {
  const l = normalize(lang);
  if (l === PSEUDO) return pseudo(fill(pick(catalogs.en[key], 'en', params), params));
  const msg = catalogs[l]?.[key] ?? catalogs.en[key];
  if (msg === undefined) return key;
  return fill(pick(msg, l, params), params);
}

/**
 * t() for a catalog that is not part of the app's (./catalog.ts), e.g. of the web app for local files (app/pwa): only the
 * page that needs these texts loads them.
 */
export function ownMessages<T extends Messages>(own: { en: T; de: Translation<T> }): (key: keyof T & string, params?: Params) => string {
  return (key, params) => {
    if (current === PSEUDO) return pseudo(fill(pick(own.en[key], 'en', params), params));
    return fill(pick(current === 'de' ? own.de[key] : own.en[key], current, params), params);
  };
}

/** Does a text exist for `key`? For keys built at runtime, e.g. from a category folder name. */
export function hasMessage(key: string): key is MessageKey {
  return key in catalogs.en;
}

/**
 * Runs `fn` with another UI language, e.g. to generate a file for the docs (AGENTS.md) in the document
 * language from texts that are normally shown in the UI. Synchronous only.
 */
export function withLocale<T>(lang: string, fn: () => T): T {
  const prev = current;
  current = normalize(lang);
  try { return fn(); } finally { current = prev; }
}
