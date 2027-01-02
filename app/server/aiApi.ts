// Connection to the user's own AI (OpenAI-compatible API: Ollama, LM Studio, OpenAI,
// company proxy …). The browser only talks to this server. So there are no CORS problems, and the
// API key stays in the server.
// The settings are stored per user in ~/.config/dyadox/ai.json, not in the docs folder (otherwise the
// key would end up in the repo with Git).
// The key belongs to the server it was entered for (keyFor) and is sent to no other one, also if the address changes later.
//   GET  /api/ai/config   → { baseUrl, model, hasKey, keyFor, path }   (the key itself never goes to the browser)
//   PUT  /api/ai/config   { baseUrl, model, apiKey? }           omit apiKey = keep, "" = delete
//   GET  /api/ai/models   → { models: string[] }                (connection test)
//   POST /api/ai/chat     { messages, tools?, stream? }         → answer of the AI, streams are passed through
import type { Plugin } from 'vite';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { configDir } from './prefs';
import { t } from '../src/core/i18n/index';
import { fromForm } from './requests';
import type { IncomingMessage, ServerResponse } from 'node:http';

interface AiConfig { baseUrl: string; model: string; apiKey?: string; /** Server of the key, e.g. "https://api.openai.com" */ keyFor?: string }

export function configFile(): string {
  return path.join(configDir(), 'ai.json');
}

async function readConfig(): Promise<AiConfig> {
  const file = configFile();
  if (!existsSync(file)) return { baseUrl: '', model: '' };
  const j = JSON.parse(await fs.readFile(file, 'utf8'));
  const baseUrl = String(j.baseUrl ?? '');
  // Files of older versions or written by hand have no keyFor: there the key belongs to the address next to it
  return { baseUrl, model: String(j.model ?? ''), ...(j.apiKey ? { apiKey: String(j.apiKey), keyFor: String(j.keyFor ?? serverOf(baseUrl)) } : {}) };
}

/** Protocol, host and port of an address; '' if it is none. */
function serverOf(u: string): string {
  try { return new URL(u).origin; } catch { return ''; }
}

/** The key, if it was entered for the server that is connected now. */
const keyOf = (c: AiConfig) => (c.keyFor && c.keyFor === serverOf(c.baseUrl) ? c.apiKey : undefined);

async function writeConfig(c: AiConfig) {
  const file = configFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(c, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  await fs.chmod(file, 0o600);
}

/** Check the base address and return it without a trailing slash. */
export function normalizeBaseUrl(u: string): string {
  const url = new URL(u.trim());
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(t('cli.aiOnlyHttp'));
  return url.toString().replace(/\/+$/, '');
}

function headers(c: AiConfig): Record<string, string> {
  const key = keyOf(c);
  return { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) };
}

type Next = () => void;

/** Handler without Vite: for the dev server (aiApi) and the standalone server (daemon.ts). */
export function aiHandler() {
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
  const answer = (c: AiConfig) => ({ baseUrl: c.baseUrl, model: c.model, hasKey: !!keyOf(c), keyFor: c.keyFor ?? '', path: configFile() });
  /** Make the error text of the AI interface readable (without the key). */
  async function upstreamError(r: Response): Promise<string> {
    const t = await r.text().catch(() => '');
    try { const j = JSON.parse(t); return j.error?.message ?? j.error ?? j.message ?? t; } catch { return t.slice(0, 500) || r.statusText; }
  }

  return async (req: IncomingMessage, res: ServerResponse, next: Next) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!url.pathname.startsWith('/api/ai/')) return next();
    try {
      if (fromForm(req)) return send(res, 403, { error: t('cli.serverForm') });
      if (url.pathname === '/api/ai/config' && req.method === 'GET') {
        return send(res, 200, answer(await readConfig()));
      }
      if (url.pathname === '/api/ai/config' && req.method === 'PUT') {
        const body = JSON.parse(await readBody(req));
        const old = await readConfig();
        const baseUrl = body.baseUrl ? normalizeBaseUrl(String(body.baseUrl)) : '';
        const apiKey = String(body.apiKey ?? '').trim();
        const key = body.apiKey === undefined ? { apiKey: old.apiKey, keyFor: old.keyFor } : { apiKey, keyFor: serverOf(baseUrl) };
        // Without a server a key could never be used, and nobody would see that it is stored
        const next: AiConfig = { baseUrl, model: String(body.model ?? '').trim(), ...(key.apiKey && key.keyFor ? key : {}) };
        await writeConfig(next);
        return send(res, 200, answer(next));
      }

      const c = await readConfig();
      if (!c.baseUrl) return send(res, 400, { error: t('cli.aiNotConnected') });

      if (url.pathname === '/api/ai/models' && req.method === 'GET') {
        const r = await fetch(`${c.baseUrl}/models`, { headers: headers(c), signal: AbortSignal.timeout(10000) });
        if (!r.ok) return send(res, 502, { error: `${r.status}: ${await upstreamError(r)}` });
        const j = await r.json() as { data?: { id: string }[]; models?: { id?: string; name?: string }[] };
        const models = (j.data ?? j.models ?? []).map((m) => ('id' in m && m.id) || ('name' in m && m.name) || '').filter(Boolean);
        return send(res, 200, { models });
      }

      if (url.pathname === '/api/ai/chat' && req.method === 'POST') {
        if (!c.model) return send(res, 400, { error: t('cli.aiNoModel') });
        const body = JSON.parse(await readBody(req));
        const ctrl = new AbortController();
        // If the browser aborts (stop button), abort the request to the AI as well
        res.on('close', () => { if (!res.writableFinished) ctrl.abort(); });
        const r = await fetch(`${c.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: headers(c),
          body: JSON.stringify({ ...body, model: c.model }),
          signal: ctrl.signal,
        });
        if (!r.ok || !r.body) return send(res, 502, { error: `${r.status}: ${await upstreamError(r)}` });
        res.statusCode = 200;
        res.setHeader('Content-Type', r.headers.get('content-type') ?? 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        const reader = r.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(value);
        }
        return res.end();
      }
      return send(res, 404, { error: t('cli.serverUnknownCall') });
    } catch (e) {
      if ((e as Error).name === 'AbortError') { if (!res.writableEnded) res.end(); return; }
      const cause = (e as { cause?: { code?: string } }).cause?.code;
      const msg = cause === 'ECONNREFUSED' ? t('cli.aiRefused') : (e as Error).message;
      if (res.headersSent) { res.end(); return; }
      return send(res, 500, { error: msg });
    }
  };
}

export function aiApi(): Plugin {
  return {
    name: 'dyadox-ai-api',
    configureServer(server) {
      server.middlewares.use(aiHandler());
    },
  };
}
