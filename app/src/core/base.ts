// Address of the project. In the dev server everything is under `/`, in the daemon each project under `/p/<id>/`
// (server/daemon.ts). All calls to the server therefore go through api().
const m = typeof location !== 'undefined' ? location.pathname.match(/^\/p\/[^/]+/) : null;

/** '' or '/p/<id>' (without trailing slash) */
export const BASE = m ? m[0] : '';

/** Path on the server, e.g. api('/api/files') or api(`/files/${f}`). */
export const api = (p: string) => BASE + p;
