import assert from 'node:assert/strict';
import { taskBoxAfter, toggleChange, taskPrefix } from '../src/core/tasks';

const apply = (text: string, c: { from: number; to: number; insert: string }) => text.slice(0, c.from) + c.insert + text.slice(c.to);

// Recognize the box after the list marker (list marker "-" ends at position 1)
const open = '- [ ] Buy milk';
const box = taskBoxAfter(open.slice(1), 1)!;
assert.deepEqual(box, { open: 2, end: 5, checked: false });
assert.equal(apply(open, toggleChange(box)), '- [x] Buy milk');

const done = '  - [X] Done';
const b2 = taskBoxAfter(done.slice(3), 3)!;
assert.equal(b2.checked, true);
assert.equal(apply(done, toggleChange(b2)), '  - [ ] Done');

assert.ok(taskBoxAfter(' [ ]', 0), 'an empty item is a task too');
assert.equal(taskBoxAfter(' [x]Text', 0), null, 'no task without a space');
assert.equal(taskBoxAfter(' [Link](x.md)', 0), null);
assert.equal(taskBoxAfter(' Text [ ]', 0), null);
assert.equal(taskBoxAfter('[ ] without space', 0), null);

// Rendered Markdown
assert.deepEqual(taskPrefix('[ ] Text'), { checked: false, length: 4 });
assert.deepEqual(taskPrefix('[x] Text'), { checked: true, length: 4 });
assert.deepEqual(taskPrefix('[ ]'), { checked: false, length: 3 });
assert.equal(taskPrefix('[ab] Text'), null);

console.log('tasks: ok');
