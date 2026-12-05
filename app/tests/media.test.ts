import assert from 'node:assert/strict';
import {
  slugify, isGenericName, headingBefore, suggestPath, parseMediaTitle, parseMediaLine, mediaKind, attachmentMarkdown,
  isAttachment, formatSize, kindLabel, mediaHtml, findDuplicate, stripJpegGps, hasJpegGps, isJpeg, sha256,
} from '../src/core/media';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

// Labels are checked in German (UI and document language), English is checked further below.
setLocale('de');
setDocLang('de');

// ---------------------------------------------------------------------------------------------
// File name suggestion

assert.equal(slugify('Gutschrift & Ablauf (neu)'), 'gutschrift-ablauf-neu');
assert.equal(slugify('Größe der Übersicht für Ärzte'), 'groesse-der-uebersicht-fuer-aerzte');
assert.equal(slugify('Café Crème'), 'cafe-creme');
assert.equal(slugify('  --  '), '');
assert.ok(slugify('a'.repeat(30) + ' ' + 'b'.repeat(40)).length <= 60);
assert.equal(slugify('eins zwei drei', 9), 'eins-zwei');

assert.ok(isGenericName('image.png'));
assert.ok(isGenericName('Bildschirmfoto vom 2026-12-02 10-11-12.png'));
assert.ok(isGenericName('Screenshot 2026-12-02 at 10.11.12.png'));
assert.ok(isGenericName('IMG_1234.JPG'));
assert.ok(isGenericName('PXL_20261202_101112.jpg'));
assert.ok(isGenericName('20261202.jpg'));
assert.ok(!isGenericName('Handbuch Retoure.pdf'));
assert.ok(!isGenericName('imagefilm.mp4'));

const page = '# Retoure\n\nText\n\n## Gutschrift-Ablauf\n\n```\n## kein Titel\n```\n\nhier';
assert.equal(headingBefore(page, page.length), 'Gutschrift-Ablauf');
assert.equal(headingBefore(page, 5), 'Retoure');
assert.equal(headingBefore('Text\n# A', 2), '');
assert.equal(headingBefore(page, page.indexOf('Text')), 'Retoure');
assert.equal(headingBefore('## **Fett** und `Code` [Link](x.md)\n', 40), 'Fett und Code Link');

const taken = new Set(['Retoure/gutschrift-ablauf.png']);
const has = (p: string) => taken.has(p);
assert.equal(suggestPath({ page: 'Retoure.md', text: page, pos: page.length, name: 'image.png', taken: has }), 'Retoure/gutschrift-ablauf-2.png');
assert.equal(suggestPath({ page: 'Retoure.md', text: page, pos: page.length, name: 'image.jpeg', taken: has }), 'Retoure/gutschrift-ablauf.jpeg');
assert.equal(suggestPath({ page: 'Retoure.md', text: page, pos: page.length, name: 'Handbuch Rücknahme.PDF', taken: has }), 'Retoure/handbuch-ruecknahme.pdf');
assert.equal(suggestPath({ page: 'Archiv/Alt.md', text: 'ohne Überschrift', pos: 3, name: '', mime: 'image/png', taken: has }), 'Archiv/Alt/alt.png');

// Markdown for the inserted attachment: relative to the page, spaces encoded
assert.equal(attachmentMarkdown('Retoure.md', 'Retoure/gutschrift-ablauf.png', 'Gutschrift-Ablauf'), '![Gutschrift-Ablauf](Retoure/gutschrift-ablauf.png)');
assert.equal(attachmentMarkdown('Archiv/Alt.md', 'Archiv/Alt/a b.pdf', 'Handbuch'), '![Handbuch](Alt/a%20b.pdf)');
assert.equal(attachmentMarkdown('Retoure.md', 'Retoure/daten.xlsx', 'Daten [alt]'), '[Daten alt](Retoure/daten.xlsx)');

