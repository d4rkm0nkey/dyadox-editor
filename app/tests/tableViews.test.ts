// Text changes of the table editing in the properties editor: bars (plugins/charts.ts) and decision table
// (plugins/grid/model.ts with the steps of core/mdTable). Only the cells concerned change; comments, indentation,
// separators and the padding of the other cells stay.
import assert from 'node:assert/strict';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';
import { setBarsCell, addBarsRow, removeLine, parseBars } from '../src/plugins/charts';
import { editDecisions, parseDecisions } from '../src/plugins/grid/model';
import { setCell, insertRow, insertColumn, deleteColumn } from '../src/core/mdTable';

setLocale('en');
setDocLang('de');

// Bars: label, value as typed (decimal comma of a German document), separator of the line, comment untouched
const bars = '\n  # orders\n  Mo: 12; 3\n  Di: 1.234,5\n';
assert.equal(setBarsCell(bars, 2, 0, 'Montag'), '\n  # orders\n  Montag: 12; 3\n  Di: 1.234,5\n');
assert.equal(setBarsCell(bars, 2, 2, '4,5'), '\n  # orders\n  Mo: 12; 4,5\n  Di: 1.234,5\n');
assert.equal(setBarsCell(bars, 3, 3, '7'), '\n  # orders\n  Mo: 12; 3\n  Di: 1.234,5, 0, 7\n', 'missing values in front become 0');
assert.equal(setBarsCell(bars, 2, 1, 'many'), bars, 'not a number: unchanged');
assert.deepEqual(parseBars(setBarsCell(bars, 3, 1, '2,5')).rows[1].values, [2.5]);
assert.equal(addBarsRow(bars, 'Neu'), '\n  # orders\n  Mo: 12; 3\n  Di: 1.234,5\n  Neu: 0\n');
assert.equal(addBarsRow('A: 1 | 2\n', 'B'), 'A: 1 | 2\nB: 0 | 0\n');
assert.equal(removeLine(bars, 2), '\n  # orders\n  Di: 1.234,5\n');

// Decision table: the table between the tag lines is changed like a Markdown table; a comment row stays
const dec = '\n  | Kunde | Betrag | → Versand |\n  |-------|--------|-----------|\n  // Stammkunden\n  | Stamm | < 50   | frei      |\n';
const tb = parseDecisions(dec);
assert.deepEqual([tb.headLine, tb.rules.map((r) => r.line)], [1, [4]]);
assert.equal(editDecisions(dec, (t) => setCell(t, 4 - tb.headLine, 1, '>= 50')), dec.replace('< 50  ', '>= 50  '));
const added = editDecisions(dec, (t) => insertColumn(t, 1), (t) => setCell(t, 0, 1, 'Land'), (t) => insertRow(t, t.split('\n').length));
assert.equal(added, '\n  | Kunde | Land | Betrag | → Versand |\n  |-------| --- |--------|-----------|\n  // Stammkunden\n  | Stamm |     | < 50   | frei      |\n  |       |     |        |           |\n');
const t2 = parseDecisions(added);
assert.deepEqual([t2.errors, t2.inputs, t2.rules.length], [[], ['Kunde', 'Land', 'Betrag'], 2], 'an empty new row is a rule, not a separator');
assert.equal(editDecisions(dec, (t) => deleteColumn(t, 0)), '\n  | Betrag | → Versand |\n  |--------|-----------|\n  // Stammkunden\n  | < 50   | frei      |\n');

console.log('tableViews: ok');
