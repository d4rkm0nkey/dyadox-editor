// Text files of the person's computer (local/textFormat.ts): what is read and written back unchanged gives the same
// bytes, a changed line changes only itself, and what cannot be written back exactly opens for reading only.
import assert from 'node:assert/strict';
import { contentVersion, decodeText, encodeText } from '../local/textFormat';

const utf8 = (s: string) => new TextEncoder().encode(s);
const utf16 = (s: string, big = false) => {
  const b = new Uint8Array(Buffer.from(s, 'utf16le'));
  if (big) for (let i = 0; i < b.length; i += 2) [b[i], b[i + 1]] = [b[i + 1], b[i]];
  return b;
};

for (const s of ['', 'x', '\n', '# A\n\nText.\n', '# A\r\n\r\nText.\r\n', 'no end\r\nhere', 'old\rMac\r', '\ufeff# Mark\r\nÄöü 😀\r\n', '\ufeff', '\ufeff\ufefftwo marks\n', 'line\u2028separator\n']) {
  const bytes = utf8(s);
  const d = decodeText(bytes);
  assert.equal(d.editable, true, JSON.stringify(s));
  assert.ok(!d.text.includes('\r'), 'the editor sees only \\n');
  assert.deepEqual(encodeText(d.text, d.format), bytes, `same bytes: ${JSON.stringify(s)}`);
}

const win = decodeText(utf8('\ufeffa\r\nb\r\nc\r\n'));
assert.deepEqual(win, { text: 'a\nb\nc\n', format: { bom: true, eol: '\r\n' }, editable: true });
assert.deepEqual(encodeText(win.text.replace('b', 'b\nnew'), win.format), utf8('\ufeffa\r\nb\r\nnew\r\nc\r\n'), 'only the change');
assert.deepEqual(encodeText('a\r\nb\n', { bom: false, eol: '\r\n' }), utf8('a\r\nb\r\n'), 'pasted \\r\\n does not double');

const reason = (b: Uint8Array) => { const d = decodeText(b); return [d.reason, d.text]; };
assert.deepEqual(reason(utf8('a\r\nb\nc')), ['mixed-eol', 'a\nb\nc']);
assert.deepEqual(reason(utf8('a\r\n\rb')), ['mixed-eol', 'a\n\nb']);
assert.deepEqual(reason(utf16('\ufeffHi\r\nÄ')), ['utf-16', 'Hi\nÄ']);
assert.deepEqual(reason(utf16('\ufeffHi Ä', true)), ['utf-16', 'Hi Ä']);
assert.deepEqual(reason(utf16('# Without a mark\n')), ['utf-16', '# Without a mark\n']);
assert.deepEqual(reason(utf16('# Without a mark\n', true)), ['utf-16', '# Without a mark\n']);
assert.deepEqual(reason(new Uint8Array([0x67, 0x72, 0xfc, 0x6e])), ['encoding', 'gr\ufffdn'], 'Windows-1252');
assert.deepEqual(reason(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48])), ['binary', '']);
assert.deepEqual(reason(new Uint8Array([0x61, 0, 0, 0x62])), ['binary', '']);

assert.equal(await contentVersion(utf8('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
assert.notEqual(await contentVersion(utf8('a\n')), await contentVersion(utf8('a\r\n')), 'line endings count');
console.log('textFormat: ok');
