// Address of the local server. In the dev server everything is under `/`, in the daemon each project under `/p/<id>/`
// (server/daemon.ts). All calls to the local server therefore go through api() (core/localBackend.ts).
// A page that serves the app elsewhere (e.g. the browser demo of the website under /demo/) sets the address
// with <meta name="dyadox-base" content="/demo">; it takes precedence over the path.
// A page that embeds the editor with its own backend (src/lib.ts) does not use these addresses for its files.
const meta = typeof document !== 'undefined' ? document.querySelector('meta[name="dyadox-base"]')?.getAttribute('content') : null;
const path = typeof location !== 'undefined' ? location.pathname : '';
const m = path.match(/^\/p\/[^/]+/);

/** '' or '/p/<id>' or the value of <meta name="dyadox-base"> (without trailing slash) */
export const BASE = meta != null ? meta.replace(/\/+$/, '') : m ? m[0] : '';

/** Path on the local server, e.g. api('/api/files') or api(`/files/${f}`). */
export const api = (p: string) => BASE + p;
