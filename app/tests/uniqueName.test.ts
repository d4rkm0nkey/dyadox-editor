// Names of new elements, entries and lanes: the base if free, otherwise the first free "base N" from 2 on.
import assert from 'node:assert/strict';
import { uniqueName } from '../src/core/uniqueName';

const taken = (...names: string[]) => (n: string) => names.includes(n);
assert.equal(uniqueName('New', taken()), 'New', 'a free base stays as it is');
assert.equal(uniqueName('New', taken('New')), 'New 2', 'a taken base gets " 2"');
assert.equal(uniqueName('New', taken('New', 'New 2', 'New 3')), 'New 4', 'counts up to the first free number');
assert.equal(uniqueName('New', taken('New', 'New 3')), 'New 2', 'a gap is used');
assert.equal(uniqueName('New', taken('New 2')), 'New', 'only the base decides whether a number is needed');
console.log('uniqueName: ok');
