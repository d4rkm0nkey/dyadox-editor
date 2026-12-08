import assert from 'node:assert/strict';
import { parseStoryMap, parseKanban, parseJourney, parseMatrix, parseDecisions, parseCond, NO_RELEASE, rowTone, moveStory, moveKanbanCard, setMatrixValues } from '../src/plugins/grid/model';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang, parseNumber } from '../src/core/i18n/docLang';
import { placeLabels, riskLevel } from '../src/plugins/grid/grid';

// The German part is the proof that existing German docs keep working (German messages and labels).
setLocale('de');
setDocLang('de');

// Story map: three levels, releases from kinds in order of appearance, status does not count as release
const sm = parseStoryMap(`
Finden:
  Suchen
    Volltextsuche [mvp]
    Filter [r2, risiko]
  Stöbern
    Kategorien [mvp, fertig]
Kaufen:
  Bezahlen
    PayPal [r2]
    Rechnung
`);
assert.deepEqual(sm.errors, []);
assert.deepEqual(sm.activities.map((a) => a.steps.map((s) => s.name)), [['Suchen', 'Stöbern'], ['Bezahlen']]);
assert.deepEqual(sm.releases.map((r) => r.key), ['mvp', 'r2', NO_RELEASE]);
assert.equal(sm.releases[0].label, 'Mvp');
assert.equal(sm.activities[0].steps[0].stories[1].release, 'r2');
// releases="…" sets order and labels
const sm2 = parseStoryMap('A:\n  S\n    x [r2]\n    y [mvp]', { releases: 'mvp=Erste Version, r2=Später' });
assert.deepEqual(sm2.releases, [{ key: 'mvp', label: 'Erste Version' }, { key: 'r2', label: 'Später' }]);
assert.match(parseStoryMap('  nur eingerückt\nA:').errors[0]?.message ?? '', /Aktivität/);
// Dragging a story: another release swaps its release tag, another step moves the line behind that step's stories
const smText = 'Finden:\n  Suchen\n    Volltextsuche [mvp]\n    Filter [r2, risiko]: später\n  Stöbern\n    Kategorien [mvp, fertig]\nKaufen:\n  Bezahlen';
assert.equal(moveStory(smText, {}, 3, 1, 'mvp'), smText.replace('Filter [r2, risiko]', 'Filter [mvp, risiko]'));
assert.equal(moveStory(smText, {}, 2, 1, NO_RELEASE), smText.replace('Volltextsuche [mvp]', 'Volltextsuche'));
assert.equal(moveStory(smText, {}, 2, 7, 'r2'), 'Finden:\n  Suchen\n    Filter [r2, risiko]: später\n  Stöbern\n    Kategorien [mvp, fertig]\nKaufen:\n  Bezahlen\n    Volltextsuche [r2]');
assert.equal(moveStory(smText, {}, 5, 1, NO_RELEASE), 'Finden:\n  Suchen\n    Volltextsuche [mvp]\n    Filter [r2, risiko]: später\n    Kategorien [fertig]\n  Stöbern\nKaufen:\n  Bezahlen');

