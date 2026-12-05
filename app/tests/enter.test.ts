import assert from 'node:assert/strict';
import { targetAt } from '../src/editors/enterTarget';

const isPlugin = (n: string) => n === 'c4-context';
const doc = [
  '# Retouren',                                   // 0
  '',
  'Siehe [Gutschrift](Retouren/Gutschrift.md) und [Web](https://example.org).', // i18n-ok: German test data
  '',
  '![Ablauf](Retouren/ablauf.viz)',
  '',
  '<c4-context>',
  '  A -> B',
  '</c4-context>',
  '',
  'Ende',
].join('\n');
const at = (needle: string, off = 0) => doc.indexOf(needle) + off;

assert.deepEqual(targetAt(doc, at('Gutschrift]', 2), 'Prozesse/Retouren.md', isPlugin), { kind: 'link', href: 'Retouren/Gutschrift.md' });
assert.deepEqual(targetAt(doc, at('[Web]', 1), 'Prozesse/Retouren.md', isPlugin), { kind: 'link', href: 'https://example.org' });
assert.equal(targetAt(doc, at('Siehe'), 'Prozesse/Retouren.md', isPlugin), null);
assert.deepEqual(targetAt(doc, at('![Ablauf]', 3), 'Prozesse/Retouren.md', isPlugin), { kind: 'viz', file: 'Prozesse/Retouren/ablauf.viz' });
assert.deepEqual(targetAt(doc, at('A -> B'), 'Prozesse/Retouren.md', isPlugin), { kind: 'plugin', start: at('<c4-context>') });
assert.deepEqual(targetAt(doc, at('</c4-context>', 3), 'Prozesse/Retouren.md', isPlugin), { kind: 'plugin', start: at('<c4-context>') });
assert.equal(targetAt(doc, at('Ende', 2), 'Prozesse/Retouren.md', isPlugin), null);
assert.equal(targetAt(doc, 0, 'Prozesse/Retouren.md', isPlugin), null);

console.log('enter: ok');
