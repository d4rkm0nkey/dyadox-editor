// What a browser does by itself and a web view inside an app does not: links to the web, downloads, and media.
import type { Bridge } from './bridge';

const WEB = /^(https?|mailto):/i;

const MATHML = 'http://www.w3.org/1998/Math/MathML';

/**
 * The link that was clicked, also inside shadow roots, with its whole address. Links are not only <a> of HTML: in an
 * SVG they have `href` or `xlink:href`, and WebKit follows them as well.
 */
function linkOf(e: Event): { el: Element; url: string } | null {
  for (const n of e.composedPath()) {
    if (!(n instanceof Element) || !(n.localName === 'a' || n.localName === 'area' || n.namespaceURI === MATHML)) continue;
    const href = n.getAttribute('href') ?? n.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? n.getAttribute('xlink:href');
    if (href === null) continue;
    try { return { el: n, url: new URL(href, document.baseURI).href }; } catch { return { el: n, url: '' }; }
  }
  return null;
}

/** Only the part after `#` differs: the page stays. */
const staysHere = (url: string) => url.includes('#') && url.split('#')[0] === location.href.split('#')[0];

/**
 * Links to the web open in the browser of the system; this window never leaves the app. Files the editor offers for download
 * (an exported diagram) get a native dialog. Runs after the editor's own handlers, which mark what they have taken.
 */
export function followLinks(bridge: Bridge, files: string, saved: (name: string) => void, failed: (e: unknown) => void): void {
  window.addEventListener('click', (e) => {
    const link = linkOf(e);
    if (!link || e.defaultPrevented) return;
    const { el, url } = link;
    if (el.hasAttribute('download') && /^(blob|data):/.test(url)) {
      const name = el.getAttribute('download')!;
      e.preventDefault();
      void fetch(url).then((r) => r.arrayBuffer())
        .then((bytes) => bridge.invoke<boolean>('save_as', new Uint8Array(bytes), { headers: { name: encodeURIComponent(name) } }))
        .then((done) => { if (done) saved(name); }, failed);
      return;
    }
    // In editable text a click places the cursor; the editor opens links with Ctrl
    if ((el instanceof HTMLElement && el.isContentEditable) || staysHere(url)) return;
    // Whatever else it is, following it here would throw the page away (Rust refuses it too, src-tauri/src/webview.rs)
    e.preventDefault();
    if (WEB.test(url) || url.startsWith(files)) void bridge.invoke('open_link', { url });
  });
}

/**
 * A web view can reload the page like a browser, and what is not saved would be gone. The keys do nothing here, the
 * native menu appears only where it has something to copy, paste or play, and any other way asks first.
 */
export function preventReload(unsaved: () => boolean, save: () => void): void {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F5' || e.key === 'BrowserRefresh' || ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'r')) e.preventDefault();
  });
  window.addEventListener('contextmenu', (e) => {
    const useful = e.composedPath().some((n) => n instanceof Element
      && ((n instanceof HTMLElement && n.isContentEditable) || n.matches('input, textarea, img, video, audio, a[href]')));
    if (!useful && !window.getSelection()?.toString()) e.preventDefault();
  });
  window.addEventListener('beforeunload', (e) => {
    if (!unsaved()) return;
    // While the person reads the question
    save();
    e.preventDefault();
  });
}

/** Every element that matches, also inside shadow roots (rendered pages and diagrams). */
function* everywhere(selector: string, root: Document | ShadowRoot = document): Generator<Element> {
  for (const el of root.querySelectorAll('*')) {
    if (el.matches(selector)) yield el;
    if (el.shadowRoot) yield* everywhere(selector, el.shadowRoot);
  }
}

/** An image was replaced on disk: the same address with a counter behind it makes the web view read it again. */
export function refreshMedia(url: string): void {
  for (const el of everywhere('img, video, audio, iframe')) {
    const src = el.getAttribute('src') ?? '';
    if (src.split('?')[0] === url) el.setAttribute('src', `${url}?v=${Date.now()}`);
  }
}

/** Larger videos are not held in memory. */
const MAX_BLOB = 256 * 1024 * 1024;

/**
 * WebKitGTK plays media with GStreamer, which knows nothing of the app's own file protocol. A player that fails there gets
 * the same file as a blob. On the other systems the protocol plays (with ranges), so this never runs.
 */
export function mendMedia(files: string): void {
  const mended = new WeakSet<Element>();
  document.addEventListener('error', onError, true);
  // Errors do not leave a shadow root: listen in each one as it is created
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    const root = attach.call(this, init);
    root.addEventListener('error', onError, true);
    return root;
  };

  function onError(e: Event) {
    const el = e.target;
    if (!(el instanceof HTMLMediaElement) || mended.has(el) || !el.src.startsWith(files)) return;
    mended.add(el);
    void (async () => {
      const head = await fetch(el.src, { method: 'HEAD' });
      if (!head.ok || Number(head.headers.get('content-length')) > MAX_BLOB) return;
      const blob = await (await fetch(el.src)).blob();
      const url = URL.createObjectURL(blob);
      el.src = url;
      // Let go of the memory once the player is gone from the page
      const timer = setInterval(() => { if (!el.isConnected) { clearInterval(timer); URL.revokeObjectURL(url); } }, 5000);
    })().catch(() => {});
  }
}