// ---------------------------------------------------------------------------------------------
// Width in the title

assert.deepEqual(parseMediaTitle('=400'), { width: '400px', title: '' });
assert.deepEqual(parseMediaTitle(' =400px '), { width: '400px', title: '' });
assert.deepEqual(parseMediaTitle('=50%'), { width: '50%', title: '' });
assert.deepEqual(parseMediaTitle('=150%'), { width: '100%', title: '' });
assert.deepEqual(parseMediaTitle('=400 Ablauf der Gutschrift'), { width: '400px', title: 'Ablauf der Gutschrift' });
assert.deepEqual(parseMediaTitle('Nur ein Titel'), { title: 'Nur ein Titel' });
assert.deepEqual(parseMediaTitle('=4000x'), { title: '=4000x' });
assert.deepEqual(parseMediaTitle(undefined), { title: '' });

assert.deepEqual(parseMediaLine('![Ablauf](Retoure/a.png "=400")'), { image: true, alt: 'Ablauf', href: 'Retoure/a.png', title: '=400' });
assert.deepEqual(parseMediaLine('  [Handbuch](Retoure/h.zip)  '), { image: false, alt: 'Handbuch', href: 'Retoure/h.zip', title: '' });
assert.equal(parseMediaLine('Text ![a](b.png)'), null);

assert.equal(mediaKind('a/B.PNG'), 'image');
assert.equal(mediaKind('a/h.pdf'), 'pdf');
assert.equal(mediaKind('a/k.viz'), 'viz');
assert.equal(mediaKind('a/d.docx'), 'file');

// Attachment = file in the folder of a page, no texts of the app
const files = new Set(['Retoure.md']);
assert.ok(isAttachment('Retoure/a.png', (p) => files.has(p)));
assert.ok(!isAttachment('Retoure/k.viz', (p) => files.has(p)));
assert.ok(!isAttachment('Retoure/layout.json', (p) => files.has(p)));
assert.ok(!isAttachment('Ordner/a.png', (p) => files.has(p)));
assert.ok(!isAttachment('a.png', (p) => files.has(p)));

assert.equal(formatSize(512), '512 Byte');
assert.equal(formatSize(1536), '1,5 KB');
assert.equal(formatSize(5 * 1024 * 1024), '5 MB');
assert.equal(formatSize(undefined), '');
assert.equal(kindLabel('x.xlsx'), 'Excel-Tabelle');
assert.equal(kindLabel('x.abc'), 'ABC-Datei');

// HTML: width, embedded PDF, card, missing file, escaping
const img = mediaHtml({ path: 'R/a.png', url: '/files/R/a.png', alt: 'A "x"', width: '400px', exists: true });
assert.match(img, /style="width:400px"/);
assert.match(img, /alt="A &quot;x&quot;"/);
assert.match(img, /data-sd-full="\/files\/R\/a.png"/);
assert.match(mediaHtml({ path: 'R/a.png', url: '/f', alt: '', exists: true, inline: true }), /sd-img-inline/);
assert.match(mediaHtml({ path: 'R/h.pdf', url: '/files/R/h.pdf', alt: 'Handbuch', exists: true }), /<iframe src="\/files\/R\/h.pdf"/);
const card = mediaHtml({ path: 'R/d.xlsx', url: '/files/R/d.xlsx', alt: '', size: 2048, exists: true });
assert.match(card, /Excel-Tabelle · 2 KB/);
assert.match(card, /data-sd-reveal="R\/d.xlsx"/);
assert.match(mediaHtml({ path: 'R/<x>.png', url: '/f', alt: '', exists: false }), /Bild fehlt: R\/&lt;x&gt;.png/);

