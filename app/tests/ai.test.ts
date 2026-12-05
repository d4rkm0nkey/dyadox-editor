import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SearchIndex, chunkMarkdown, tokenize, type Doc } from '../src/ai/search';
import { fixLink, renderAnswer, stripThinking } from '../src/ai/links';
import { setLocale } from '../src/core/i18n/index';

// Read the example documentation
const root = 'fixtures/beispiel-doku';
const docs: Doc[] = [];
const walk = (d: string) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(md|viz)$/.test(e.name)) docs.push({ path: path.relative(root, p), text: fs.readFileSync(p, 'utf8') });
  }
};
walk(root);
const files = docs.map((d) => d.path);

// Split at headings, code blocks do not count as headings
const chunks = chunkMarkdown('a.md', '# A\nEins\n## B\nZwei\n```\n# kein Titel\n```\n### C\nDrei');
assert.deepEqual(chunks.map((c) => c.headings), [['A'], ['A', 'B'], ['A', 'B', 'C']]);
assert.equal(chunks[1].anchor, 'B');
assert.ok(chunks[1].text.includes('# kein Titel'));
// Long sections are split without losing text
const long = Array.from({ length: 50 }, (_, i) => `Absatz ${i} mit etwas Text.`).join('\n\n');
const parts = chunkMarkdown('l.md', long, 200);
assert.ok(parts.length > 3);
assert.ok(parts.every((p) => p.text.length <= 200));
assert.equal(parts.map((p) => p.text).join(' ').match(/Absatz/g)!.length, 50);

// Stop words are dropped, endings are shortened
assert.deepEqual(tokenize('Wie läuft die Retoure?'), ['läuft', 'retour']);
assert.deepEqual(tokenize('Retouren'), tokenize('Retoure'));

// Search finds the right page
const idx = new SearchIndex(docs);
assert.ok(idx.size > 5);
assert.equal(idx.search('Wie läuft eine Retoure ab?')[0].path, 'Prozesse/Retouren.md');
assert.equal(idx.search('Wer bucht die Gutschrift?')[0].path, 'Prozesse/Retouren.md');
assert.equal(idx.search('Bestellstatus Stornierung')[0].path, 'Architektur/Bestellservice.md');
// Partial word: "Gutschriften" in the text, "Gutschriftfrist" as a compound in the question
assert.ok(idx.search('Gutschriftfrist').some((h) => h.path === 'Prozesse/Retouren.md'));
assert.deepEqual(idx.search('xyzzy'), []);
// At most two sections per page
const pages = idx.searchPages('Bestellung', 5, 2);
const per = new Map<string, number>();
for (const h of pages) per.set(h.path, (per.get(h.path) ?? 0) + 1);
assert.ok([...per.values()].every((n) => n <= 2));

// Resolve links: exact, without extension, name only, tail
assert.equal(fixLink('Prozesse/Retouren.md', files), 'Prozesse/Retouren.md');
assert.equal(fixLink('Prozesse/Retouren', files), 'Prozesse/Retouren.md');
assert.equal(fixLink('retouren', files), 'Prozesse/Retouren.md');
assert.equal(fixLink('./Architektur/Bestellservice.md', files), 'Architektur/Bestellservice.md');
assert.equal(fixLink('#/Architektur/Bestellservice.md', files), 'Architektur/Bestellservice.md');
assert.equal(fixLink('Gibtsnicht.md', files), null);
assert.equal(fixLink('https://example.org', files), null);

// Render an answer
const out = renderAnswer('Siehe [Retouren](Retouren) und [X](Nix.md) und [Web](https://example.org). <b>kein HTML</b>', files);
assert.ok(out.includes('data-sd-link="Prozesse/Retouren.md"'), out);
assert.ok(out.includes('data-broken="1"'), out);
assert.ok(out.includes('target="_blank"'), out);
assert.ok(out.includes('&lt;b&gt;'), out);
// The title of a broken link follows the UI language
assert.ok(out.includes('title="Page not found: Nix.md"'), out);
setLocale('de');
assert.ok(renderAnswer('[X](Nix.md)', files).includes('title="Seite nicht gefunden: Nix.md"')); // i18n-ok
setLocale('en');

// Remove thinking blocks, also incomplete ones while streaming
assert.equal(stripThinking('<think>hm</think>\n\nAntwort'), 'Antwort');
assert.equal(stripThinking('<think>noch am Denken'), '');

console.log('ai ok');

// ---------------------------------------------------------------------------------------------
// Outline, sections, targeted changes, diff
import { outline, formatOutline, findSection, numbered, applyEdit, diffLines, hunks, diffStats, EditError } from '../src/ai/doc';

