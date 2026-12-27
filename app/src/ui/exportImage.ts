// Export of a rendered diagram as SVG, PNG or JPG.
//
// Diagrams consist of HTML and SVG in shadow roots, styled via theme variables. For the
// export the visible DOM tree is copied: shadow roots are resolved, all computed styles are
// written directly onto the elements and images are embedded as data URLs. The result sits in a
// <foreignObject> of a standalone SVG. PNG and JPG are created by drawing this SVG onto a canvas.
// So the export looks exactly like the diagram on the screen.
import { t } from '../core/i18n';

export type ImageFormat = 'svg' | 'png' | 'jpg';

export const FORMATS: { format: ImageFormat; label: string; detail: string }[] = [
  { format: 'svg', label: 'SVG', detail: t('tools.exportSvgDetail') },
  { format: 'png', label: 'PNG', detail: t('tools.exportPngDetail') },
  { format: 'jpg', label: 'JPG', detail: t('tools.exportJpgDetail') },
];

const SVG_NS = 'http://www.w3.org/2000/svg';
const XHTML_NS = 'http://www.w3.org/1999/xhtml';
/** Controls and invisible things do not belong in the image. */
const SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE', 'NOSCRIPT', 'META']);
// sd-sr: text version for screen readers (visually hidden)
const SKIP_CLASSES = ['sd-edit-btn', 'sd-explain', 'sd-connect', 'sd-rubber', 'sd-sr', 'sd-play', 'sd-tags', 'sd-variants'];
/** Properties that have no effect in a still image. */
const IGNORE_PROP = /^(--|transition|animation|cursor|pointer-events|user-select|-webkit-user-select|will-change|caret-color|scroll-|overscroll|touch-action|-webkit-user-drag|-webkit-tap)/;
const SVG_DEFS = 'defs, marker, clipPath, mask, linearGradient, radialGradient, pattern, symbol, filter';
const PAD = 16;
/** Largest canvas edge length that browsers draw safely */
const MAX_CANVAS = 16000;

// ---------------------------------------------------------------------------------------------
// Default styles per tag (to omit unchanged properties)

let sandbox: Document | null = null;
const defaultCache = new Map<string, Map<string, string>>();

function sandboxDoc(): Document {
  if (sandbox) return sandbox;
  const f = document.createElement('iframe');
  f.setAttribute('aria-hidden', 'true');
  f.tabIndex = -1;
  f.style.cssText = 'position:fixed;left:-10000px;top:0;width:10px;height:10px;border:0;visibility:hidden;';
  document.body.appendChild(f);
  sandbox = f.contentDocument!;
  sandbox.open();
  sandbox.write('<!doctype html><html><head></head><body><svg xmlns="http://www.w3.org/2000/svg"></svg></body></html>');
  sandbox.close();
  return sandbox;
}

function defaultsFor(ns: string, tag: string): Map<string, string> {
  const key = `${ns}|${tag}`;
  let m = defaultCache.get(key);
  if (m) return m;
  const doc = sandboxDoc();
  const el = ns === SVG_NS ? doc.createElementNS(SVG_NS, tag) : doc.createElement(tag);
  (ns === SVG_NS ? doc.querySelector('svg')! : doc.body).appendChild(el);
  const cs = doc.defaultView!.getComputedStyle(el);
  m = new Map();
  for (let i = 0; i < cs.length; i++) m.set(cs[i], cs.getPropertyValue(cs[i]));
  el.remove();
  defaultCache.set(key, m);
  return m;
}

/**
 * Writes only what differs from the tag's default or from the parent element. Both equal means:
 * the value comes about anyway when displayed (inherited or default).
 */
