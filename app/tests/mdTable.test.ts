// GFM tables as text (core/mdTable.ts): cells of a row, display width, padding and aligning the pipes.
import assert from 'node:assert/strict';
import { splitRow, textWidth, tablePads, alignTable } from '../src/core/mdTable';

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

console.log('mdTable: ok');
