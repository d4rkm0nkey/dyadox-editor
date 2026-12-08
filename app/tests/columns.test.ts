// <columns> with <column> parts (src/plugins/basic.ts): every <column> is one column with Markdown of its own
import assert from 'node:assert/strict';
import { columnParts } from '../src/plugins/basic';

const slices = (raw: string) => columnParts(raw).map((p) => raw.slice(p.start, p.end));

// Without <column>: no parts, every element is a column as before
assert.deepEqual(columnParts('<card>a</card>\n<card>b</card>'), []);

// Two columns: text with several paragraphs, and a diagram
{
  const raw = '<column>\n\nOne.\n\nTwo.\n\n</column>\n<column>\n\n<flow>\n  A -> B\n</flow>\n\n</column>\n';
  assert.deepEqual(slices(raw), ['\n\nOne.\n\nTwo.\n\n', '\n\n<flow>\n  A -> B\n</flow>\n\n']);
}

// Nested <columns> in a column stay inside it; an empty <column/> is an empty column
{
  const raw = '<column>\n<columns><column>x</column><column>y</column></columns>\n</column>\n<column/>';
  assert.deepEqual(slices(raw), ['\n<columns><column>x</column><column>y</column></columns>\n', '']);
}

console.log('columns: ok');
