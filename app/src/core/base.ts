// Address of the project. In the dev server everything is under `/`, in the daemon each project under `/p/<id>/`
// (server/daemon.ts). All calls to the server therefore go through api().
// A page that embeds the editor elsewhere (e.g. the browser demo of the website under /demo/) sets the address
// with <meta name="dyadox-base" content="/demo">; it takes precedence over the path.
//
// In the Dyadox Hub the editor runs under /edit/<space>/ and edits that space. api() then maps the paths of the
// local server onto the hub's API (/api/spaces/<space>/…), and writes need the headers from writeHeaders().
const meta = typeof document !== 'undefined' ? document.querySelector('meta[name="dyadox-base"]')?.getAttribute('content') : null;
const path = typeof location !== 'undefined' ? location.pathname : '';
const m = path.match(/^\/p\/[^/]+/);
const hub = meta == null ? path.match(/^\/edit\/([^/]+)/) : null;

/** Slug of the hub space the editor edits, or null outside the hub. */
export const HUB_SPACE: string | null = hub ? decodeURIComponent(hub[1]) : null;

/** '' or '/p/<id>' or the value of <meta name="dyadox-base"> (without trailing slash) */
export const BASE = meta != null ? meta.replace(/\/+$/, '') : m ? m[0] : '';

/** Id of this tab; the hub marks events of the tab's own changes with own: true. */
export const CLIENT_ID = HUB_SPACE == null ? '' : typeof crypto !== 'undefined' && 'randomUUID' in crypto
  ? crypto.randomUUID()
  : Math.random().toString(36).slice(2) + Date.now().toString(36);

/** The same path on the hub: files of the space, raw files, events. Everything else stays as it is. */
export function hubPath(p: string, space: string, client: string): string {
  const s = `/api/spaces/${encodeURIComponent(space)}`;
  if (p.startsWith('/files/')) return `${s}/raw/${p.slice('/files/'.length)}`;
  if (p === '/api/events') return `/api/events?spaces=${encodeURIComponent(space)}&client=${encodeURIComponent(client)}`;
  const q = p.indexOf('?');
  const route = q < 0 ? p : p.slice(0, q);
  const query = q < 0 ? '' : p.slice(q);
  switch (route) {
    case '/api/files': return `${s}/files${query}`;
    case '/api/file':
    case '/api/raw': return `${s}/file${query}`; // the hub stores raw and text files under the same endpoint
    case '/api/rename': return `${s}/rename${query}`;
    case '/api/mkdir': return `${s}/mkdir${query}`;
    default: return p;
  }
}

/** Path on the server, e.g. api('/api/files') or api(`/files/${f}`). */
export const api = (p: string) => HUB_SPACE != null ? hubPath(p, HUB_SPACE, CLIENT_ID) : BASE + p;

/**
 * Headers for every write: in the hub the CSRF header and the tab's id, and JSON as the content type, because the
 * hub binds JSON bodies only with it. The local server ignores them.
 */
export function writeHeaders(json = false): Record<string, string> {
  const h: Record<string, string> = json ? { 'Content-Type': 'application/json' } : {};
  if (HUB_SPACE != null) {
    h['X-Dyadox'] = '1';
    h['X-Dyadox-Client'] = CLIENT_ID;
  }
  return h;
}
