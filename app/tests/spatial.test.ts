import assert from 'node:assert/strict';
import { nearest, type Box } from '../src/editors/spatial';

//   A     B
//   C  D     E
const b = (id: string, x: number, y: number): Box => ({ id, x, y, w: 100, h: 40 });
const boxes = [b('A', 0, 0), b('B', 300, 0), b('C', 0, 200), b('D', 150, 220), b('E', 450, 200)];

assert.equal(nearest(boxes, 'A', 'right'), 'B');
assert.equal(nearest(boxes, 'A', 'down'), 'C');
assert.equal(nearest(boxes, 'C', 'right'), 'D');
assert.equal(nearest(boxes, 'D', 'right'), 'E');
assert.equal(nearest(boxes, 'D', 'up'), 'A', 'up: A is closer horizontally than B');
assert.equal(nearest(boxes, 'B', 'down'), 'E');
assert.equal(nearest(boxes, 'A', 'left'), 'A', 'nothing to the left → stays');
assert.equal(nearest(boxes, undefined, 'down'), 'A', 'without selection: top left');
assert.equal(nearest([], undefined, 'down'), undefined);

console.log('spatial: ok');