// Kanban: the status tag is the column (moving a card changes one tag in one line), @name the assignees,
// columns="…" sets order and empty columns, cards without a known status go to the first column
const kb = parseKanban('Plan [offen]\nTests [in-arbeit, risiko] @anna @ben: wartet\nSo @carl\nMail an a@b.de [fertig]', { columns: 'offen=Offen, in-arbeit=In Arbeit, review=Review, fertig=Fertig' });
assert.deepEqual(kb.map((c) => [c.label, c.cards.map((k) => k.name)]), [['Offen', ['Plan', 'So']], ['In Arbeit', ['Tests']], ['Review', []], ['Fertig', ['Mail an a@b.de']]]);
assert.deepEqual(kb[1].cards[0], { name: 'Tests', desc: 'wartet', tags: ['in-arbeit', 'risiko'], who: ['anna', 'ben'], column: 'in-arbeit', line: 1 });
assert.deepEqual(parseKanban('a [doing]\nb [todo]\nc').map((c) => [c.key, c.cards.map((k) => k.name)]), [['doing', ['a', 'c']], ['todo', ['b']]]);
// Dragging a card changes only its status tag; a card without one gets it in front
const cols = { columns: 'offen, in-arbeit, fertig' };
assert.equal(moveKanbanCard('Plan [offen]\nTests [in-arbeit, risiko] @anna: wartet', cols, 1, 'fertig'), 'Plan [offen]\nTests [fertig, risiko] @anna: wartet');
assert.equal(moveKanbanCard('So @carl: x', cols, 0, 'in-arbeit'), 'So @carl [in-arbeit]: x');
assert.equal(moveKanbanCard('Neu [idee]', cols, 0, 'fertig'), 'Neu [fertig, idee]');

// Journey: rows in order, number row detected, tone from the row name
const j = parseJourney(`
Entdecken:
  Tun: sieht Werbung
  Schmerz: zu viele Varianten
  Stimmung: 3
Bestellen: im Shop
  Tun: legt in den Warenkorb
  Stimmung: 1
  Chance: Größenberater
`);
assert.deepEqual(j.errors, []);
assert.deepEqual(j.rows.map((r) => [r.name, r.numeric, r.tone]), [['Tun', false, 'neutral'], ['Schmerz', false, 'bad'], ['Stimmung', true, 'neutral'], ['Chance', false, 'good']]);
assert.equal(j.phases[1].desc, 'im Shop');

// Matrix: two values, note, kinds, range
const m = parseMatrix('Größenberater: 3, 8 – schnell gebaut\nFoto-Upload [r2]: 6; 7\nKaputt: 4\nZu groß: 12, 1', { max: '10' });
assert.deepEqual(m.items.map((i) => [i.name, i.x, i.y]), [['Größenberater', 3, 8], ['Foto-Upload', 6, 7], ['Zu groß', 10, 1]]);
assert.equal(m.items[0].note, 'schnell gebaut');
assert.deepEqual(m.items[1].tags, ['r2']);
assert.equal(m.errors.length, 2);
assert.equal(parseMatrix('Halb: 2,5; 7,5').items[0].x, 2.5);
// Dragging a point writes the two numbers in the document language, separator, note and kind stay
assert.equal(setMatrixValues('A: 1\nB [r2]: 3, 8 – schnell [x]', 1, 4.5, 10), 'A: 1\nB [r2]: 4,5, 10 – schnell [x]');
assert.equal(setMatrixValues('Halb: 2,5; 7,5', 0, 3, 0), 'Halb: 3; 0');
// Risk matrix: values are rounded to five levels; the former scale 0–10 counts two points per level
assert.deepEqual([1, 2.4, 2.6, 5].map((v) => riskLevel(v, 5)), [1, 2, 3, 5]);
assert.deepEqual([0, 2, 3, 6, 8, 9, 10].map((v) => riskLevel(v, 10)), [1, 1, 2, 3, 4, 5, 5]);
assert.equal(parseMatrix('Zu groß: 6, 1', { max: '5' }).errors.length, 1);
// Labels of close points and of points on the border do not overlap each other or the points and stay inside the area
const area = { x: 0, y: 0, w: 300, h: 200 };
const near = [{ x: 60, y: 100, w: 120 }, { x: 60, y: 106, w: 110 }, { x: 64, y: 110, w: 90 }, { x: 300, y: 0, w: 100 }];
const dots = near.map((p) => ({ x: p.x - 9, y: p.y - 9, w: 18, h: 18 }));
const labels = placeLabels(near, area, [...dots]);
const apart = (a: typeof area, b: typeof area) => a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h;
labels.forEach((b, i) => {
  assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 300 && b.y + b.h <= 200, `inside: ${JSON.stringify(b)}`);
  for (const o of [...dots, ...labels.slice(i + 1)]) assert.ok(apart(b, o), `${JSON.stringify(b)} overlaps ${JSON.stringify(o)}`);
});