const page = [
  '# Retouren',            // 1
  '',                      // 2
  'Einleitung.',           // 3
  '',                      // 4
  '## Ablauf',             // 5
  'Schritt eins.',         // 6
  '',                      // 7
  '### Prüfung',           // 8
  'Ware prüfen.',          // 9
  '',                      // 10
  '```',                   // 11
  '# kein Titel',          // 12
  '```',                   // 13
  '',                      // 14
  '## Zuständigkeit',      // 15
  'Service-Team.',         // 16
  '',                      // 17
].join('\n');

const hs = outline(page);
assert.deepEqual(hs.map((h) => [h.path, h.line, h.end]), [
  ['Retouren', 1, 16], ['Retouren > Ablauf', 5, 13], ['Retouren > Ablauf > Prüfung', 8, 13], ['Retouren > Zuständigkeit', 15, 16],
]);
assert.ok(formatOutline(page).includes('    - ### Prüfung  (lines 8–13)'), formatOutline(page));
assert.equal(findSection(page, 'Prüfung').line, 8);
assert.equal(findSection(page, 'ablauf > prüfung').line, 8);
assert.equal(findSection(page, '## Zuständigkeit').line, 15);
assert.throws(() => findSection(page, 'Gibtsnicht'), /not found.*Retouren > Ablauf/);
assert.throws(() => findSection('# A\n## X\n# B\n## X', 'X'), /ambiguous/);
assert.equal(numbered(page, 15, 16), '15| ## Zuständigkeit\n16| Service-Team.');
// Front matter does not count as a heading
assert.equal(outline('---\ntitle: x\n---\n# A').length, 1);

// replace: exactly one place, line numbers are tolerated, errors explain themselves
assert.equal(applyEdit(page, { kind: 'replace', old: 'Service-Team.', new: 'Kundenservice.' }).split('\n')[15], 'Kundenservice.');
assert.equal(applyEdit(page, { kind: 'replace', old: '16| Service-Team.', new: 'X' }).split('\n')[15], 'X');
assert.throws(() => applyEdit(page, { kind: 'replace', old: 'gibtsnicht', new: 'x' }), EditError);
assert.throws(() => applyEdit('a b a', { kind: 'replace', old: 'a', new: 'x' }), /2 times/);
// replace_section replaces including subsections and leaves the rest
const rs = applyEdit(page, { kind: 'replace_section', section: 'Ablauf', content: '## Ablauf\nNeu.\n' });
assert.deepEqual(rs.split('\n').slice(3, 8), ['', '## Ablauf', 'Neu.', '', '## Zuständigkeit']);
// insert at the end of a section and at the start (below the heading), separated by blank lines
const ie = applyEdit(page, { kind: 'insert', section: 'Zuständigkeit', position: 'end', text: 'Ergänzung.' });
assert.deepEqual(ie.split('\n').slice(14), ['## Zuständigkeit', 'Service-Team.', '', 'Ergänzung.', '']);
const is = applyEdit(page, { kind: 'insert', section: 'Ablauf', position: 'start', text: 'Vorweg.' });
assert.deepEqual(is.split('\n').slice(4, 8), ['## Ablauf', '', 'Vorweg.', '']);
const ip = applyEdit('# A\nText\n', { kind: 'insert', position: 'end', text: '## B' });
assert.equal(ip, '# A\nText\n\n## B\n');

// Diff: only changed lines, line numbers are right
const before = 'a\nb\nc\nd\ne\nf\ng\nh';
const after = 'a\nb\nC\nd\ne\nf\ng\nh\ni';
const dl = diffLines(before, after);
assert.deepEqual(diffStats(dl), { added: 2, removed: 1 });
const hk = hunks(dl, 1);
assert.equal(hk.length, 2);
assert.deepEqual(hk[0].lines.map((l) => l.type + l.text), [' b', '-c', '+C', ' d']);
assert.deepEqual(hk[1].lines.map((l) => `${l.type}${l.text}${l.newNo}`), [' h8', '+i9']);
assert.deepEqual(diffStats(diffLines('', 'x\ny')), { added: 2, removed: 0 });
assert.equal(hunks(diffLines('x', 'x')).length, 0);

// Search returns line numbers
const retHit = idx.search('Zuständigkeit Service-Team')[0];
const retText = docs.find((d) => d.path === retHit.path)!.text.split('\n');
assert.ok(retText[retHit.line - 1].includes('Zuständigkeit'), `line ${retHit.line}: ${retText[retHit.line - 1]}`);

console.log('doc ok');
