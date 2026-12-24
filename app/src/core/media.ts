// Images and attachments: pure helpers without DOM and store (testable, see tests/media.test.ts).
// Shared by Live Preview (editors/media.ts) and rendered HTML (core/render.ts).
//
//   Storage:     attachments of a page live in its page folder (Retoure.md → Retoure/), see attachmentDir()
//   Width:       ![Alt](image.png "=400") or "=50%" – the width is in the title; GitLab only shows a tooltip
//   File names:  suggestion from the nearest heading above (gutschrift-ablauf.png instead of image.png)
//   Duplicates:  same bytes (SHA-256) in the page folder → link the existing file
//   Location:    GPS data in JPEGs is removed before saving (stripJpegGps)
import { ext, stem, basename, dirname, relativeFrom, encodeLinkPath, suffix, pageOfDir } from './paths';
import { pageDir } from './start';
import { t, translate, type MessageKey } from './i18n';
import { docLang, formatNumber } from './i18n/docLang';

export type MediaKind = 'image' | 'video' | 'audio' | 'pdf' | 'viz' | 'file';

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif', '.bmp', '.ico']);
/** Formats browsers play themselves (like GitLab: ![Title](file.mp4) becomes a player). */
const VIDEO_EXT = new Set(['.mp4', '.m4v', '.webm', '.mov', '.ogv']);
const AUDIO_EXT = new Set(['.mp3', '.m4a', '.wav', '.ogg', '.oga', '.opus', '.flac']);
/** Texts the app edits itself (never counted as an orphaned attachment). */
const OWN_TEXT_EXT = new Set(['.md', '.viz', '.css', '.json', '.txt', '.html', '.js']);

export function mediaKind(path: string): MediaKind {
  const e = ext(path);
  if (e === '.viz') return 'viz';
  if (e === '.pdf') return 'pdf';
  if (VIDEO_EXT.has(e)) return 'video';
  if (AUDIO_EXT.has(e)) return 'audio';
  return IMAGE_EXT.has(e) ? 'image' : 'file';
}

/** Folder for the attachments of a page: Page.md → Page/, the start page → README/ (see start.ts) */
export function attachmentDir(pageFile: string): string {
  return pageDir(pageFile);
}

/**
 * Is the file an attachment (image, PDF, Office …) in the folder of a page? Only such files count as
 * "orphaned" when nothing links to them. Views (.viz) and texts of the app do not count.
 */
export function isAttachment(path: string, hasFile: (p: string) => boolean): boolean {
  const d = dirname(path);
  if (!d || OWN_TEXT_EXT.has(ext(path)) || basename(path) === 'layout.json') return false;
  return !!pageOfDir(d, hasFile);
}

/** Link alone on a line that appears as a card: attachment such as Office, ZIP (no page, no view). */
export function isCardTarget(path: string): boolean {
  const k = mediaKind(path);
  return (k === 'file' || k === 'video' || k === 'audio') && !OWN_TEXT_EXT.has(ext(path));
}

// ---------------------------------------------------------------------------------------------
// Width in the title: "=400", "=400px", "=50%", optionally followed by text ("=400 Credit note process")

const WIDTH_RE = /^=\s*(\d{1,5})(px|%)?(?:\s+|$)/;

export function parseMediaTitle(title: string | null | undefined): { width?: string; title: string } {
  const t = (title ?? '').trim();
  const m = WIDTH_RE.exec(t);
  if (!m) return { title: t };
  const n = Number(m[1]);
  if (!n) return { title: t.slice(m[0].length).trim() };
  const width = m[2] === '%' ? `${Math.min(n, 100)}%` : `${n}px`;
  return { width, title: t.slice(m[0].length).trim() };
}

/** Image line or attachment link alone on a line: ![Alt](path "Title") or [Text](path) */
export const MEDIA_LINE = /^\s*(!?)\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)\s*$/;

export interface MediaRef { image: boolean; alt: string; href: string; title: string }

/** Splits a line that consists only of an image or link. */
export function parseMediaLine(line: string): MediaRef | null {
  const m = MEDIA_LINE.exec(line);
  if (!m) return null;
  return { image: m[1] === '!', alt: m[2], href: m[3], title: m[4] ?? '' };
}