// Conditions
assert.deepEqual(parseCond('< 50', true), { kind: 'range', lo: -Infinity, loInc: false, hi: 50, hiInc: false });
assert.deepEqual(parseCond('50..100 €', true), { kind: 'range', lo: 50, loInc: true, hi: 100, hiInc: true });
assert.deepEqual(parseCond('nicht Neu', false), { kind: 'set', values: ['Neu'], negate: true });
assert.deepEqual(parseCond('Neu, Stamm', false), { kind: 'set', values: ['Neu', 'Stamm'], negate: false });
assert.equal(parseCond('-', true)!.kind, 'any');

// Decision table: complete and without overlaps
const ok = parseDecisions(`
| Kundentyp | Betrag | → Versand | → Rabatt |
|---|---|---|---|
| Neu   | < 50  | Standard | 0 % |
| Neu   | >= 50 | Gratis   | 5 % |
| Stamm | -     | Gratis   | 10 % |
`);
assert.deepEqual(ok.errors, []);
assert.deepEqual(ok.inputs, ['Kundentyp', 'Betrag']);
assert.deepEqual(ok.outputs, ['Versand', 'Rabatt']);
assert.deepEqual(ok.numeric, [false, true]);
assert.equal(ok.rules.length, 3);
assert.deepEqual(ok.findings, []);

// Gap (exactly 50 is missing) and contradiction (regular customers from 100 twice)
const bad = parseDecisions(`
| Kundentyp | Betrag | → Versand |
| Neu   | < 50   | Standard |
| Neu   | > 50   | Gratis   |
| Stamm | -      | Gratis   |
| Stamm | >= 100 | Express  |
`);
assert.deepEqual(bad.errors, []);
const kinds = bad.findings.map((f) => f.kind).sort();
assert.deepEqual(kinds, ['conflict', 'gap']);
assert.match(bad.findings.find((f) => f.kind === 'gap')!.message, /Kundentyp = Neu, Betrag = 50/);
assert.deepEqual(bad.findings.find((f) => f.kind === 'conflict')!.rules, [3, 4]);
// policy="first": overlaps are intended, gaps still count
assert.deepEqual(parseDecisions(bad.rules.length ? `| K | B | → V |\n| Stamm | - | Gratis |\n| Stamm | >= 100 | Express |` : '', { policy: 'first' }).findings, []);
// "not X" needs a rule for other values
const neg = parseDecisions('| Land | → Zoll |\n| DE | nein |\n| nicht DE, AT | ja |');
assert.deepEqual(neg.findings.map((f) => f.kind), ['gap']);
assert.match(neg.findings[0].message, /Land = AT/);
// Syntax errors with line
const syn = parseDecisions('| A | → B |\n| x | y | z |');
assert.equal(syn.errors[0].line, 1);
assert.match(parseDecisions('| A | B |\n| x | y |').errors[0].message, /Ergebnis-Spalte/);
assert.match(parseDecisions('| Betrag | → X |\n| < 5 | a |\n| 9..3 | b |').errors[0].message, /keine gültige Bedingung/);

assert.equal(sm.releases.at(-1)!.label, 'Ohne Release'); // i18n-ok

// --- English canonical forms and mixed blocks ---------------------------------------------------
setLocale('en');
setDocLang('en');

const smEn = parseStoryMap('Find:\n  Search\n    Full text [mvp, done]\n    Filter [r2, in-progress]\n    Sort [risk]\n    Mixed [r2, fertig]'); // i18n-ok
assert.deepEqual(smEn.errors, []);
assert.deepEqual(smEn.releases.map((r) => r.key), ['mvp', 'r2', NO_RELEASE], 'status in any language is no release');
assert.equal(smEn.releases.at(-1)!.label, 'No release');
assert.match(parseStoryMap('  only indented\nA:').errors[0]?.message ?? '', /First an activity/);

