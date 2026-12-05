import assert from 'node:assert/strict';
import { readOrder, writeOrder, shiftOrder } from '../src/core/order';

// Reading
assert.equal(readOrder('# Titel'), null);
assert.equal(readOrder('---\ntitle: X\n---\n'), null);
assert.deepEqual(readOrder('---\norder: [A, B, C]\n---\n'), ['A', 'B', 'C']);
assert.deepEqual(readOrder(`---\norder: ["A, with comma", 'B', C]\n---\n`), ['A, with comma', 'B', 'C']);
assert.deepEqual(readOrder('---\norder: []\n---\n'), []);

// Writing: without front matter, with front matter without/with order
assert.equal(writeOrder('# T\n', ['A', 'B']), '---\norder: [A, B]\n---\n\n# T\n');
assert.equal(writeOrder('---\ntitle: X\n---\n# T\n', ['A']), '---\ntitle: X\norder: [A]\n---\n# T\n');
assert.equal(writeOrder('---\norder: [A, B]\ntitle: X\n---\n# T\n', ['B', 'A']), '---\norder: [B, A]\ntitle: X\n---\n# T\n');

// Round trip with special characters
const names = ['Über uns', 'A, B', 'He says "hi"', "It's", '[x]']; // i18n-ok: non-ASCII name
assert.deepEqual(readOrder(writeOrder('', names)), names);

// Moving
assert.deepEqual(shiftOrder(['A', 'B', 'C'], 'B', -1, null), ['B', 'A', 'C']);
assert.deepEqual(shiftOrder(['A', 'B', 'C'], 'B', 1, null), ['A', 'C', 'B']);
assert.equal(shiftOrder(['A', 'B'], 'A', -1, null), null);
assert.equal(shiftOrder(['A', 'B'], 'B', 1, null), null);
assert.deepEqual(shiftOrder(['A', 'B'], 'A', 1, ['Diagram', 'A', 'B']), ['B', 'A', 'Diagram']);

console.log('order ok');
