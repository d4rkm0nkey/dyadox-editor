// `dyadox render <file>`: draws a page, a .viz file or a block of it as PNG and reports
// layout findings. For the duration of the command a small
// read-only server runs (127.0.0.1, random path), and an installed Chromium browser opens the
// built frontend in render mode (src/renderMode.ts). So it is drawn exactly as in the app.
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { docsHandler } from './docsApi';
import { prefsHandler } from './prefsApi';
import { fsStorage } from './storage/fsStorage';
import { pathToWrite } from './storage/inside';
import { Cdp } from './cdp';
import { findRenderBrowser } from './browser';
import { t, getLocale } from '../src/core/i18n/index';

/** block 0: applies to the theme, not to one diagram (pairs --x-fill / --x-ink) */
export interface Finding { kind: 'overlap' | 'clipped' | 'too-wide' | 'contrast'; block: number; message: string }
interface Outcome {
  ok: boolean; rect: { x: number; y: number; width: number; height: number }; blocks: number;
  findings: Finding[]; errors: string[]; pending: string[]; broken: string[]; exported?: Exported;
  /** Scripts of the page that did not run because they are not allowed (RenderOptions.scripts) */
  blockedScripts: number;
}
export interface Mark { added?: string[]; changed?: string[]; removed?: string[]; edgesAdded?: string[][]; edgesChanged?: string[][]; edgesRemoved?: string[][] }
export interface RenderOptions {
  file: string; block?: number; theme?: 'light' | 'dark'; width?: number; scale?: number; out?: string;
  /** Instead of block: the diagram whose tag starts at this position of the file (CRLF counted as LF) */
  at?: number;
  /** Mark elements and connections in color (dyadox diff) */
  mark?: Mark;
  /** Deliver static HTML of the page instead of an image (dyadox build) */
  export?: boolean;
  /** Document language of the page (dyadox build); passed to the render mode as `lang` */
  lang?: string;
  /**
   * Run the scripts in the docs. They can read every text file up to the Git root and send it anywhere, so only if the
   * user has allowed it: with --allow-scripts or for this folder in the app (folderTrusted in prefs.ts).
   */
  scripts?: boolean;
}
export interface Exported { html: string; sheets: string[]; pageCss: string; title: string }
export interface RenderResult extends Omit<Outcome, 'rect' | 'ok'> { file: string; png: string; width: number; height: number; exported?: Exported }

const PAD = 24;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.wasm': 'application/wasm',
};

/** Default path: .dyadox/render/<file>[-block<n>][-dark].png (listed in .gitignore, see dyadox init). */
export function defaultPng(root: string, o: RenderOptions): string {
  return path.join(root, '.dyadox', 'render', `${o.file}${o.block ? `-block${o.block}` : ''}${o.theme === 'dark' ? '-dark' : ''}.png`);
}