// ---------------------------------------------------------------------------------------------
// File names

const UMLAUT: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'ae', Ö: 'oe', Ü: 'ue', ß: 'ss' }; // i18n-ok

/** "Gutschrift & Ablauf (neu)" → "gutschrift-ablauf-neu". Umlauts are spelled out. */
export function slugify(text: string, max = 60): string {
  const s = text
    .replace(/[äöüÄÖÜß]/g, (c) => UMLAUT[c]) // i18n-ok
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  if (s[max] === '-') return cut;
  return (cut.includes('-') ? cut.slice(0, cut.lastIndexOf('-')) : cut).replace(/-+$/, '');
}

/** Meaningless names from the clipboard, cameras and screenshot tools (English and German tools). */
export function isGenericName(name: string): boolean {
  const s = stem(name).trim().toLowerCase();
  if (!s || /^[\d\s_.-]+$/.test(s)) return true;
  return /^(image|bild|img|dsc|dscn|dcim|pxl|photo|foto|screenshot|bildschirmfoto|screen ?shot|scan|unnamed|untitled|unbenannt|clipboard|paste|capture|snapshot|grafik|whatsapp image)(?=$|[\s_\-.(\d])/.test(s); // i18n-ok
}

/** Text of the nearest heading above `pos` (outside code blocks), otherwise ''. */
export function headingBefore(text: string, pos: number): string {
  // The line containing `pos` counts entirely (cursor in a heading → that heading)
  const eol = text.indexOf('\n', pos);
  const lines = text.slice(0, eol < 0 ? text.length : eol).split('\n');
  let fence = '';
  let found = '';
  for (const l of lines) {
    const f = /^\s{0,3}(```|~~~)/.exec(l);
    if (f) { fence = fence ? (fence === f[1] ? '' : fence) : f[1]; continue; }
    if (fence) continue;
    const h = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(l);
    if (h && h[1]) found = h[1];
  }
  return found.replace(/[*_`~[\]]/g, '').replace(/\(.*?\)/g, '').trim();
}

/**
 * Suggested file name for an attachment in the page folder. If the file has a meaningful name
 * ("Handbuch Retoure.pdf"), it is kept (as a slug); otherwise named after the heading, finally after the page.
 * `taken` checks whether a path is already in use; then "-2", "-3" … is appended.
 */
export function suggestPath(opts: { page: string; text: string; pos: number; name: string; mime?: string; taken: (p: string) => boolean }): string {
  const dir = attachmentDir(opts.page);
  const extension = suffix(opts.name).toLowerCase() || extFromMime(opts.mime) || '';
  const base = (!isGenericName(opts.name) && slugify(stem(opts.name)))
    || slugify(headingBefore(opts.text, opts.pos))
    || slugify(stem(opts.page))
    || translate(docLang(), 'content.mediaDefaultName');
  let p = `${dir}/${base}${extension}`;
  for (let i = 2; opts.taken(p); i++) p = `${dir}/${base}-${i}${extension}`;
  return p;
}

const MIME_EXT: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg',
  'image/avif': '.avif', 'image/bmp': '.bmp', 'application/pdf': '.pdf', 'text/plain': '.txt', 'application/zip': '.zip',
};

export function extFromMime(mime: string | undefined): string {
  return MIME_EXT[(mime ?? '').split(';')[0].trim().toLowerCase()] ?? '';
}

/** Markdown for an inserted attachment. Images, videos, audio and PDF as ![…](…), other files as a link (card). */
export function attachmentMarkdown(page: string, path: string, alt: string): string {
  const href = encodeLinkPath(relativeFrom(page, path));
  const a = alt.replace(/[[\]]/g, '');
  return mediaKind(path) === 'file' ? `[${a}](${href})` : `![${a}](${href})`;
}

// ---------------------------------------------------------------------------------------------
// Display: kind and size