assert.deepEqual(['Pain', 'Pain points', 'Problem', 'Opportunity', 'Opportunities', 'Ideas', 'Schmerz', 'Chance', 'Idee', 'Do', 'Mood'].map(rowTone), // i18n-ok
  ['bad', 'bad', 'bad', 'good', 'good', 'good', 'bad', 'good', 'good', 'neutral', 'neutral']);
const jEn = parseJourney('Discover:\n  Do: sees ads\n  Pain: too many\n  Mood: 3\nOrder:\n  Opportunity: size advisor\n  Mood: 4');
assert.deepEqual(jEn.rows.map((r) => [r.name, r.numeric, r.tone]), [['Do', false, 'neutral'], ['Pain', false, 'bad'], ['Mood', true, 'neutral'], ['Opportunity', false, 'good']]);

assert.equal(parseCond('any', false)!.kind, 'any');
assert.equal(parseCond('egal', true)!.kind, 'any'); // i18n-ok
assert.deepEqual(parseCond('not DE', false), { kind: 'set', values: ['DE'], negate: true });
assert.deepEqual(parseCond('DE or AT', false), { kind: 'set', values: ['DE', 'AT'], negate: false });
assert.deepEqual(parseCond('DE oder AT', false), { kind: 'set', values: ['DE', 'AT'], negate: false }); // i18n-ok
assert.deepEqual(parseCond('50 to 100', true), { kind: 'range', lo: 50, loInc: true, hi: 100, hiInc: true });
assert.deepEqual(parseCond('50 bis 100', true), { kind: 'range', lo: 50, loInc: true, hi: 100, hiInc: true }); // i18n-ok
const mixed = parseDecisions('| Amount | → X |\n| 0 to 49 | a |\n| 50 bis 100 | b |\n| any | c |', { policy: 'first' }); // i18n-ok
assert.deepEqual(mixed.errors, []);
assert.deepEqual(mixed.numeric, [true]);
const gapEn = parseDecisions('| Land | → Duty |\n| DE | no |\n| not DE, AT | yes |');
assert.match(gapEn.findings[0].message, /^No rule for: Land = AT\.$/);
assert.match(parseDecisions('| A | B |\n| x | y |').errors[0].message, /No result column/);
const conflictEn = parseDecisions('| K | B | → V |\n| S | - | free |\n| S | >= 100 | express |\n| T | - | x |');
assert.match(conflictEn.findings.find((f) => f.kind === 'conflict')!.message, /^Rules 1 and 2 contradict each other/);
// numbers in messages follow the document language
const between = parseDecisions('| B | → V |\n| < 1000 | a |\n| > 2000 | b |');
assert.match(between.findings.map((f) => f.message).join(' '), /B between 1,000 and 2,000/);
setDocLang('de');
assert.match(parseDecisions('| B | → V |\n| < 1000 | a |\n| > 2000 | b |').findings.map((f) => f.message).join(' '), /B between 1\.000 and 2\.000/);
setDocLang('en');

// numbers in German and English notation
assert.deepEqual(['1.234', '2,5', '1.234,5', '1,234.5', '2.5', '1.234.567', '-12', '−3', '50 %', '0,75', 'x', '1,2,3'].map(parseNumber),
  [1234, 2.5, 1234.5, 1234.5, 2.5, 1234567, -12, -3, 50, 0.75, null, null]);
assert.equal(parseNumber('1,234'), 1234, 'three digits after a single comma: thousands outside German documents');
setDocLang('de');
assert.equal(parseNumber('1,234'), 1.234, 'decimal comma in German documents');
assert.equal(parseNumber('1.240'), 1240);
setDocLang('en');
assert.equal(parseMatrix('Item: 2.5, 7.5').items[0].x, 2.5);

console.log('grid: ok');
