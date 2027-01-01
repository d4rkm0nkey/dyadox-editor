// Settings and state of the user as files, independent of browser, port and profile.
//
//   settings  ~/.config/dyadox/settings.json                 what the user deliberately sets (Vim, layout …)
//   state     ~/.local/state/dyadox/state.json               what the app remembers across projects
//   project   ~/.local/state/dyadox/projects/<name>-<id>.json what the app remembers per docs folder
//
// XDG_CONFIG_HOME and XDG_STATE_HOME are respected. Writing is always a patch on the current file
// content, so that two open windows do not overwrite each other.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { envLocale, resolveLocale, setLocale, t } from '../src/core/i18n/index';
import { TRUST_KEY } from '../src/core/trust';

export type PrefKind = 'settings' | 'state' | 'project';
export const PREF_KINDS: PrefKind[] = ['settings', 'state', 'project'];
export type Prefs = Record<string, unknown>;

export function configDir(): string {
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'dyadox');
}

export function stateDir(): string {
  return path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'dyadox');
}

/** File name per project: readable folder name plus a short hash of the absolute path. */
export function projectFile(projectRoot: string): string {
  const root = path.resolve(projectRoot);
  const id = createHash('sha256').update(root).digest('hex').slice(0, 12);
  const name = path.basename(root).replace(/[^\w.-]+/g, '_') || 'root';
  return path.join(stateDir(), 'projects', `${name}-${id}.json`);
}

export function prefsFile(kind: PrefKind, projectRoot: string): string {
  if (kind === 'settings') return path.join(configDir(), 'settings.json');
  if (kind === 'state') return path.join(stateDir(), 'state.json');
  return projectFile(projectRoot);
}

export class PrefsError extends Error {}

/** Reads the file. If it is missing, an empty object; if it is broken, a PrefsError. */
export async function readPrefs(file: string): Promise<Prefs> {
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw e;
  }
  if (!text.trim()) return {};
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    throw new PrefsError(t('cli.invalidJson', { file, error: (e as Error).message }));
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new PrefsError(t('cli.prefsNotObject', { file }));
  return v as Prefs;
}

/** Has the user allowed scripts in this docs folder (src/core/trust.ts)? A missing or broken file means no. */
export async function folderTrusted(projectRoot: string): Promise<boolean> {
  try { return (await readPrefs(projectFile(projectRoot)))[TRUST_KEY] === true; } catch { return false; }
}

// Writes per file one after another, otherwise changes get lost with quick patches
const queues = new Map<string, Promise<unknown>>();

/**
 * Applies a patch: set keys with a value, remove keys with `null`.
 * A broken file is never overwritten (PrefsError), so that manual work is not lost.
 */
export function patchPrefs(file: string, patch: Prefs): Promise<Prefs> {
  const run = async () => {
    const cur = await readPrefs(file);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === undefined) delete cur[k];
      else cur[k] = v;
    }
    await fs.mkdir(path.dirname(file), { recursive: true });
    // First into a sibling file, then rename: a crash leaves no half-written file
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(sortKeys(cur), null, 2) + '\n', 'utf8');
    await fs.rename(tmp, file);
    return cur;
  };
  const next = (queues.get(file) ?? Promise.resolve()).then(run, run);
  queues.set(file, next.catch(() => undefined));
  return next;
}

function sortKeys(o: Prefs): Prefs {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * Sets the UI language of this process (CLI, daemon, dev server) from the setting `ui.language` in
 * settings.json, for 'auto' from LC_ALL, LC_MESSAGES or LANG. Synchronous: runs before any output.
 */
export function initServerLocale(env: Record<string, string | undefined> = process.env): string {
  let setting: string | undefined;
  try {
    const j = JSON.parse(readFileSync(path.join(configDir(), 'settings.json'), 'utf8')) as Prefs;
    if (typeof j['ui.language'] === 'string') setting = j['ui.language'];
  } catch { /* no or broken settings file: environment decides */ }
  const lang = resolveLocale(setting, envLocale(env));
  setLocale(lang);
  return lang;
}
