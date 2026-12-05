// Find Chromium-like browsers: for the app window (cli.ts) and for `superdoc render` (render.ts).
// No browser of our own in the package: whatever is installed is used (Chrome, Edge, Chromium, Brave, Vivaldi),
// for render additionally a Chromium from the Playwright cache, if present.
import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function onPath(cmd: string): string | null {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    for (const e of exts) {
      const f = path.join(dir, cmd + e);
      if (existsSync(f)) return f;
    }
  }
  return null;
}

/** Installed browser for the app window (SUPERDOC_BROWSER takes precedence). */
export function findAppBrowser(): string | null {
  if (process.env.SUPERDOC_BROWSER) return process.env.SUPERDOC_BROWSER;
  if (process.platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      '/Applications/Vivaldi.app/Contents/MacOS/Vivaldi',
    ].find((f) => existsSync(f)) ?? null;
  }
  if (process.platform === 'win32') {
    const roots = [process.env['PROGRAMFILES'], process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean) as string[];
    for (const r of roots) {
      for (const f of ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe']) {
        if (existsSync(path.join(r, f))) return path.join(r, f);
      }
    }
    return null;
  }
  for (const c of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser', 'vivaldi', 'vivaldi-stable']) {
    const f = onPath(c);
    if (f) return f;
  }
  return ['/opt/google/chrome/chrome', '/opt/microsoft/msedge/msedge', '/opt/vivaldi/vivaldi'].find((f) => existsSync(f)) ?? null;
}

/** Chromium from the Playwright cache (headless_shell preferred, newest version first). */
function playwrightChromium(): string | null {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH
    ?? (process.platform === 'darwin' ? path.join(os.homedir(), 'Library/Caches/ms-playwright')
      : process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright')
      : path.join(os.homedir(), '.cache/ms-playwright'));
  let dirs: string[];
  try { dirs = readdirSync(cache); } catch { return null; }
  const version = (d: string) => Number(d.split('-').pop()) || 0;
  const pick = (prefix: string) => dirs.filter((d) => d.startsWith(prefix + '-')).sort((a, b) => version(b) - version(a));
  const candidates = [
    ...pick('chromium_headless_shell').flatMap((d) => ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell', 'chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-linux/headless_shell'].map((f) => path.join(cache, d, f))),
    ...pick('chromium').flatMap((d) => ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-win/chrome.exe', 'chrome-win64/chrome.exe'].map((f) => path.join(cache, d, f))),
  ];
  return candidates.find((f) => existsSync(f)) ?? null;
}

/** Browser for `superdoc render`: SUPERDOC_RENDER_BROWSER, then as for the app window (without Vivaldi), then Playwright. */
export function findRenderBrowser(): string | null {
  if (process.env.SUPERDOC_RENDER_BROWSER) return process.env.SUPERDOC_RENDER_BROWSER;
  // Vivaldi works for the app window, but without a window (headless) it answers no DevTools commands
  const app = findAppBrowser();
  return (app && !/vivaldi/i.test(app) ? app : null) ?? playwrightChromium();
}
