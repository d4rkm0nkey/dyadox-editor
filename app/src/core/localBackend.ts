// Backend of the local app: the dev server (vite.config.ts) or the daemon of `dyadox` (server/docsApi.ts,
// server/prefsApi.ts, server/aiApi.ts). Addresses go through api() (core/base.ts), so the same build runs under
// `/` and under `/p/<project>/`. The local server has no versions: a save always overwrites.
import { api } from './base';
import { t } from './i18n';
import type { Backend, FileEvent, KeyBinding, PrefKind, Prefs } from './backend';

/** Error text of a failed response: the local server sends { error }. */
async function errorOf(r: Response): Promise<string> {
  const j = await r.json().catch(() => ({})) as { error?: string };
  return j.error ?? `HTTP ${r.status}`;
}

async function ok(r: Response | Promise<Response>): Promise<Response> {
  const res = await r;
  if (!res.ok) throw new Error(await errorOf(res));
  return res;
}

const filePath = (path: string) => api(`/api/file?path=${encodeURIComponent(path)}`);
const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

export function localBackend(): Backend {
  return {
    fileUrl: (path) => api(`/files/${encodeURI(path)}`),

    async listFiles() {
      return (await ok(fetch(api('/api/files')))).json();
    },

    async readText(path) {
      const r = await fetch(filePath(path));
      if (r.status === 404) return null;
      return { text: await (await ok(r)).text() };
    },

    async writeText(path, text) {
      await ok(fetch(filePath(path), { method: 'PUT', body: text }));
      return { ok: true };
    },

    async writeRaw(path, bytes) {
      const r = await fetch(api(`/api/raw?path=${encodeURIComponent(path)}`), { method: 'PUT', body: bytes as BodyInit });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? t('editor.httpError', { status: r.status }));
    },

    async remove(path) {
      await fetch(filePath(path), { method: 'DELETE' });
    },

    async rename(from, to) {
      await ok(fetch(api('/api/rename'), json({ from, to })));
    },

    async mkdir(path) {
      await fetch(api('/api/mkdir'), json({ path }));
    },

    // In the dev server via the HMR WebSocket (does not occupy a separate HTTP connection per tab), otherwise via
    // server-sent events. The local server sends every change and never misses one, so there is no reset.
    subscribe(on) {
      const handle = (e: FileEvent) => on.file(e);
      if (import.meta.hot) {
        import.meta.hot.on('dyadox:fs', handle);
        return () => import.meta.hot?.off('dyadox:fs', handle);
      }
      const source = new EventSource(api('/api/events'));
      source.onmessage = (ev) => handle(JSON.parse(ev.data) as FileEvent);
      return () => source.close();
    },

    prefs: {
      async load() {
        const r = await fetch(api('/api/prefs'));
        if (!r.ok) throw new Error(t('core.prefsUnreadable', { status: r.status }));
        const j = await r.json() as Record<PrefKind, Prefs> & { paths?: Record<PrefKind, string>; errors?: Record<PrefKind, string> };
        return { data: { settings: j.settings, state: j.state, project: j.project }, paths: j.paths, errors: j.errors };
      },
      async save(kind, patch) {
        const r = await fetch(api(`/api/prefs?kind=${kind}`), { method: 'POST', body: JSON.stringify(patch) });
        if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? t('core.prefsError', { status: r.status }));
      },
      saveOnExit(kind, patch) {
        navigator.sendBeacon(api(`/api/prefs?kind=${kind}`), new Blob([JSON.stringify(patch)], { type: 'application/json' }));
      },
    },

    keyBindings: {
      async load() {
        const r = await fetch(api('/api/keybindings'));
        const j = await r.json() as { path: string; bindings: KeyBinding[]; error?: string };
        return { list: Array.isArray(j.bindings) ? j.bindings : [], path: j.path, error: j.error };
      },
      async save(list) {
        const r = await fetch(api('/api/keybindings'), { method: 'PUT', body: JSON.stringify(list, null, 2) });
        if (!r.ok) throw new Error(t('core.keysSaveFailed', { status: r.status }));
      },
    },

    service: (path) => api(path),
  };
}
