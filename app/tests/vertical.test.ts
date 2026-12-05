import assert from 'node:assert/strict';
import { Text } from '@codemirror/state';
import { verticalTarget } from '../src/editors/vertical';

const lines = [
  '# Titel',          // 1
  '',                 // 2
  '<flow>',           // 3  block A: 3–5
  '  A -> B',         // 4
  '</flow>',          // 5
  '',                 // 6
  '## Abschnitt',     // 7
  '',                 // 8
  '<timeline>',       // 9  block B: 9–11
  '  X: Jan',         // 10
  '</timeline>',      // 11
  '',                 // 12
  'Text darunter',    // 13
];
const doc = Text.of(lines);
const L = (n: number) => doc.line(n).from;
const blocks = [{ from: L(3), to: doc.line(5).to }, { from: L(9), to: doc.line(11).to }];
const lineOf = (pos: number | null) => (pos === null ? null : doc.lineAt(pos).number);
// CodeMirror "misjudges": jumps all the way up or down
const up = (from: number, cm = 0) => lineOf(verticalTarget(doc, from, -1, blocks, cm));
const down = (from: number, cm = doc.length) => lineOf(verticalTarget(doc, from, 1, blocks, cm));

// The reported bug: below a diagram ↑ → exactly one line up, not over all diagrams
assert.equal(up(L(13)), 12);
assert.equal(up(L(12)), 9, 'line above belongs to block B → stop at the block');
assert.equal(up(L(9)), 8, 'from the block further up');
assert.equal(up(L(8)), 7);
assert.equal(up(L(7)), 6);
assert.equal(up(L(6)), 3, 'Block A');
assert.equal(up(L(3)), 2);
// ↓
assert.equal(down(L(1)), 2);
assert.equal(down(L(2)), 3, 'stop at block A');
assert.equal(down(L(3)), 6, 'from the block to past the block');
assert.equal(down(L(8)), 9);
assert.equal(down(L(9)), 12);
// Column is kept
assert.equal(verticalTarget(doc, L(13) + 4, -1, blocks, 0), L(12));
assert.equal(verticalTarget(doc, L(8 - 1) + 5, 1, blocks, doc.length), L(8));
// A plausible target from CodeMirror (e.g. wrapped line) is taken
assert.equal(verticalTarget(doc, L(13) + 3, -1, blocks, L(13) + 1), L(13) + 1);
// Edges
assert.equal(up(L(1)), null);
assert.equal(down(L(13)), null);

console.log('vertical: ok');
