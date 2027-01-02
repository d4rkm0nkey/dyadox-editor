// Drives the built app in its real web view: a small WebDriver client for tauri-driver (which starts WebKitWebDriver
// and the app), and xdotool for what lies outside the page, the native menu and dialogs. Needs a display (xvfb-run), a session bus
// (dbus-run-session) and a window manager, see run.mjs.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export { sleep };

const PORT = 4444;
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';

// (tsx compiles named inner functions with a helper `__name`, which the page does not have)
async function http<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(`http://127.0.0.1:${PORT}${url}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  const { value } = await r.json() as { value: T & { error?: string; message?: string } };
  if (!r.ok) throw new Error(`${method} ${url}: ${value?.error} ${value?.message}`);
  return value;
}

/** Waits until `check` returns something truthy. */
export async function until<T>(what: string, check: () => Promise<T> | T, timeout = 10_000): Promise<NonNullable<T>> {
  const end = Date.now() + timeout;
  let last: unknown;
  while (Date.now() < end) {
    try {
      const v = await check();
      if (v) return v;
      last = v;
    } catch (e) {
      last = e;
    }
    await sleep(40);
  }
  throw new Error(`Timeout: ${what} (last: ${last instanceof Error ? last.message : JSON.stringify(last)})`);
}

/** Folders of one run: documents, and a home of its own, so that no setting and no trash of the computer is touched. */
export class Place {
  readonly dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dyadox-ui-'));
  readonly home = path.join(this.dir, 'home');
  readonly docs = path.join(this.dir, 'docs');
  readonly config = path.join(this.home, '.config/dev.dyadox.desktop');

  constructor(files: Record<string, string | Uint8Array> = {}) {
    fs.mkdirSync(this.home);
    fs.mkdirSync(this.docs);
    for (const [name, content] of Object.entries(files)) this.write(name, content);
  }

  path(name: string) { return path.join(this.docs, name); }
  read(name: string) { return fs.readFileSync(this.path(name), 'utf8'); }
  bytes(name: string) { return fs.readFileSync(this.path(name)); }
  write(name: string, content: string | Uint8Array) {
    fs.mkdirSync(path.dirname(this.path(name)), { recursive: true });
    fs.writeFileSync(this.path(name), content);
  }
  settings(values: Record<string, unknown>) {
    fs.mkdirSync(this.config, { recursive: true });
    fs.writeFileSync(path.join(this.config, 'settings.json'), JSON.stringify(values));
  }
  app(): { recent: { path: string; kind: string }[]; windows: { path: string; kind: string; page?: string }[]; restore: boolean } {
    return JSON.parse(fs.readFileSync(path.join(this.config, 'app.json'), 'utf8'));
  }
  env(): NodeJS.ProcessEnv {
    return { ...process.env, HOME: this.home, XDG_CONFIG_HOME: '', XDG_DATA_HOME: '', XDG_CACHE_HOME: path.join(this.home, '.cache'), LANG: 'C.UTF-8', LC_ALL: '' };
  }
  /** Web processes may still write to their cache for a moment. */
  remove() { fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
}

export const binary = process.env.DYADOX_DESKTOP_BINARY ?? path.join(process.env.CARGO_TARGET_DIR ?? path.join(import.meta.dirname, '../src-tauri/target'), 'release/dyadox-desktop');
export const shots = path.join(import.meta.dirname, '../bundle/screenshots');

export const xdo = (...args: string[]) => execFileSync('xdotool', args, { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C.UTF-8' } }).trim();

/**
 * Ids of the visible windows whose title contains `title`. xdotool looks at one window after the other and gives up with an
 * X error if one of them closes meanwhile. That does not mean that there is none, so it looks again.
 */
export function windowsTitled(title: string): string[] {
  for (let tries = 1; ; tries++) {
    try {
      return execFileSync('xdotool', ['search', '--onlyvisible', '--name', title], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C.UTF-8' }, stdio: 'pipe' }).split('\n').filter(Boolean);
    } catch (e) {
      // Without a match it ends with an error as well, but says nothing
      if (!(e as { stderr: string }).stderr.includes('X Error')) return [];
      if (tries === 50) throw e;
    }
  }
}

export class App {
  private constructor(readonly place: Place, private driver: ChildProcess, private session: string, readonly log: () => string) {}

  static async start(place: Place, args: string[] = [], env: NodeJS.ProcessEnv = {}): Promise<App> {
    let out = '';
    const driver = spawn('tauri-driver', ['--port', String(PORT)], { env: { ...place.env(), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    driver.stdout!.on('data', (d) => { out += d; });
    driver.stderr!.on('data', (d) => { out += d; });
    await until('tauri-driver', () => fetch(`http://127.0.0.1:${PORT}/status`).then((r) => r.ok));
    try {
      const { sessionId } = await http<{ sessionId: string }>('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application: binary, args } } } });
      const app = new App(place, driver, sessionId, () => out);
      await http('POST', `/session/${sessionId}/timeouts`, { script: 20_000 });
      return app;
    } catch (e) {
      driver.kill();
      throw new Error(`${(e as Error).message}\n${out}`, { cause: e });
    }
  }

  private call<T>(method: string, url: string, body?: unknown) { return http<T>(method, `/session/${this.session}${url}`, body); }

  /** Runs a function in the page; its result comes back as JSON. */
  eval<T, A extends unknown[]>(fn: (...args: A) => T, ...args: A): Promise<Awaited<T>> {
    return this.call('POST', '/execute/async', {
      script: `const __name = (f) => f; const done = arguments[arguments.length - 1]; Promise.resolve().then(() => (${fn.toString()})(...Array.from(arguments).slice(0, -1))).then((v) => done({ v }), (e) => done({ e: String(e && e.stack || e) }));`,
      args,
    }).then((r) => {
      const { v, e } = r as { v: Awaited<T>; e?: string };
      if (e) throw new Error(e);
      return v;
    });
  }

  handles() { return this.call<string[]>('GET', '/window/handles'); }
  switchTo(handle: string) { return this.call('POST', '/window', { handle }); }
  resize(width: number, height: number) { return this.call('POST', '/window/rect', { width, height }); }
  /**
   * Waits until the window in front shows something below its menu, and says how long that took. The page is there before
   * it: on a computer with much to do the first drawing comes seconds later, until then only the plain areas are seen.
   */
  async drawn() {
    const start = Date.now();
    await until('something is drawn in the window', () => {
      let at: Record<string, string>;
      try {
        at = Object.fromEntries(xdo('getactivewindow', 'getwindowgeometry', '--shell').trim().split('\n').map((l) => l.split('=')));
      } catch { return false; }
      const crop = `${at.WIDTH}x${Number(at.HEIGHT) - 60}+${at.X}+${Number(at.Y) + 40}`;
      // Plain areas with round corners have about 40 colours, text has hundreds
      return Number(execFileSync('import', ['-window', 'root', '-crop', crop, '-format', '%k', 'info:']).toString()) > 100;
    }, 20_000);
    return Date.now() - start;
  }
  /** Window as the system shows it, with title bar and menu, unlike the screenshot of WebDriver. */
  async shot(name: string, drawn = !name.startsWith('failed-')) {
    if (drawn) await this.drawn();
    // A change of the page is drawn a moment later
    await sleep(900);
    fs.mkdirSync(shots, { recursive: true });
    execFileSync('import', ['-window', 'root', path.join(shots, `${name}.png`)]);
  }

  /** First visible element that matches, also inside shadow roots; `text`: that contains this text. */
  async find(selector: string, text?: string): Promise<{ id: string; click(...held: string[]): Promise<void>; box(): Promise<{ x: number; y: number; width: number; height: number }> }> {
    const el = await until(`${selector}${text ? ` "${text}"` : ''}`, () => this.call<Record<string, string> | null>('POST', '/execute/sync', { script: `const __name = (f) => f; return (${pick.toString()})(...arguments)`, args: [selector, text ?? null] }));
    const box = () => this.call<{ x: number; y: number; width: number; height: number }>('POST', '/execute/sync', { script: 'arguments[0].scrollIntoView({ block: "nearest" }); const r = arguments[0].getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };', args: [el] });
    return {
      id: el[ELEMENT],
      box,
      click: async (...held) => { const b = await box(); await this.mouse([[b.x + b.width / 2, b.y + b.height / 2]], held); },
    };
  }
  has(selector: string, text?: string) {
    return this.call<unknown>('POST', '/execute/sync', { script: `const __name = (f) => f; return !!(${pick.toString()})(...arguments)`, args: [selector, text ?? null] });
  }
  /** Text of the page, with what is rendered inside shadow roots. */
  text() { return this.eval(readAll); }
  async see(text: string, timeout?: number) { await until(`text "${text}"`, async () => (await this.text()).includes(text), timeout); }

  /** Presses at the first point, moves over the others and releases. */
  async mouse(points: [number, number][], held: string[] = []) {
    const move = ([x, y]: [number, number], duration = 0) => ({ type: 'pointerMove', duration, x: Math.round(x), y: Math.round(y) });
    const keys = (type: string) => this.call('POST', '/actions', { actions: [{ type: 'key', id: 'keys', actions: held.map((value) => ({ type, value })) }] });
    if (held.length) await keys('keyDown');
    await this.call('POST', '/actions', { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [move(points[0]), { type: 'pointerDown', button: 0 }, ...points.slice(1).map((p) => move(p, 60)), { type: 'pointerUp', button: 0 }] }] });
    if (held.length) await keys('keyUp');
  }
  /** Keys as WebDriver names them, all pressed together: `keys('\uE009', 'k')` is Ctrl+K. */
  async keys(...keys: string[]) {
    await this.call('POST', '/actions', { actions: [{ type: 'key', id: 'keys', actions: [...keys.map((value) => ({ type: 'keyDown', value })), ...[...keys].reverse().map((value) => ({ type: 'keyUp', value }))] }] });
  }
  async type(text: string) {
    await this.call('POST', '/actions', { actions: [{ type: 'key', id: 'keys', actions: [...text].flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }]) }] });
  }

  /** Ends the app however it is doing, and the driver. */
  async stop() {
    await Promise.race([this.call('DELETE', '').catch(() => {}), sleep(3000)]);
    this.driver.kill();
    await until('the app is gone', () => { try { execFileSync('pgrep', ['-x', 'dyadox-desktop']); return false; } catch { return true; } }, 4000).catch(() => { try { execFileSync('pkill', ['-9', '-x', 'dyadox-desktop']); } catch { /* gone */ } });
    await sleep(100);
  }
}

