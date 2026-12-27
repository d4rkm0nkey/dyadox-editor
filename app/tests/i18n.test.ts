// Internationalization checks.
//
// 1. Catalogs: every German text has the same placeholders as the English one, plural messages have an
//    `other` form, pseudo translation keeps placeholders.
// 2. No German left in code: source files outside src/core/i18n/ must not contain German texts, comments
//    or identifiers (umlauts or typical German words). User-facing texts belong in the catalogs
//    (src/core/i18n/messages/), format aliases in src/core/i18n/keywords.ts.
//    A line may opt out with the marker `i18n-ok` (e.g. a German test case in a regular expression).
// 3. No CLI messages in the browser: the browser build gets an empty `cli` catalog (package.json "imports"),
//    so code under src/ must not use `cli.*` keys.
//
// Usage: npx tsx tests/i18n.test.ts [path …]   (with paths: only scan those files or folders)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { catalogs } from '../src/core/i18n/catalog';
import { t, setLocale, translate, pseudo } from '../src/core/i18n/index';
import { detectLang, resolveDocLang, parseProjectConfig, withProjectLang, cleanLang } from '../src/core/i18n/docLang';
import { canonicalKeyword, spellKeyword, keywordLang } from '../src/core/i18n/keywords';

// --- 1. catalogs ---------------------------------------------------------------------------------

const placeholders = (m: unknown): string => {
  const texts = typeof m === 'string' ? [m] : Object.values(m as Record<string, string>);
  return [...new Set(texts.flatMap((s) => s.match(/\{\w+\}/g) ?? []))].sort().join(',');
};

const problems: string[] = [];
for (const [lang, cat] of Object.entries(catalogs)) {
  if (lang === 'en') continue;
  for (const [key, msg] of Object.entries(cat)) {
    const en = catalogs.en[key];
    if (en === undefined) { problems.push(`${lang}: ${key} has no English text`); continue; }
    if (placeholders(msg) !== placeholders(en)) problems.push(`${lang}: ${key} placeholders ${placeholders(msg)} ≠ en ${placeholders(en)}`);
    if (typeof msg !== 'string' && !('other' in msg)) problems.push(`${lang}: ${key} plural without "other"`);
  }
}
assert.deepEqual(problems, [], 'catalog problems');

setLocale('de');
assert.equal(t('common.cancel'), 'Abbrechen'); // i18n-ok
setLocale('en');
assert.equal(t('common.cancel'), 'Cancel');
assert.equal(translate('de', 'common.cancel'), 'Abbrechen'); // i18n-ok
assert.equal(translate('fr', 'common.cancel'), 'Cancel', 'unknown languages fall back to English');
assert.match(pseudo('Line {line} of {n}'), /^\[.*\{line\}.*\{n\}.*\]$/);
setLocale('xx');
assert.match(t('common.cancel'), /^\[Cåñçél~+\]$/);
setLocale('en');

// document language
assert.equal(detectLang('Das ist ein Text, der auf Deutsch geschrieben ist und den man erkennen kann.'), 'de'); // i18n-ok
assert.equal(detectLang('This is a text that is written in English and that can be detected by the tool.'), 'en');
assert.equal(detectLang('kurz'), null); // i18n-ok
assert.equal(resolveDocLang({ page: 'de-AT', project: 'en' }), 'de');
assert.equal(resolveDocLang({ project: 'en', text: 'Das ist ein Text, der auf Deutsch geschrieben ist.' }), 'en'); // i18n-ok
assert.equal(resolveDocLang({}), 'en');
assert.deepEqual(parseProjectConfig('# settings\nlang: "de"\ntheme: x\n'), { lang: 'de' });
assert.equal(cleanLang('nonsense!'), null);
// writing `lang` keeps comments and unknown keys
assert.equal(withProjectLang('# settings\nlang: "de" # all pages\ntheme: x\n', 'en'), '# settings\nlang: en # all pages\ntheme: x\n');
assert.equal(withProjectLang('theme: x', 'de'), 'theme: x\nlang: de\n');
assert.equal(withProjectLang('', 'de'), 'lang: de\n');
assert.equal(withProjectLang('# settings\nlang: de\ntheme: x\n', null), '# settings\ntheme: x\n');
assert.equal(withProjectLang('language: x\n', 'de'), 'language: x\nlang: de\n');