// Fallback file name follows the document language, labels and sizes the UI and document language
assert.equal(suggestPath({ page: 'x/!!.md', text: '', pos: 0, name: '', mime: 'image/png', taken: () => false }), 'x/!!/anhang.png'); // i18n-ok
setDocLang('en');
assert.equal(suggestPath({ page: 'x/!!.md', text: '', pos: 0, name: '', mime: 'image/png', taken: () => false }), 'x/!!/attachment.png');
assert.equal(formatSize(1536), '1.5 KB');
setLocale('en');
assert.equal(formatSize(1), '1 byte');
assert.equal(formatSize(512), '512 bytes');
assert.equal(kindLabel('x.xlsx'), 'Excel spreadsheet');
assert.equal(kindLabel('x.abc'), 'ABC file');
assert.equal(kindLabel('x.png'), 'Image (PNG)');
assert.match(mediaHtml({ path: 'R/d.xlsx', url: '/files/R/d.xlsx', alt: '', size: 2048, exists: true }), /Excel spreadsheet · 2 KB.*>Open<.*>Show in folder</);
assert.match(mediaHtml({ path: 'R/<x>.png', url: '/f', alt: '', exists: false }), /Image missing: R\/&lt;x&gt;.png/);
setLocale('de');
setDocLang('de');

// ---------------------------------------------------------------------------------------------
// Duplicates: only files of the same size in the same folder are read and compared

