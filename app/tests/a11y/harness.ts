// Test harness for the accessibility tests (tests/a11y.test.ts): serves the built frontend (dist/) together with the
// docs API for a temporary copy of a fixture folder and opens it in a headless Chromium via Playwright.
// Unlike server/render.ts the server also accepts writes, so the full editor works.
import fs, { createReadStream } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { docsHandler } from '../../server/docsApi';
import { prefsHandler } from '../../server/prefsApi';
import { folderTrusted } from '../../server/prefs';
import { fsStorage } from '../../server/storage/fsStorage';
import { findRenderBrowser } from '../../server/browser';
import { getLocale, setLocale, t } from '../../src/core/i18n/index';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

export interface Harness {
  base: string;
  root: string;
  browser: Browser;
  /**
   * New page in the given UI language and color scheme, already navigated to `hash` (e.g. '#/Einstieg.md').
   * `mode` sets the page view (default: edit); the view belongs to the window and a new context starts with the default, so it is clicked when needed.
   */
  open(hash: string, o?: { locale?: 'de' | 'en'; dark?: boolean; mode?: 'edit' | 'read'; scale?: number }): Promise<Page>;
  close(): Promise<void>;
}

/**
 * Element of the shown graph drawing: a redraw builds the new drawing hidden next to the old one until it is done,
 * so for a moment there are two of each element.
 */
export const shownNode = (id: string) => `.sd-graph:not([style*="visibility: hidden"]) .sd-node[data-id="${id}"]`;

/** Why the browser tests cannot run, or null if they can. */
export function skipReason(distDir: string): string | null {
  if (!findRenderBrowser()) return 'no Chromium found';
  if (!fs.existsSync(path.join(distDir, 'index.html'))) return 'frontend not built (npm run build)';
  return null;
}

export async function startHarness(distDir: string, fixture: string): Promise<Harness> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-a11y-'));
  fs.cpSync(fixture, root, { recursive: true });
  // Settings and state into the temporary folder: the tests switch views and must not touch the user's
  // ~/.config/dyadox/settings.json or ~/.local/state/dyadox (server/prefs.ts reads these variables on every call)
  const env = { XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, XDG_STATE_HOME: process.env.XDG_STATE_HOME };
  // (outside the docs folder, which would otherwise show them in the page tree)
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-a11y-home-'));
  process.env.XDG_CONFIG_HOME = path.join(home, 'config');
  process.env.XDG_STATE_HOME = path.join(home, 'state');
  // The question about writing (core/writing.ts) counts as answered; tests/writing.test.ts asks it on purpose
  fs.mkdirSync(path.join(home, 'state', 'dyadox'), { recursive: true });
  fs.writeFileSync(path.join(home, 'state', 'dyadox', 'state.json'), JSON.stringify({ 'writing.asked': true }));
  const docs = docsHandler(fsStorage(root), () => folderTrusted(root));
  const prefs = prefsHandler(root);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const notFound = () => { res.statusCode = 404; res.end(); };
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/files/')) {
      if (url.pathname === '/api/prefs') return void prefs(req, res, notFound);
      return void docs.handle(req, res, notFound);
    }
    const file = path.join(distDir, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return notFound();
    res.setHeader('Content-Type', MIME[path.extname(file)] ?? 'application/octet-stream');
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const browser = await chromium.launch({ executablePath: findRenderBrowser()! });
  return {
    base, root, browser,
    async open(hash, o = {}) {
      const locale = o.locale ?? 'de';
      const ctx = await browser.newContext({ locale, colorScheme: o.dark ? 'dark' : 'light', viewport: { width: 1400, height: 900 }, deviceScaleFactor: o.scale ?? 1 });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => console.log(`a11y: page error: ${e.message}`));
      await page.goto(`${base}?ui=${locale}${hash}`);
      // The page holds an event stream open (file watching), so "network idle" never comes. Wait for the editor
      // and then for diagrams to finish their (asynchronous) layout.
      await page.locator('main .cm-content').first().waitFor();
      const was = getLocale();
      setLocale(locale);
      const [group, button] = [t('editor.viewModes'), (o.mode ?? 'edit') === 'edit' ? t('common.edit') : t('editor.modeRead')];
      setLocale(was);
      const view = page.getByRole('group', { name: group }).getByRole('button', { name: button, exact: true });
      if (await view.getAttribute('aria-pressed') !== 'true') await view.click();
      await page.waitForTimeout(1500);
      return page;
    },
    async close() {
      await browser.close();
      docs.close();
      server.closeAllConnections?.();
      server.close();
      fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
      for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    },
  };
}
