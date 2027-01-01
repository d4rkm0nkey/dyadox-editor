// HTTP interface for settings and state (files see prefs.ts).
//   GET  /api/prefs                     → { settings, state, project, paths, errors }
//   POST /api/prefs?kind=settings|…     → patch { key: value | null }
// POST instead of PATCH, so that navigator.sendBeacon can still save when the window closes.
//
// The handler does not depend on Vite, so that the standalone server can use it as well.
import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { PREF_KINDS, PrefsError, patchPrefs, prefsFile, readPrefs, type PrefKind, type Prefs } from './prefs';
import { t } from '../src/core/i18n/index';
import { fromForm } from './requests';

type Next = () => void;

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

export function prefsHandler(projectRoot: string) {
  return async (req: IncomingMessage, res: ServerResponse, next: Next) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/api/prefs') return next();
    try {
      // Otherwise a form in the docs could allow the scripts of its own folder
      if (fromForm(req)) return send(res, 403, { error: t('cli.serverForm') });
      if (req.method === 'GET') {
        const out: Record<string, unknown> = { paths: {}, errors: {} };
        for (const kind of PREF_KINDS) {
          const file = prefsFile(kind, projectRoot);
          (out.paths as Record<string, string>)[kind] = file;
          try {
            out[kind] = await readPrefs(file);
          } catch (e) {
            out[kind] = {};
            (out.errors as Record<string, string>)[kind] = (e as Error).message;
          }
        }
        return send(res, 200, out);
      }
      if (req.method === 'POST') {
        const kind = url.searchParams.get('kind') as PrefKind;
        if (!PREF_KINDS.includes(kind)) return send(res, 400, { error: t('cli.prefsUnknownKind', { kind }) });
        const patch = JSON.parse(await readBody(req)) as Prefs;
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return send(res, 400, { error: t('cli.expectedJsonObject') });
        await patchPrefs(prefsFile(kind, projectRoot), patch);
        return send(res, 200, { ok: true });
      }
      return send(res, 405, { error: t('cli.methodNotAllowed') });
    } catch (e) {
      return send(res, e instanceof PrefsError ? 409 : 500, { error: (e as Error).message });
    }
  };
}

export function prefsApi(projectRoot: string): Plugin {
  return {
    name: 'dyadox-prefs-api',
    configureServer(server) {
      server.middlewares.use(prefsHandler(projectRoot));
    },
  };
}