function styleText(cs: CSSStyleDeclaration, defaults: Map<string, string>, parent: CSSStyleDeclaration | null, extra: Record<string, string> = {}): string {
  let out = '';
  for (let i = 0; i < cs.length; i++) {
    const p = cs[i];
    if (IGNORE_PROP.test(p) || p in extra) continue;  // extra: own value, '' = omit
    const v = cs.getPropertyValue(p);
    if (!v) continue;
    if (parent && v === defaults.get(p) && v === parent.getPropertyValue(p)) continue;
    out += `${p}:${v};`;
  }
  for (const [p, v] of Object.entries(extra)) if (v) out += `${p}:${v};`;
  return out;
}

// ---------------------------------------------------------------------------------------------
// Size

export interface Box { x0: number; y0: number; x1: number; y1: number }

const SVG_SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'image', 'use', 'foreignObject']);
const TRANSPARENT = /^(transparent|rgba\([^)]*,\s*0\)|none)$/;

/** Does the element itself paint something (area, border, shadow, graphic)? Pure layout containers do not. */
function paints(el: Element, cs: CSSStyleDeclaration): boolean {
  if (el.namespaceURI === SVG_NS) return SVG_SHAPES.has(el.localName);
  if (el instanceof HTMLImageElement || el instanceof HTMLCanvasElement || el instanceof HTMLVideoElement) return true;
  if (!TRANSPARENT.test(cs.backgroundColor) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none') return true;
  return ['Top', 'Right', 'Bottom', 'Left'].some((s) =>
    parseFloat(cs.getPropertyValue(`border-${s.toLowerCase()}-width`)) > 0 && cs.getPropertyValue(`border-${s.toLowerCase()}-style`) !== 'none'
    && !TRANSPARENT.test(cs.getPropertyValue(`border-${s.toLowerCase()}-color`)));
}

/**
 * Bounds of everything that is visibly painted (text, areas, borders, graphics), including what sticks out
 * of scrollable areas. Empty width of layout containers does not count: a narrow
 * diagram in a wide column is cropped to the diagram.
 */
export function contentBox(root: Element, scale: number): Box {
  const r0 = root.getBoundingClientRect();
  const box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (r: DOMRect) => {
    if (!r.width && !r.height) return;
    box.x0 = Math.min(box.x0, (r.left - r0.left) / scale);
    box.y0 = Math.min(box.y0, (r.top - r0.top) / scale);
    box.x1 = Math.max(box.x1, (r.right - r0.left) / scale);
    box.y1 = Math.max(box.y1, (r.bottom - r0.top) / scale);
  };
  const range = document.createRange();
  const visit = (el: Element) => {
    for (const c of childrenOf(el)) {
      if (c.nodeType === Node.TEXT_NODE) {
        if (!c.textContent?.trim()) continue;
        range.selectNodeContents(c);
        for (const r of Array.from(range.getClientRects())) add(r);
        continue;
      }
      if (!(c instanceof Element) || skipped(c)) continue;
      if (c.namespaceURI === SVG_NS && c.closest(SVG_DEFS)) continue;
      const cs = getComputedStyle(c);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (paints(c, cs)) add(c.getBoundingClientRect());
      // What is clipped does not count towards the size
      if (cs.overflow === 'hidden' || cs.overflow === 'clip') continue;
      visit(c);
    }
  };
  visit(root);
  if (!Number.isFinite(box.x0)) return { x0: 0, y0: 0, x1: root.clientWidth || r0.width / scale, y1: root.clientHeight || r0.height / scale };
  return box;
}

/** Children as they are displayed: shadow root instead of light DOM, slots resolved. */
function childrenOf(el: Element): Node[] {
  const src: Node[] = Array.from((el.shadowRoot ?? el).childNodes);
  const out: Node[] = [];
  for (const n of src) {
    if (n instanceof HTMLSlotElement) out.push(...n.assignedNodes({ flatten: true }));
    else out.push(n);
  }
  return out;
}

function skipped(el: Element): boolean {
  return SKIP.has(el.tagName.toUpperCase()) || SKIP_CLASSES.some((c) => el.classList.contains(c));
}

// ---------------------------------------------------------------------------------------------
// Copying

interface CloneCtx { images: Promise<void>[] }

function cloneTree(el: Element, parentCs: CSSStyleDeclaration | null, ctx: CloneCtx, extra: Record<string, string> = {}): Element | null {
  if (skipped(el)) return null;
  const cs = getComputedStyle(el);
  const isSvg = el.namespaceURI === SVG_NS;
  // Arrowheads, gradients etc. are "display: none" by default but are referenced
  const isDef = isSvg && !!el.closest(SVG_DEFS);
  if (cs.display === 'none' && !isDef) return null;

  let out: Element;
  if (isSvg) {
    out = document.createElementNS(SVG_NS, el.localName);
    for (const a of Array.from(el.attributes)) if (a.name !== 'style' && a.name !== 'class') out.setAttribute(a.name, a.value);
  } else if (el instanceof HTMLCanvasElement) {
    out = document.createElementNS(XHTML_NS, 'img');
    try { out.setAttribute('src', el.toDataURL()); } catch { /* foreign image in the canvas */ }
  } else {
    // Custom elements (sd-viz, plugins) as div/span: otherwise they depend on the custom element registry
    const tag = el.localName.includes('-') ? (cs.display.startsWith('inline') ? 'span' : 'div') : el.localName;
    out = document.createElementNS(XHTML_NS, tag);
    for (const a of ['src', 'alt', 'href', 'colspan', 'rowspan', 'width', 'height', 'dir', 'lang']) {
      const v = el.getAttribute(a);
      if (v !== null) out.setAttribute(a, v);
    }
    if (el instanceof HTMLImageElement && el.currentSrc) {
      out.setAttribute('src', el.currentSrc);
      ctx.images.push(inlineImage(out, 'src'));
    }
  }
  if (isSvg && el.localName === 'image') {
    const attr = out.hasAttribute('href') ? 'href' : 'xlink:href';
    if (out.getAttribute(attr)) ctx.images.push(inlineImage(out, attr));
  }

  // Show scrollable areas in full
  const own: Record<string, string> = { ...extra };
  if (isDef) own.display = '';
  if (/(auto|scroll)/.test(cs.overflow)) own.overflow = 'visible';
  if (cs.visibility === 'hidden') own.visibility = 'hidden';
  const tagForDefaults = isSvg ? el.localName : out.localName;
  const style = styleText(cs, defaultsFor(isSvg ? SVG_NS : XHTML_NS, tagForDefaults), parentCs, own);
  if (style) out.setAttribute('style', style);

  if (!isSvg) {
    const before = pseudo(el, '::before', cs);
    if (before) out.appendChild(before);
  }
  for (const c of childrenOf(el)) {
    if (c.nodeType === Node.TEXT_NODE) out.appendChild(document.createTextNode(c.textContent ?? ''));
    else if (c instanceof Element) {
      const k = cloneTree(c, cs, ctx);
      if (k) out.appendChild(k);
    }
  }
  if (!isSvg) {
    const after = pseudo(el, '::after', cs);
    if (after) out.appendChild(after);
  }
  return out;
}

/** ::before/::after as a real element, since pseudo elements cannot have inline styles. */
function pseudo(el: Element, which: '::before' | '::after', parentCs: CSSStyleDeclaration): Element | null {
  const cs = getComputedStyle(el, which);
  const content = cs.content;
  if (!content || content === 'none' || content === 'normal' || cs.display === 'none') return null;
  const span = document.createElementNS(XHTML_NS, 'span');
  const style = styleText(cs, defaultsFor(XHTML_NS, 'span'), parentCs, { content: 'none' });
  span.setAttribute('style', style);
  const m = /^"((?:[^"\\]|\\.)*)"$/.exec(content);
  if (m) span.textContent = m[1].replace(/\\(.)/g, '$1');
  return span;
}