// keywords
assert.equal(canonicalKeyword('storyStatus', 'Fertig'), 'done'); // i18n-ok
assert.equal(canonicalKeyword('storyStatus', 'done'), 'done');
assert.equal(canonicalKeyword('storyStatus', 'nope'), undefined);
assert.equal(spellKeyword('storyStatus', 'done', 'de'), 'fertig'); // i18n-ok
assert.equal(spellKeyword('storyStatus', 'done', 'fr'), 'done');
assert.equal(keywordLang('storyStatus', 'in-arbeit'), 'de'); // i18n-ok

// --- 2. no German in code ------------------------------------------------------------------------

const ROOTS = ['src', 'server', 'local', 'desktop', 'bin', 'ci'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'bundle', 'target', 'gen', 'i18n']);
const EXT = /\.(ts|vue|mjs|js|css|ya?ml|rs)$|^pre-commit$/;
const UMLAUT = /[äöüÄÖÜß]/;
const WORDS = /\b(und|oder|nicht|ist|sind|wird|werden|wurde|eine?[mnrs]?|keine?[mnrs]?|wenn|noch|schon|beim|zum|zur|für|über|auch|nur|mit|bei|aus|auf|dem|den|der|das|dass|des|sich|hier|gibt|fehlt|Seite|Seiten|Datei|Dateien|Zeile|Zeilen|Fehler|Ordner|Bild|Beispiel|Eintrag|Knoten|Verbindung|Speichern|Abbrechen)\b/;

/** Example plugin descriptions may carry German texts under a `de:` key. */
function allowedYaml(line: string, prev: string[]): boolean {
  if (/^\s*de\s*:/.test(line)) return true;
  // block scalar content under `de: |`, also nested lines: walk up to the nearest block opener
  const ind = (s: string) => s.length - s.trimStart().length;
  let min = ind(line);
  for (let i = prev.length - 1; i >= 0; i--) {
    const p = prev[i];
    if (!p.trim() || ind(p) >= min) continue;
    if (/^\s*de\s*:\s*[|>]/.test(p)) return true;
    if (/:\s*[|>][-+]?\s*$/.test(p)) return false;
    min = ind(p);
    if (min === 0) return false;
  }
  return false;
}

function scan(file: string): string[] {
  const out: string[] = [];
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (line.includes('i18n-ok')) return;
    if (!UMLAUT.test(line) && !WORDS.test(line)) return;
    if (/\.ya?ml$/.test(file) && allowedYaml(line, lines.slice(0, i))) return;
    out.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
  return out;
}

function walk(p: string, acc: string[]) {
  const st = fs.statSync(p);
  if (st.isDirectory()) {
    if (SKIP_DIRS.has(path.basename(p))) return;
    // Catalog history: copies of the shipped type descriptions, German handbook ones included (content, not code)
    if (p.split(path.sep).join('/').endsWith('plugins/catalog/history')) return;
    for (const e of fs.readdirSync(p)) walk(path.join(p, e), acc);
  } else if (EXT.test(path.basename(p))) acc.push(p);
}

const targets = process.argv.slice(2);
const files: string[] = [];
for (const r of targets.length ? targets : ROOTS) if (fs.existsSync(r)) walk(r, files);
const german = files.flatMap(scan);
if (german.length) {
  console.log(german.slice(0, 200).join('\n'));
  if (german.length > 200) console.log(`… ${german.length - 200} more`);
}
assert.equal(german.length, 0, `${german.length} lines with German in code`);

// --- 3. no CLI messages in the browser -----------------------------------------------------------

const srcFiles: string[] = [];
walk('src', srcFiles);
const cliKeys = srcFiles.flatMap((f) => fs.readFileSync(f, 'utf8').split('\n')
  .flatMap((line, i) => (/['"`]cli\.\w/.test(line) ? [`${f}:${i + 1}: ${line.trim().slice(0, 120)}`] : [])));
assert.deepEqual(cliKeys, [], 'cli.* keys in browser code (src/): these texts are only in the CLI build');
console.log('i18n: ok');
