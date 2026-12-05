// When is rendered content completely drawn? Diagrams compute their layout asynchronously (ELK),
// <sd-viz> and <code-file> load files, images load. Print, PDF and later `superdoc render`
// have to wait for that (docs/20-wiki-luecken.md, section 4).
//
// Elements register and unregister work with `beginRender(el)` / `endRender(el)` (counter: redrawing during
// a running draw extends the work). `whenRendered(root)` waits until nothing in the whole tree
// (also in shadow roots and elements newly created in them) is working any more and all images
// are loaded, at most until the time limit, and then tells what did not finish.

import { t } from './i18n';

interface Track { count: number; label: string; waiters: (() => void)[] }

const tracks = new WeakMap<Element, Track>();

function labelOf(el: Element): string {
  const h = el as HTMLElement;
  const file = h.dataset?.sdFile || el.getAttribute('src') || '';
  return `<${el.localName}>${file ? ` in ${file}` : ''}`;
}

/** The element starts drawing (or has scheduled a redraw). */
export function beginRender(el: Element, label?: string) {
  let t = tracks.get(el);
  if (!t) { t = { count: 0, label: label ?? labelOf(el), waiters: [] }; tracks.set(el, t); }
  t.count++;
}

/** The element is done with one `beginRender`. */
export function endRender(el: Element) {
  const t = tracks.get(el);
  if (!t || t.count === 0) return;
  t.count--;
  if (t.count === 0) {
    const w = t.waiters;
    t.waiters = [];
    w.forEach((fn) => fn());
  }
}

/** Convenient for promises: beginRender, and endRender as soon as `p` is settled (errors too). */
export function trackRender<T>(el: Element, p: Promise<T> | T): Promise<T> | T {
  if (!(p instanceof Promise)) return p;
  beginRender(el);
  return p.finally(() => endRender(el));
}

function busy(el: Element): Track | null {
  const t = tracks.get(el);
  return t && t.count > 0 ? t : null;
}

/** All elements under `root`, also in (nested) shadow roots. */
function* deepElements(root: ParentNode): Generator<Element> {
  const stack: ParentNode[] = [root];
  while (stack.length) {
    const r = stack.pop()!;
    for (const el of Array.from(r.querySelectorAll('*'))) {
      yield el;
      if (el.shadowRoot) stack.push(el.shadowRoot);
    }
  }
}

function imageDone(img: HTMLImageElement): boolean {
  return img.complete;
}

export interface RenderReport {
  /** everything done? */
  ok: boolean;
  /** what was not done at the time limit (readable, e.g. "<sd-c4-context> in Returns.md", "Image Returns/x.png") */
  pending: string[];
  /** images that could not be loaded */
  broken: string[];
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * Waits until the content under `root` is completely drawn: registered work done, images loaded
 * (lazy images are switched to immediate loading for that), fonts available. New elements created
 * meanwhile (embeddings in embeddings) are waited for too. Gives up after `timeout` ms.
 */
export async function whenRendered(root: ParentNode, opts: { timeout?: number } = {}): Promise<RenderReport> {
  const deadline = Date.now() + (opts.timeout ?? 20000);
  const doc = (root as Node).ownerDocument ?? (root as Document);
  await (doc as Document).fonts?.ready;
  // Two quiet passes in a row: drawing sometimes starts only after a timer (scheduleRender)
  let quiet = 0;
  while (quiet < 2) {
    const waits: Promise<unknown>[] = [];
    for (const el of deepElements(root)) {
      const track = busy(el);
      if (track) waits.push(new Promise<void>((r) => track.waiters.push(r)));
      if (el instanceof HTMLImageElement || el.localName === 'img') {
        const img = el as HTMLImageElement;
        if (img.loading === 'lazy') img.loading = 'eager';
        if (!imageDone(img)) waits.push(new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); }));
      }
    }
    if (!waits.length) {
      quiet++;
      await new Promise((r) => setTimeout(r, 40));
      await frame();
      continue;
    }
    quiet = 0;
    const left = deadline - Date.now();
    if (left <= 0) break;
    let timer = 0;
    const timedOut = await Promise.race([
      Promise.all(waits).then(() => false),
      new Promise<boolean>((r) => { timer = window.setTimeout(() => r(true), left); }),
    ]);
    clearTimeout(timer);
    if (timedOut) break;
  }
  const pending: string[] = [];
  const broken: string[] = [];
  for (const el of deepElements(root)) {
    const track = busy(el);
    if (track) pending.push(track.label);
    if (el.localName === 'img') {
      const img = el as HTMLImageElement;
      const name = decodeURIComponent((img.getAttribute('src') ?? '').replace(/^.*\/files\//, ''));
      if (!img.complete) pending.push(t('core.renderImage', { name }));
      else if (!img.naturalWidth && img.getAttribute('src')) broken.push(t('core.renderImage', { name }));
    }
  }
  return { ok: !pending.length, pending, broken };
}