/** Message keys of the kind labels, translated when used. */
const KIND_LABEL: Record<string, MessageKey> = {
  '.pdf': 'content.mediaKindPdf', '.doc': 'content.mediaKindWord', '.docx': 'content.mediaKindWord', '.odt': 'content.mediaKindTextDoc', '.rtf': 'content.mediaKindTextDoc',
  '.xls': 'content.mediaKindExcel', '.xlsx': 'content.mediaKindExcel', '.ods': 'content.mediaKindSpreadsheet', '.csv': 'content.mediaKindCsv',
  '.ppt': 'content.mediaKindPowerPoint', '.pptx': 'content.mediaKindPowerPoint', '.odp': 'content.mediaKindPresentation',
  '.zip': 'content.mediaKindZip', '.7z': 'content.mediaKind7z', '.rar': 'content.mediaKindRar', '.gz': 'content.mediaKindArchive', '.tar': 'content.mediaKindArchive',
  '.mp4': 'content.mediaKindVideo', '.m4v': 'content.mediaKindVideo', '.webm': 'content.mediaKindVideo', '.mov': 'content.mediaKindVideo', '.ogv': 'content.mediaKindVideo',
  '.mp3': 'content.mediaKindAudio', '.m4a': 'content.mediaKindAudio', '.wav': 'content.mediaKindAudio', '.ogg': 'content.mediaKindAudio', '.oga': 'content.mediaKindAudio', '.opus': 'content.mediaKindAudio', '.flac': 'content.mediaKindAudio',
  '.txt': 'content.mediaKindTextFile', '.json': 'content.mediaKindJson', '.xml': 'content.mediaKindXml', '.yaml': 'content.mediaKindYaml', '.yml': 'content.mediaKindYaml',
  '.drawio': 'content.mediaKindDrawio', '.bpmn': 'content.mediaKindBpmn', '.eml': 'content.mediaKindEmail', '.msg': 'content.mediaKindEmail',
};

export function kindLabel(path: string): string {
  const e = ext(path);
  if (KIND_LABEL[e]) return t(KIND_LABEL[e]);
  if (IMAGE_EXT.has(e)) return t('content.mediaKindImage', { ext: e.slice(1).toUpperCase() });
  return e ? t('content.mediaKindExtFile', { ext: e.slice(1).toUpperCase() }) : t('common.file');
}