async function startServer(root: string, distDir: string, scripts: boolean) {
  const token = randomBytes(12).toString('hex');
  const docs = docsHandler(fsStorage(root), () => scripts);
  const prefs = prefsHandler(root);
  const send = (res: ServerResponse, code: number, body: string) => { res.statusCode = code; res.end(body); };
  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    // Read only: the render mode writes nothing, and this way nothing else can be written either
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, t('cli.serverReadOnly'));
    const url = new URL(req.url ?? '/', 'http://x');
    const prefix = `/p/${token}`;
    if (!url.pathname.startsWith(prefix + '/')) return send(res, 404, t('cli.serverNotFound'));
    const rest = url.pathname.slice(prefix.length);
    const sub = rest.slice(1);
    if (sub.startsWith('api/') || sub.startsWith('files/')) {
      req.url = rest + url.search;
      const next = () => send(res, 404, t('cli.serverUnknownCall'));
      if (rest === '/api/prefs') return void prefs(req, res, next);
      return void docs.handle(req, res, next);
    }
    const file = path.join(distDir, path.normalize('/' + (sub || 'index.html')));
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return send(res, 404, t('cli.serverNotFound'));
    res.setHeader('Content-Type', MIME[path.extname(file)] ?? 'application/octet-stream');
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}${`/p/${token}`}/`,
    close: () => { docs.close(); server.closeAllConnections?.(); server.close(); },
  };
}

/** One browser for several images, one read server per docs folder (e.g. before and after for dyadox diff). */
export interface Renderer { render(root: string, o: RenderOptions): Promise<RenderResult>; close(): void }

export async function openRenderer(distDir: string): Promise<Renderer> {
  if (!existsSync(path.join(distDir, 'index.html'))) throw new Error(t('cli.renderFrontendMissing', { dir: distDir }));
  const exe = findRenderBrowser();
  if (!exe) {
    throw new Error(t('cli.renderNoBrowser'));
  }
  const cdp = await Cdp.launch(exe);
  // The promise, not the server: calls at the same time for a new folder share one server
  const servers = new Map<string, ReturnType<typeof startServer>>();
  return {
    async render(root, o) {
      const key = `${o.scripts ? 'scripts' : ''}:${root}`;
      let server = servers.get(key);
      if (!server) {
        server = startServer(root, distDir, !!o.scripts);
        servers.set(key, server);
        server.catch(() => servers.delete(key));
      }
      return renderWith(cdp, (await server).base, root, o);
    },
    close() {
      cdp.close();
      for (const s of servers.values()) s.then((x) => x.close(), () => {});
    },
  };
}

/** One image: start the browser, draw, quit. */
export async function renderPage(root: string, distDir: string, o: RenderOptions): Promise<RenderResult> {
  const r = await openRenderer(distDir);
  try { return await r.render(root, o); } finally { r.close(); }
}

async function renderWith(cdp: Cdp, base: string, root: string, o: RenderOptions): Promise<RenderResult> {
  const width = o.width ?? 900;
  const scale = o.scale ?? 1;
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  let off = () => {};
  try {
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const s = (method: string, params: object = {}, timeout?: number) => cdp.send(method, params, sessionId, timeout);
    // Record errors in the frontend (they help when drawing fails)
    const consoleErrors: string[] = [];
    off = cdp.on((method, params, sid) => {
      if (sid !== sessionId) return;
      if (method === 'Runtime.exceptionThrown') consoleErrors.push(params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text ?? t('common.error'));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- console arguments of the DevTools protocol are untyped JSON
      if (method === 'Runtime.consoleAPICalled' && params.type === 'error') consoleErrors.push(params.args.map((a: any) => a.value ?? a.description ?? '').join(' '));
    });
    await s('Runtime.enable');
    await s('Page.enable');
    await s('Emulation.setDeviceMetricsOverride', { width: width + 2 * PAD, height: 900, deviceScaleFactor: scale, mobile: false });
    await s('Emulation.setEmulatedMedia', { media: 'screen', features: [{ name: 'prefers-color-scheme', value: o.theme === 'dark' ? 'dark' : 'light' }] });
    const q = new URLSearchParams({
      // UI language of this process, so findings and errors come back in the language of the CLI
      render: o.file, width: String(width), ui: getLocale(),
      ...(o.block ? { block: String(o.block) } : {}),
      ...(o.at !== undefined ? { at: String(o.at) } : {}),
      ...(o.mark ? { mark: JSON.stringify(o.mark) } : {}),
      ...(o.export ? { export: '1' } : {}),
      ...(o.lang ? { lang: o.lang } : {}),
    });
    if (o.scripts) await s('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__sdAllowScripts = true;' });
    await s('Page.navigate', { url: `${base}?${q}` });
    const ev = await s('Runtime.evaluate', {
      expression: `new Promise((resolve, reject) => {
        const until = Date.now() + 45000;
        const t = setInterval(() => {
          if (window.__sdRender) { clearInterval(t); window.__sdRender.then(resolve, (e) => reject(String(e && e.message || e))); }
          else if (Date.now() > until) { clearInterval(t); reject(${JSON.stringify(t('cli.renderModeNoStart', { state: '%STATE%', path: '%PATH%' }))}.replace('%STATE%', document.readyState).replace('%PATH%', location.pathname)); }
        }, 50);
      })`,
      awaitPromise: true, returnByValue: true,
    }, 90000);
    if (ev.exceptionDetails) {
      const msg = ev.exceptionDetails.exception?.value ?? ev.exceptionDetails.exception?.description ?? ev.exceptionDetails.text;
      throw new Error(`${msg}${consoleErrors.length ? `\n${consoleErrors.slice(0, 3).join('\n')}` : ''}`);
    }
    const out = ev.result.value as Outcome;
    const base0 = { file: o.file, blocks: out.blocks, findings: out.findings, errors: [...out.errors, ...consoleErrors], pending: out.pending, broken: out.broken, blockedScripts: out.blockedScripts };
    if (o.export) return { ...base0, png: '', width: 0, height: 0, exported: out.exported };
    // Wide diagrams: make the window wide enough for the image to show everything (the page itself keeps its width)
    if (out.rect.x + out.rect.width > width + 2 * PAD) {
      await s('Emulation.setDeviceMetricsOverride', { width: Math.ceil(out.rect.x + out.rect.width), height: 900, deviceScaleFactor: scale, mobile: false });
    }
    const shot = await s('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...out.rect, scale: 1 } });
    const png = o.out ? path.resolve(o.out) : defaultPng(root, o);
    // The default is inside the docs, where a repo can have put a link; the path of `out` is the user's
    const to = o.out ? png : pathToWrite(root, path.relative(root, png));
    mkdirSync(path.dirname(to), { recursive: true });
    writeFileSync(to, Buffer.from(shot.data, 'base64'));
    return {
      file: o.file, png, width: Math.round(out.rect.width * scale), height: Math.round(out.rect.height * scale),
      blocks: out.blocks, findings: out.findings, errors: [...out.errors, ...consoleErrors], pending: out.pending, broken: out.broken, blockedScripts: out.blockedScripts,
    };
  } finally {
    off();
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
  }
}

const KIND = { overlap: 'cli.renderOverlap', clipped: 'cli.renderClipped', 'too-wide': 'cli.renderTooWide', contrast: 'cli.renderContrast' } as const satisfies Record<Finding['kind'], string>;

export function formatRender(r: RenderResult, cwd: string): string {
  const rel = path.relative(cwd, r.png);
  const shown = !rel || rel.startsWith('../../') ? r.png : rel;
  const lines = [`${shown}  (${r.width} × ${r.height} px, ${t('cli.renderBlocks', { n: r.blocks })})`];
  const error = t('common.error').padEnd(13);
  for (const e of r.errors) lines.push(`  ${error} ${e.replace(/\s+/g, ' ')}`);
  for (const p of r.pending) lines.push(`  ${error} ${t('cli.renderPending', { block: p })}`);
  for (const b of r.broken) lines.push(`  ${error} ${t('cli.renderBroken', { src: b })}`);
  for (const f of r.findings) lines.push(`  ${t(KIND[f.kind]).padEnd(13)} ${f.block ? `${t('cli.renderBlock', { n: f.block })}: ` : ''}${f.message}`);
  if (lines.length === 1) lines.push(`  ${t('cli.renderNoFindings')}`);
  if (r.blockedScripts) lines.push('', t('cli.scriptsBlocked', { files: r.file }));
  return lines.join('\n') + '\n';
}