export const KEY = { ctrl: '\uE009', shift: '\uE008', alt: '\uE00A', enter: '\uE007', escape: '\uE00C', end: '\uE010', home: '\uE011', down: '\uE015', up: '\uE013', left: '\uE012', right: '\uE014', delete: '\uE017', backspace: '\uE003', tab: '\uE004', f2: '\uE032' };

/** Starts the program a second time, as the file manager or a shell does. */
export function startAgain(place: Place, args: string[], cwd = place.docs, env: NodeJS.ProcessEnv = {}, program = binary) {
  return new Promise<{ code: number | null; ms: number }>((resolve) => {
    const start = Date.now();
    const p = spawn(program, args, { env: { ...place.env(), ...env }, cwd, stdio: 'ignore' });
    p.on('close', (code) => resolve({ code, ms: Date.now() - start }));
  });
}

// --- These run in the page ---

function pick(selector: string, text: string | null): Element | null {
  const walk = (root: Document | ShadowRoot): Element | null => {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      if (el.matches(selector) && (text === null || (el.textContent ?? '').includes(text)) && el.getClientRects().length) {
        // the innermost one with this text
        const inner = text === null ? null : Array.from(el.querySelectorAll(selector)).find((c) => (c.textContent ?? '').includes(text) && c.getClientRects().length);
        return inner ?? el;
      }
      if (el.shadowRoot) { const hit = walk(el.shadowRoot); if (hit) return hit; }
    }
    return null;
  };
  return walk(document);
}

function readAll(): string {
  const read = (root: Node): string => {
    let out = '';
    for (const n of Array.from(root.childNodes)) {
      if (n instanceof Text) out += n.data;
      if (n instanceof Element && !['STYLE', 'SCRIPT'].includes(n.tagName)) out += (n.shadowRoot ? read(n.shadowRoot) : '') + read(n) + (getComputedStyle(n).display === 'inline' ? '' : '\n');
    }
    return out;
  };
  return read(document.body);
}
