// Address of the project. In the dev server everything is under `/`, in the daemon each project under `/p/<id>/`
// (server/daemon.ts). All calls to the server therefore go through api().
// A page that embeds the editor elsewhere (e.g. the browser demo of the website under /demo/) sets the address
// with <meta name="dyadox-base" content="/demo">; it takes precedence over the path.
const meta = typeof document !== 'undefined' ? document.querySelector('meta[name="dyadox-base"]')?.getAttribute('content') : null;
const m = typeof location !== 'undefined' ? location.pathname.match(/^\/p\/[^/]+/) : null;

/** '' or '/p/<id>' or the value of <meta name="dyadox-base"> (without trailing slash) */
export const BASE = meta != null ? meta.replace(/\/+$/, '') : m ? m[0] : '';

/** Path on the server, e.g. api('/api/files') or api(`/files/${f}`). */
export const api = (p: string) => BASE + p;
