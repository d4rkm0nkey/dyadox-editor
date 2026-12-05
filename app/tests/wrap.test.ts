import assert from 'node:assert/strict';
import { wrapEdit, applyWrap } from '../src/editors/wrap';
import { translate } from '../src/core/i18n/index';

/** `[` and `]` mark the selection; result again with selection. */
function t(input: string, mark: string): string {
  const from = input.indexOf('['), to = input.indexOf(']') - 1;
  const doc = input.replace('[', '').replace(']', '');
  const e = wrapEdit(doc, from, to, mark);
  const out = applyWrap(doc, e);
  return out.slice(0, e.anchor) + '[' + out.slice(e.anchor, e.head) + ']' + out.slice(e.head);
}

// simply on and off
assert.equal(t('a [x] b', '**'), 'a **[x]** b');
assert.equal(t('a **[x]** b', '**'), 'a [x] b');
assert.equal(t('a [x] b', '*'), 'a *[x]* b');
assert.equal(t('a *[x]* b', '*'), 'a [x] b');
// bold + italic: the actual bug (Ctrl+B, then Ctrl+I)
assert.equal(t('a **[x]** b', '*'), 'a ***[x]*** b');
assert.equal(t('a *[x]* b', '**'), 'a ***[x]*** b');
assert.equal(t('a ***[x]*** b', '*'), 'a **[x]** b');
assert.equal(t('a ***[x]*** b', '**'), 'a *[x]* b');
// selection contains the markers
assert.equal(t('a [**x**] b', '**'), 'a [x] b');
assert.equal(t('a [**x**] b', '*'), 'a *[**x**]* b');
assert.equal(t('a [*x*] b', '*'), 'a [x] b');
// other markers
assert.equal(t('a [x] b', '~~'), 'a ~~[x]~~ b');
assert.equal(t('a ~~[x]~~ b', '~~'), 'a [x] b');
assert.equal(t('a `[x]` b', '`'), 'a [x] b');
// empty selection gets a placeholder
assert.equal(t('a [] b', '**'), 'a **[Text]** b');

// Placeholders inserted into the page (mdCommands.ts, slashMenu.ts) follow the document language
assert.equal(translate('en', 'editor.docTableColumn', { n: 1 }), 'Column 1');
assert.equal(translate('de', 'editor.docTableColumn', { n: 1 }), 'Spalte 1');
assert.equal(translate('en', 'editor.docLinkText'), 'Link text');
assert.equal(translate('de', 'editor.docNote'), 'Hinweis');
// Plural forms used in the editor's UI texts
assert.equal(translate('en', 'editor.codeLines', { n: 1 }), '1 line');
assert.equal(translate('en', 'editor.codeLines', { n: 20 }), '20 lines');
assert.equal(translate('de', 'editor.codeShowMore', { n: 4 }), '4 Zeilen mehr anzeigen'); // i18n-ok: German catalog text
assert.equal(translate('en', 'editor.searchHits', { n: 1 }), '1 match');

console.log('wrap: ok');