async function inlineImage(el: Element, attr: string) {
  const url = el.getAttribute(attr);
  if (!url || url.startsWith('data:')) return;
  try {
    const res = await fetch(url);
    if (!res.ok) return;
    const blob = await res.blob();
    const data = await new Promise<string>((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = () => fail(r.error);
      r.readAsDataURL(blob);
    });
    el.setAttribute(attr, data);
  } catch {
    // The image stays linked; visible in the SVG, missing in the PNG/JPG then
  }
}

// ---------------------------------------------------------------------------------------------
// Public interface

export interface SvgResult { svg: string; width: number; height: number; background: string }

/** Creates a standalone SVG from the rendered content of `source`. */
export async function toSvg(source: Element): Promise<SvgResult> {
  await document.fonts?.ready;
  const r = source.getBoundingClientRect();
  // Fullscreen scales via transform; measured at natural size
  const scale = (source as HTMLElement).offsetWidth ? r.width / (source as HTMLElement).offsetWidth || 1 : 1;
  const b = contentBox(source, scale);
  const width = Math.ceil(b.x1 - b.x0 + 2 * PAD);
  const height = Math.ceil(b.y1 - b.y0 + 2 * PAD);
  const background = getComputedStyle(source).getPropertyValue('--doc-bg').trim() || '#ffffff';

  const ctx: CloneCtx = { images: [] };
  const content = cloneTree(source, null, ctx, {
    position: 'absolute', left: `${PAD - b.x0}px`, top: `${PAD - b.y0}px`, margin: '0', transform: 'none',
  });
  await Promise.all(ctx.images);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const fo = document.createElementNS(SVG_NS, 'foreignObject');
  fo.setAttribute('x', '0');
  fo.setAttribute('y', '0');
  fo.setAttribute('width', String(width));
  fo.setAttribute('height', String(height));
  const page = document.createElementNS(XHTML_NS, 'div');
  page.setAttribute('style', `position:relative;width:${width}px;height:${height}px;margin:0;overflow:hidden;background:${background};`);
  if (content) page.appendChild(content);
  fo.appendChild(page);
  svg.appendChild(fo);
  const text = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svg);
  return { svg: text, width, height, background };
}

