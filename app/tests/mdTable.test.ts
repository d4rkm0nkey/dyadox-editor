// GFM tables as text (core/mdTable.ts): cells of a row, display width, padding and aligning the pipes, editing steps.
import assert from 'node:assert/strict';
import { splitRow, textWidth, tablePads, alignTable, cellText, setCell, insertRow, deleteRow, moveRow, insertColumn, deleteColumn, moveColumn, type Change } from '../src/core/mdTable';

const cells = (line: string) => splitRow(line).map((c) => line.slice(c.from, c.to));
assert.deepEqual(cells('| a | b |'), [' a ', ' b ']);
assert.deepEqual(cells('a | b'), ['a ', ' b']);
assert.deepEqual(cells('  |x|| `a\\|b` |  '), ['x', '', ' `a\\|b` '], 'an escaped pipe stays in its cell');
assert.deepEqual(cells('|---|:-:|'), ['---', ':-:']);

assert.equal(textWidth('Grüße'), 5);
assert.equal(textWidth('Grüße'), 5, 'a combining accent takes no column');
assert.equal(textWidth('ok 👍'), 5);
assert.equal(textWidth('漢字'), 4);
assert.equal(textWidth('👩‍💻'), 2, 'one emoji sequence');

// Padding for the display: the pipes line up, the text stays as it is
const rows = ['| Name | Ort |', '|---|:-:|', '| Jürgen | 👍 |'];
const padded = rows.map((r, i) => {
  let s = r;
  for (const p of tablePads(rows).filter((p) => p.row === i).reverse()) s = s.slice(0, p.at) + p.text + s.slice(p.at);
  return s;
});
assert.deepEqual(padded, ['| Name   | Ort |', '|--------|:---:|', '| Jürgen | 👍  |']);
assert.deepEqual(tablePads(['| a | b |', '| --- | --- |']), [{ row: 0, at: 4, text: '  ' }, { row: 0, at: 8, text: '  ' }]);

// Aligning writes the padding into the text, keeps the alignment colons, the indentation and escaped pipes
assert.equal(alignTable('| Name | Ort |\n|---|:-:|\n| Jürgen | 👍 |\n| x\\|y |'), [
  '| Name   | Ort |',
  '| ------ | :-: |',
  '| Jürgen | 👍  |',
  '| x\\|y   |     |',
].join('\n'));
assert.equal(alignTable('  a | b\n  --|--:\n  1 | 22'), ['  | a   | b   |', '  | --- | --: |', '  | 1   | 22  |'].join('\n'));
const aligned = '| a   | b   |\n| --- | --- |';
assert.equal(alignTable(aligned), aligned, 'an aligned table stays as it is');

// Editing a drawn table: each step is a small change of the text
const apply = (text: string, changes: Change[]) => [...changes].sort((a, b) => b.from - a.from).reduce((s, c) => s.slice(0, c.from) + c.insert + s.slice(c.to), text);
const T = '| Name | Ort |\n|---|:-:|\n| Anna | Köln |\n| Ben | Bonn |';
const lines = (...l: string[]) => l.join('\n');

assert.equal(cellText(T, 2, 1), 'Köln');
assert.equal(cellText('| a\\|b |\n|---|', 0, 0), 'a|b', 'an escaped pipe reads as a pipe');
assert.equal(cellText(T, 3, 5), '');
assert.deepEqual(setCell(T, 2, 1, 'Berlin'), [{ from: T.indexOf('Köln'), to: T.indexOf('Köln') + 4, insert: 'Berlin' }], 'only the cell text changes');
assert.equal(apply(T, setCell(T, 0, 0, 'a | b')), T.replace('Name', 'a \\| b'), 'a pipe is escaped');
assert.equal(apply('|a||\n|-|-|', setCell('|a||\n|-|-|', 0, 1, 'x')), '|a| x |\n|-|-|', 'an empty cell gets spaces');
assert.equal(apply('| a | b |', setCell('| a | b |', 0, 1, '')), '| a |  |');
assert.deepEqual(setCell('| a |  |', 0, 1, ''), [], 'nothing changed');
assert.equal(apply('| a | b |\n|--|--|\n| 1 |', setCell('| a | b |\n|--|--|\n| 1 |', 2, 1, 'x')), '| a | b |\n|--|--|\n| 1 | x |', 'a missing cell is added');
assert.equal(apply('a | b\n--|--\n1', setCell('a | b\n--|--\n1', 2, 1, 'x')), 'a | b\n--|--\n1 | x |');

// Rows: as wide as the delimiter row, the header and the delimiter row stay
assert.equal(apply(T, insertRow(T, 3)), lines('| Name | Ort |', '|---|:-:|', '| Anna | Köln |', '|   |   |', '| Ben | Bonn |'));
assert.equal(apply(T, insertRow(T, 4)), T + '\n|   |   |');
const A = '| a   | b   |\n| --- | --- |\n| 1   | 2   |';
assert.equal(apply(A, insertRow(A, 2)), lines('| a   | b   |', '| --- | --- |', '|     |     |', '| 1   | 2   |'), 'an aligned table stays aligned');
assert.equal(apply(T, deleteRow(T, 2)), lines('| Name | Ort |', '|---|:-:|', '| Ben | Bonn |'));
assert.equal(apply(T, deleteRow(T, 3)), lines('| Name | Ort |', '|---|:-:|', '| Anna | Köln |'));
assert.equal(apply(T, moveRow(T, 3, -1)), lines('| Name | Ort |', '|---|:-:|', '| Ben | Bonn |', '| Anna | Köln |'));
assert.equal(apply(T, moveRow(T, 2, 1)), apply(T, moveRow(T, 3, -1)));

// Columns: in every row, the alignment goes along when moving
assert.equal(apply(T, insertColumn(T, 0)), lines('|     | Name | Ort |', '| --- |---|:-:|', '|     | Anna | Köln |', '|     | Ben | Bonn |'));
assert.equal(apply(T, insertColumn(T, 1)), lines('| Name |     | Ort |', '|---| --- |:-:|', '| Anna |     | Köln |', '| Ben |     | Bonn |'));
assert.equal(apply(T, insertColumn(T, 2)), lines('| Name | Ort |     |', '|---|:-:| --- |', '| Anna | Köln |     |', '| Ben | Bonn |     |'));
assert.equal(apply('a | b\n--|--', insertColumn('a | b\n--|--', 0)), '|     |a | b\n| --- |--|--');
assert.equal(apply('a | b\n--|--', insertColumn('a | b\n--|--', 2)), 'a | b |     |\n--|-- | --- |');
assert.equal(apply(T, deleteColumn(T, 0)), lines('| Ort |', '|:-:|', '| Köln |', '| Bonn |'));
assert.equal(apply(T, deleteColumn(T, 1)), lines('| Name |', '|---|', '| Anna |', '| Ben |'));
assert.equal(apply(T, moveColumn(T, 1, -1)), lines('| Ort | Name |', '|:-:|---|', '| Köln | Anna |', '| Bonn | Ben |'));
assert.equal(apply(T, moveColumn(T, 0, 1)), apply(T, moveColumn(T, 1, -1)));

console.log('mdTable: ok');
