// Smallest necessary client for the Chrome DevTools Protocol over a pipe (--remote-debugging-pipe):
// messages are JSON, separated by a null byte, on file descriptors 3 (to Chrome) and 4 (from Chrome).
// So `dyadox render` needs neither WebSocket nor Playwright or Puppeteer.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { t } from '../src/core/i18n/index';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers of the DevTools protocol are untyped JSON
type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; method: string };

export class Cdp {
  private id = 0;
  private pending = new Map<number, Pending>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- event parameters of the DevTools protocol are untyped JSON
  private listeners = new Set<(method: string, params: any, sessionId?: string) => void>();
  private buffer = '';
  private profile: string;
  private closed = false;

  private constructor(private proc: ChildProcess, private out: Writable, input: Readable, profile: string) {
    this.profile = profile;
    input.setEncoding('utf8');
    // If the browser crashes, that is reported via 'exit'; do not throw the pipe errors themselves as a crash
    input.on('error', () => {});
    out.on('error', () => {});
    input.on('data', (chunk: string) => {
      this.buffer += chunk;
      let i: number;
      while ((i = this.buffer.indexOf('\0')) >= 0) {
        const msg = JSON.parse(this.buffer.slice(0, i));
        this.buffer = this.buffer.slice(i + 1);
        if (msg.id !== undefined) {
          const p = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (!p) continue;
          if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
          else p.resolve(msg.result);
        } else this.listeners.forEach((fn) => fn(msg.method, msg.params, msg.sessionId));
      }
    });
    proc.on('exit', () => {
      this.closed = true;
      for (const p of this.pending.values()) p.reject(new Error(t('cli.browserExited')));
      this.pending.clear();
    });
  }

  /**
   * Starts the browser without a window with its own, empty profile. Chrome's own sandbox needs
   * user namespaces, which are missing in containers (CI) and some sandboxes: as root it is switched off
   * right away, otherwise tried once without it after a failed start.
   */
  static async launch(executable: string): Promise<Cdp> {
    const root = typeof process.getuid === 'function' && process.getuid() === 0;
    if (root || process.env.DYADOX_RENDER_NO_SANDBOX === '1') return Cdp.start(executable, true);
    try {
      return await Cdp.start(executable, false);
    } catch {
      return Cdp.start(executable, true);
    }
  }

  private static async start(executable: string, noSandbox: boolean): Promise<Cdp> {
    const profile = mkdtempSync(path.join(os.tmpdir(), 'dyadox-render-'));
    const args = [
      '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
      '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking',
      '--disable-sync', '--disable-default-apps', '--hide-scrollbars', '--mute-audio', '--force-color-profile=srgb',
      ...(noSandbox ? ['--no-sandbox'] : []),
      'about:blank',
    ];
    const proc = spawn(executable, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr!.on('data', (d) => { stderr += d; });
    const started = await new Promise<Error | null>((resolve) => {
      proc.once('error', (e) => resolve(e));
      proc.once('spawn', () => resolve(null));
    });
    if (started) throw new Error(t('cli.browserNoStart', { exe: executable, error: started.message }));
    const cdp = new Cdp(proc, proc.stdio[3] as Writable, proc.stdio[4] as Readable, profile);
    try {
      await cdp.send('Browser.getVersion', {}, undefined, 15000);
    } catch (e) {
      cdp.close();
      throw new Error(t('cli.browserNoAnswer', { exe: executable, error: stderr.split('\n').find((l) => /error|fatal/i.test(l)) ?? (e as Error).message }), { cause: e });
    }
    return cdp;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- callers name the answer type; without one it is untyped JSON
  send<T = any>(method: string, params: object = {}, sessionId?: string, timeout = 60000): Promise<T> {
    if (this.closed) return Promise.reject(new Error(t('cli.browserClosed')));
    const id = ++this.id;
    this.out.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(t('cli.browserTimeout', { method, seconds: timeout / 1000 }))); }, timeout);
      this.pending.set(id, {
        method,
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
    });
  }

  /** Reports events; the return value unsubscribes again. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- event parameters of the DevTools protocol are untyped JSON
  on(fn: (method: string, params: any, sessionId?: string) => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }

  close() {
    if (!this.closed) {
      try { this.out.write(JSON.stringify({ id: ++this.id, method: 'Browser.close', params: {} }) + '\0'); } catch { /* already closed */ }
      setTimeout(() => { if (!this.closed) this.proc.kill('SIGKILL'); }, 2000).unref();
    }
    this.proc.once('exit', () => rmSync(this.profile, { recursive: true, force: true }));
    if (this.closed) rmSync(this.profile, { recursive: true, force: true });
  }
}