async function toRaster(s: SvgResult, format: 'png' | 'jpg'): Promise<Blob> {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s.svg);
  await img.decode();
  const k = Math.min(2, MAX_CANVAS / Math.max(s.width, s.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(s.width * k);
  canvas.height = Math.round(s.height * k);
  const c = canvas.getContext('2d')!;
  c.fillStyle = s.background;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((ok, fail) => {
    try {
      canvas.toBlob((blob) => (blob ? ok(blob) : fail(new Error(t('tools.exportImageFailed')))), format === 'png' ? 'image/png' : 'image/jpeg', 0.92);
    } catch (e) {
      fail(e);
    }
  });
}

/** File name without forbidden characters. */
export function fileName(title: string, format: ImageFormat): string {
  const base = title.replace(/^[^\p{L}\p{N}]+/u, '').replace(/[\\/:*?"<>|\n\r\t]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || t('tools.exportDefaultName');
  return `${base}.${format}`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Exports the diagram in `source` and downloads the file.
 * Throws with an understandable message if it does not work.
 */
export async function exportImage(source: Element, title: string, format: ImageFormat): Promise<void> {
  const s = await toSvg(source);
  let blob: Blob;
  if (format === 'svg') {
    blob = new Blob([s.svg], { type: 'image/svg+xml' });
  } else {
    try {
      blob = await toRaster(s, format);
    } catch (e) {
      const security = e instanceof DOMException && e.name === 'SecurityError';
      throw new Error(security
        ? t('tools.exportBlocked')
        : t('tools.exportFailed', { format: format.toUpperCase(), message: String((e as Error).message ?? e) }), { cause: e });
    }
  }
  download(blob, fileName(title, format));
}
