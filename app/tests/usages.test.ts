// Finding usages of a diagram type (core/usages.ts): code blocks and inline code do not count.
import assert from 'node:assert/strict';
import { findUsages, maskCode, usageContext } from '../src/core/usages';

const text = [
  '# Page',                          // 1
  '',
  'This is how to write `<erd>`.',   // 3: inline code, does not count
  '',
  '## Data model',                   // 5
  '',
  '<erd direction="lr">',            // 7
  '  Kunde --< Bestellung',
  '</erd>',
  '',
  '```html',                          // 11: code block, does not count
  '<erd>',
  '  A -- B',
  '</erd>',
  '```',
  '',
  '<card title="x">',                 // 17
  '  <sd-erd>',                       // 18: nested, with prefix
  '    X -- Y',
  '  </sd-erd>',
  '</card>',
  '<erdiagram></erdiagram>',          // 22: another name, does not count
].join('\n');

const u = findUsages('a.md', text, ['erd', 'sd-erd']);
assert.deepEqual(u.map((x) => x.line), [7, 18]);
assert.equal(u[0].attrs.find((a) => a.name === 'direction')?.value, 'lr');
assert.equal(text.slice(u[0].start, u[0].end), '<erd direction="lr">\n  Kunde --< Bestellung\n</erd>');
assert.ok(text.slice(u[0].innerStart, u[0].innerEnd).includes('Kunde --< Bestellung'));
assert.equal(usageContext(text, u[0]), 'Data model');
assert.equal(maskCode(text).length, text.length, 'masking does not change positions');
assert.equal(maskCode(text).split('\n').length, text.split('\n').length);

// An open code block up to the end of the file does not count; without a heading the first line is the context
assert.equal(findUsages('b.md', '~~~\n<erd>\n</erd>\n', ['erd']).length, 0);
const v = findUsages('c.viz', '<erd>\n  Kunde -- Adresse\n</erd>\n', ['erd']);
assert.equal(usageContext('<erd>\n  Kunde -- Adresse\n</erd>\n', v[0]), 'Kunde -- Adresse');
assert.deepEqual(findUsages('d.md', text, []), []);

console.log('usages: ok');