{
  const a = new Uint8Array([1, 2, 3, 4]);
  const store = new Map<string, Uint8Array>([
    ['R/x.png', new Uint8Array([9, 9, 9, 9])],
    ['R/y.png', new Uint8Array([1, 2, 3, 4])],
    ['R/Unter/z.png', new Uint8Array([1, 2, 3, 4])],
    ['R/gross.png', new Uint8Array([1, 2, 3, 4, 5])],
  ]);
  const list = [...store].map(([path, b]) => ({ path, type: 'file', size: b.length }));
  const reads: string[] = [];
  const read = async (p: string) => { reads.push(p); return store.get(p) ?? null; };
  assert.equal(await findDuplicate(a, 'R', list, read), 'R/y.png');
  assert.ok(!reads.includes('R/gross.png') && !reads.includes('R/Unter/z.png'));
  assert.equal(await findDuplicate(new Uint8Array([7, 7, 7, 7]), 'R', list, read), null);
  assert.equal(await findDuplicate(a, 'Anders', list, read), null);
  assert.equal(await sha256(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
}

// ---------------------------------------------------------------------------------------------
// Removing location from a JPEG: small JPEG with Exif (orientation + GPS) and XMP with GPS

/** Baut ein TIFF (Big Endian): IFD0 mit Orientation=6 und GPS-Zeiger, GPS-IFD mit Breitengrad (ausgelagert). */
function exifTiff(): Uint8Array {
  const b = new Uint8Array(100);
  const dv = new DataView(b.buffer);
  b.set([0x4d, 0x4d, 0, 42]);
  dv.setUint32(4, 8);
  // IFD0 at 8: 2 entries
  dv.setUint16(8, 2);
  dv.setUint16(10, 0x0112); dv.setUint16(12, 3); dv.setUint32(14, 1); dv.setUint16(18, 6);       // Orientation = 6
  dv.setUint16(22, 0x8825); dv.setUint16(24, 4); dv.setUint32(26, 1); dv.setUint32(30, 38);       // GPS IFD at 38
  dv.setUint32(34, 0);                                                                             // no next IFD
  // GPS IFD at 38: 2 entries
  dv.setUint16(38, 2);
  dv.setUint16(40, 0x0001); dv.setUint16(42, 2); dv.setUint32(44, 2); b.set([78, 0], 48);       // GPSLatitudeRef = "N"
  dv.setUint16(52, 0x0002); dv.setUint16(54, 5); dv.setUint32(56, 3); dv.setUint32(60, 70);      // GPSLatitude, 3 × RATIONAL at 70
  dv.setUint32(64, 0);
  for (let i = 0; i < 6; i++) dv.setUint32(70 + i * 4, i % 2 ? 1 : 51 + i);
  return b;
}

function segment(marker: number, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + data.length);
  out.set([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff]);
  out.set(data, 4);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

const enc = (s: string) => new TextEncoder().encode(s);
const exif = segment(0xe1, concat(enc('Exif\0\0'), exifTiff()));
const xmp = segment(0xe1, enc('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><rdf:Description exif:GPSLatitude="51,3N"/></x:xmpmeta>'));
const app0 = segment(0xe0, enc('JFIF\0\x01\x01\0\0\x01\0\x01\0\0'));
const scan = new Uint8Array([0xff, 0xda, 0, 2, 0x12, 0x34, 0xff, 0xd9]);
const jpeg = concat(new Uint8Array([0xff, 0xd8]), app0, exif, xmp, scan);

assert.ok(isJpeg(jpeg));
assert.ok(hasJpegGps(jpeg));
const { bytes: clean, removed } = stripJpegGps(jpeg);
assert.ok(removed);
assert.ok(!hasJpegGps(clean), 'nach dem Entfernen keine GPS-Daten mehr');
// XMP with GPS is dropped, everything else stays in its place
assert.equal(clean.length, jpeg.length - xmp.length);
assert.deepEqual(clean.subarray(0, 2 + app0.length), jpeg.subarray(0, 2 + app0.length));
assert.deepEqual(clean.subarray(clean.length - scan.length), scan);
// Exif keeps its length, the orientation is kept, the latitude is gone
const tiffAt = 2 + app0.length + 4 + 6;
const dv = new DataView(clean.buffer, clean.byteOffset);
assert.equal(dv.getUint16(tiffAt + 18), 6, 'Ausrichtung bleibt');
assert.equal(dv.getUint16(tiffAt + 38), 0, 'GPS-Verzeichnis leer');
assert.ok(clean.subarray(tiffAt + 70, tiffAt + 94).every((x) => x === 0), 'Koordinaten überschrieben');
assert.ok(!new TextDecoder('latin1').decode(clean).includes('GPSLatitude'));
// Original unchanged, a second pass changes nothing
assert.ok(hasJpegGps(jpeg));
assert.deepEqual(stripJpegGps(clean), { bytes: clean, removed: false });
// Without GPS, not a JPEG, broken JPEG: unchanged, no error
const noGps = concat(new Uint8Array([0xff, 0xd8]), app0, scan);
assert.equal(stripJpegGps(noGps).removed, false);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
assert.equal(stripJpegGps(png).bytes, png);
assert.equal(stripJpegGps(jpeg.subarray(0, 30)).removed, false);
// Little endian (e.g. many phones) is recognized as well
{
  const t = exifTiff();
  const be = new DataView(t.buffer);
  const le = new Uint8Array(100);
  const ld = new DataView(le.buffer);
  le.set([0x49, 0x49, 42, 0]);
  ld.setUint32(4, 8, true);
  ld.setUint16(8, 2, true);
  ld.setUint16(10, 0x0112, true); ld.setUint16(12, 3, true); ld.setUint32(14, 1, true); ld.setUint16(18, 6, true);
  ld.setUint16(22, 0x8825, true); ld.setUint16(24, 4, true); ld.setUint32(26, 1, true); ld.setUint32(30, 38, true);
  ld.setUint16(38, 1, true);
  ld.setUint16(40, 0x0002, true); ld.setUint16(42, 5, true); ld.setUint32(44, 3, true); ld.setUint32(48, 70, true);
  for (let i = 0; i < 6; i++) ld.setUint32(70 + i * 4, be.getUint32(70 + i * 4), true);
  const j = concat(new Uint8Array([0xff, 0xd8]), segment(0xe1, concat(enc('Exif\0\0'), le)), scan);
  const r = stripJpegGps(j);
  assert.ok(r.removed);
  assert.equal(r.bytes.length, j.length);
  assert.ok(!hasJpegGps(r.bytes));
}

console.log('media: ok');
