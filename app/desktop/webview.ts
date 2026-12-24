// What a browser does by itself and a web view inside an app does not: links to the web, downloads, and media.
import type { Bridge } from './bridge';

const WEB = /^(https?|mailto):/i;

/** The anchor that was clicked, also inside shadow roots. */
const anchorOf = (e: Event) => e.composedPath().find((n): n is HTMLAnchorElement => n instanceof HTMLAnchorElement && !!n.href);

/**
 * Links to the web open in the browser of the system; this window never leaves the app. Files the editor offers for download
 * (an exported diagram) get a native dialog. Runs after the editor's own handlers, which mark what they have taken.
 */
export function followLinks(bridge: Bridge, files: string, saved: (name: string) => void, failed: (e: unknown) => void): void {
  window.addEventListener('click', (e) => {
    const a = anchorOf(e);
    if (!a || e.defaultPrevented) return;
    if (a.hasAttribute('download') && /^(blob|data):/.test(a.href)) {
      e.preventDefault();
      void fetch(a.href).then((r) => r.arrayBuffer())
        .then((bytes) => bridge.invoke<boolean>('save_as', new Uint8Array(bytes), { headers: { name: encodeURIComponent(a.download) } }))
        .then((done) => { if (done) saved(a.download); }, failed);
      return;
    }
    // In editable text a click places the cursor; the editor opens links with Ctrl
    if (a.isContentEditable || !(WEB.test(a.href) || a.href.startsWith(files))) return;
    e.preventDefault();
    void bridge.invoke('open_link', { url: a.href });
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