/** 1536 → "1.5 KB" (number in the document language) */
export function formatSize(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return t('content.mediaSizeBytes', { n: bytes });
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${formatNumber(v, { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
}

// ---------------------------------------------------------------------------------------------
// HTML for image, PDF and card. Live Preview and rendered HTML use the same markup (styles in
// theme/doc.css). Controls (full screen, show in tree) work via data attributes and a shared
// click handler (editors/media.ts), so that they also work in tables, HTML blocks and shadow roots.

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface MediaHtmlOpts {
  /** Path in the space (resolved) */
  path: string;
  /** Address for loading (/files/…) */
  url: string;
  alt: string;
  title?: string;
  width?: string;
  /** Size in bytes, if known */
  size?: number;
  /** false = file is missing */
  exists: boolean;
  /** Not known whether the file exists: only one file is open, without its folder (core/single.ts) */
  unknown?: boolean;
  /** Image stands in a sentence (small) instead of alone on the line */
  inline?: boolean;
  /** Show as a card even if it were playable ([text](video.mp4) is a link, not a player) */
  card?: boolean;
}

export function mediaHtml(o: MediaHtmlOpts): string {
  const kind = mediaKind(o.path);
  const name = basename(o.path);
  if (o.unknown) return `<span class="sd-media-missing sd-needs-folder" title="${esc(t('content.renderNeedsFolderHint'))}">${esc(t('content.mediaNeedsFolder', { path: o.path }))}</span>`;
  if (!o.exists) {
    const missing: MessageKey = kind === 'image' ? 'content.mediaImageMissing' : kind === 'video' && !o.card ? 'content.mediaVideoMissing' : kind === 'audio' && !o.card ? 'content.mediaAudioMissing' : 'content.mediaFileMissing';
    return `<span class="sd-media-missing" title="${esc(o.path)}">${esc(t(missing, { path: o.path }))}</span>`;
  }
  const label = o.alt || o.title || name;
  if ((kind === 'video' || kind === 'audio') && o.inline && !o.card) {
    // In the middle of a sentence no player, but a link to play it
    return `<a class="sd-media-inline-link" href="${esc(o.url)}" target="_blank" rel="noopener">${kind === 'video' ? '▶' : '♪'} ${esc(label)}</a>`;
  }
  if (kind === 'video' && !o.card) {
    // preload="metadata": only load duration and first frame, not the whole video
    const style = o.width ? ` style="width:${esc(o.width)}"` : '';
    return `<video class="sd-video" src="${esc(o.url)}" controls preload="metadata" playsinline aria-label="${esc(label)}"${o.title ? ` title="${esc(o.title)}"` : ''}${style}></video>`;
  }
  if (kind === 'audio' && !o.card) {
    const style = o.width ? ` style="width:${esc(o.width)}"` : '';
    return `<div class="sd-audio"${style}><span class="sd-audio-name">${esc(label)}</span>`
      + `<audio src="${esc(o.url)}" controls preload="metadata" aria-label="${esc(label)}"></audio></div>`;
  }
  if (kind === 'image') {
    const style = o.width ? ` style="width:${esc(o.width)}"` : '';
    const cls = o.inline ? 'sd-img sd-img-inline' : 'sd-img';
    return `<img class="${cls}" src="${esc(o.url)}" alt="${esc(o.alt)}"${o.title ? ` title="${esc(o.title)}"` : ''}${style} loading="lazy" data-sd-full="${esc(o.url)}" data-sd-kind="image" data-sd-title="${esc(label)}">`;
  }
  if (kind === 'pdf') {
    const style = o.width ? ` style="width:${esc(o.width)}"` : '';
    return `<div class="sd-pdf"${style}><div class="sd-pdf-bar"><span class="sd-pdf-name">${esc(label)}</span>`
      + `<a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(t('common.open'))}</a>`
      + `<button type="button" data-sd-full="${esc(o.url)}" data-sd-kind="pdf" data-sd-title="${esc(label)}">${esc(t('content.mediaFullscreen'))}</button></div>`
      + `<iframe src="${esc(o.url)}" title="${esc(label)}" loading="lazy"></iframe></div>`;
  }
  const meta = [kindLabel(o.path), formatSize(o.size)].filter(Boolean).join(' · ');
  return `<div class="sd-file-card"><span class="sd-file-ext">${esc(ext(o.path).slice(1).toUpperCase().slice(0, 4) || '?')}</span>`
    + `<span class="sd-file-info"><span class="sd-file-name">${esc(o.alt && o.alt !== name ? o.alt : name)}</span>`
    + `<span class="sd-file-meta">${esc(o.alt && o.alt !== name ? `${name} · ${meta}` : meta)}</span></span>`
    + `<a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(t('common.open'))}</a>`
    + `<button type="button" data-sd-reveal="${esc(o.path)}">${esc(t('content.mediaRevealInFolder'))}</button></div>`;
}

// ---------------------------------------------------------------------------------------------
// Duplicates: same bytes in the page folder

export async function sha256(bytes: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
  return Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Searches the folder `dir` (not subfolders) for a file with exactly these bytes. Only files of the same
 * size are compared; `read` loads the content of a candidate. Returns the path or null.
 */
export async function findDuplicate(
  bytes: Uint8Array, dir: string, files: { path: string; type: string; size?: number }[], read: (path: string) => Promise<Uint8Array | null>,
): Promise<string | null> {
  const candidates = files.filter((f) => f.type === 'file' && dirname(f.path) === dir && (f.size === undefined || f.size === bytes.length));
  if (!candidates.length) return null;
  const want = await sha256(bytes);
  for (const c of candidates) {
    const other = await read(c.path);
    if (other && other.length === bytes.length && (await sha256(other)) === want) return c.path;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Remove location (GPS) from JPEGs
//
// Chosen: clear the GPS directory in the Exif block in place, instead of removing the whole APP1 block.
// The Exif block also carries the orientation (portrait photos from phones would otherwise be sideways)
// and camera data. Clearing means: set the entry count of the GPS directory to 0 and overwrite its
// entries including externally stored values with zeros. All lengths and offsets stay the same,
// nothing has to be recalculated; the pointer from IFD0 then points to an empty, valid
// directory. In addition an XMP block (APP1 "http://ns.adobe.com/xap/1.0/") is dropped if it
// contains GPS data; it is not needed for display.

const GPS_IFD_TAG = 0x8825;
const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
const XMP_ID = 'http://ns.adobe.com/xap/1.0/\0';

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

interface Segment { marker: number; start: number; dataStart: number; end: number }

/** Segments before the image data (up to SOS). */
function jpegSegments(b: Uint8Array): Segment[] {
  const out: Segment[] = [];
  let p = 2;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) break;
    const marker = b[p + 1];
    if (marker === 0xff) { p++; continue; }       // fill byte
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { p += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) break;  // end or image data
    const len = (b[p + 2] << 8) | b[p + 3];
    if (len < 2 || p + 2 + len > b.length) break;
    out.push({ marker, start: p, dataStart: p + 4, end: p + 2 + len });
    p += 2 + len;
  }
  return out;
}

const latin1 = new TextDecoder('latin1');
const ascii = (b: Uint8Array, from: number, n: number) => latin1.decode(b.subarray(from, Math.min(b.length, from + n)));

/** Clears the GPS directory in the Exif block (in `b`, in place). Returns true if there was GPS data. */
function clearExifGps(b: Uint8Array, seg: Segment): boolean {
  const tiff = seg.dataStart + 6;                  // after "Exif\0\0"
  const end = seg.end;
  if (tiff + 8 > end) return false;
  const little = b[tiff] === 0x49 && b[tiff + 1] === 0x49;
  if (!little && !(b[tiff] === 0x4d && b[tiff + 1] === 0x4d)) return false;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u16 = (o: number) => dv.getUint16(o, little);
  const u32 = (o: number) => dv.getUint32(o, little);
  const ifd0 = tiff + u32(tiff + 4);
  if (ifd0 + 2 > end) return false;
  const n0 = u16(ifd0);
  let gps = -1;
  for (let i = 0; i < n0; i++) {
    const e = ifd0 + 2 + i * 12;
    if (e + 12 > end) return false;
    if (u16(e) === GPS_IFD_TAG) gps = tiff + u32(e + 8);
  }
  if (gps < 0 || gps + 2 > end) return false;
  const n = u16(gps);
  if (n === 0) return false;
  for (let i = 0; i < n; i++) {
    const e = gps + 2 + i * 12;
    if (e + 12 > end) break;
    const size = (TYPE_SIZE[u16(e + 2)] ?? 1) * u32(e + 4);
    // Values over 4 bytes are stored externally: overwrite them too
    if (size > 4) {
      const v = tiff + u32(e + 8);
      if (v >= tiff && v + size <= end) b.fill(0, v, v + size);
    }
    b.fill(0, e, e + 12);
  }
  dv.setUint16(gps, 0, little);
  return true;
}

/**
 * Removes location data from a JPEG. Other files are returned unchanged.
 * `removed` tells whether something was removed (for the notice).
 */
export function stripJpegGps(input: Uint8Array): { bytes: Uint8Array; removed: boolean } {
  if (!isJpeg(input)) return { bytes: input, removed: false };
  const b = new Uint8Array(input);                 // copy: the original stays untouched
  let removed = false;
  const drop: Segment[] = [];
  for (const seg of jpegSegments(b)) {
    if (seg.marker !== 0xe1) continue;
    if (ascii(b, seg.dataStart, 6) === 'Exif\0\0') {
      if (clearExifGps(b, seg)) removed = true;
    } else if (ascii(b, seg.dataStart, XMP_ID.length) === XMP_ID && /GPS(Latitude|Longitude|Altitude)/.test(ascii(b, seg.dataStart, seg.end - seg.dataStart))) {
      drop.push(seg);
    }
  }
  if (!drop.length) return { bytes: b, removed };
  const parts: Uint8Array[] = [];
  let p = 0;
  for (const s of drop) { parts.push(b.subarray(p, s.start)); p = s.end; }
  parts.push(b.subarray(p));
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of parts) { out.set(x, o); o += x.length; }
  return { bytes: out, removed: true };
}

/** Does the JPEG have location data? */
export function hasJpegGps(bytes: Uint8Array): boolean {
  return stripJpegGps(bytes).removed;
}
