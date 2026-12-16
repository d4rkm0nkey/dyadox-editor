// Settings and state of the user (files and meaning see server/prefs.ts).
//
// loadPrefs() runs once before the app starts (main.ts). After that all modules read synchronously with
// getPref(); setPref() collects changes briefly and sends them to the server as a patch.
//
//   settings  deliberate settings, editable by hand (~/.config/dyadox/settings.json)
//   state     what the app remembers across projects (recently used commands, shown tips)
//   project   what the app remembers per documentation folder (expanded folders, recently opened files)
import { backend, type PrefKind, type Prefs } from './backend';
import { reactive } from 'vue';

export type { PrefKind } from './backend';
const KINDS: PrefKind[] = ['settings', 'state', 'project'];

const data: Record<PrefKind, Prefs> = { settings: {}, state: {}, project: {} };
const pending: Record<PrefKind, Prefs> = { settings: {}, state: {}, project: {} };

/** File paths and errors (e.g. broken JSON) for display. */
export const prefsInfo = reactive({
  paths: {} as Partial<Record<PrefKind, string>>,
  errors: {} as Partial<Record<PrefKind, string>>,
  loaded: false,
});

const isPrefs = (v: unknown): v is Prefs => !!v && typeof v === 'object' && !Array.isArray(v);

/** Reads the preferences from the backend (core/backend.ts); runs before the app starts. */
export async function loadPrefs() {
  try {
    const j = await backend().prefs.load();
    for (const k of KINDS) data[k] = isPrefs(j.data[k]) ? j.data[k] : {};
    prefsInfo.paths = j.paths ?? {};
    prefsInfo.errors = j.errors ?? {};
  } catch (e) {
    prefsInfo.errors = { settings: (e as Error).message };
  }
  prefsInfo.loaded = true;
  await migrateFromLocalStorage();
}

/**
 * Reads a value. If the stored type does not match the default (or is not in `allowed`),
 * the default applies: a setting mistyped by hand does not confuse the app.
 */
export function getPref<T>(kind: PrefKind, key: string, fallback: T, allowed?: readonly T[]): T {
  const v = data[kind][key];
  if (v === undefined) return fallback;
  if (Array.isArray(fallback) ? !Array.isArray(v) : typeof v !== typeof fallback) return fallback;
  if (allowed && !allowed.includes(v as T)) return fallback;
  return v as T;
}

/** Sets a value; `undefined` removes the key (then the default applies again). */
/** Stored value as it is, without a type check (core/settings.ts checks against its definitions). */
export function getRawPref(kind: PrefKind, key: string): unknown {
  return data[kind][key];
}

export function setPref(kind: PrefKind, key: string, value: unknown) {
  if (value === undefined) delete data[kind][key];
  else data[kind][key] = value;
  pending[kind][key] = value === undefined ? null : value;
  schedule();
}

let timer: ReturnType<typeof setTimeout> | null = null;
function schedule() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { void flushPrefs(); }, 300);
}

/** Sends pending changes immediately. Returns false if something could not be saved. */
export async function flushPrefs(): Promise<boolean> {
  if (timer) { clearTimeout(timer); timer = null; }
  let ok = true;
  for (const kind of KINDS) {
    const patch = pending[kind];
    if (!Object.keys(patch).length) continue;
    pending[kind] = {};
    try {
      await backend().prefs.save(kind, patch, data[kind]);
      delete prefsInfo.errors[kind];
    } catch (e) {
      ok = false;
      prefsInfo.errors[kind] = (e as Error).message;
      // retry what was not saved next time, newer values take precedence
      pending[kind] = { ...patch, ...pending[kind] };
    }
  }
  return ok;
}

// When the window closes there is no time left for fetch, sendBeacon still arrives
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (timer) { clearTimeout(timer); timer = null; }
    for (const kind of KINDS) {
      if (!Object.keys(pending[kind]).length) continue;
      backend().prefs.saveOnExit(kind, pending[kind], data[kind]);
      pending[kind] = {};
    }
  });
}

// ---------------------------------------------------------------------------------------------
// One-time migration from localStorage (everything was stored there until 2026-12-02)

const MIGRATED = 'sd-prefs-migrated';
const bool = (on: string) => (v: string) => v === on;
const notZero = (v: string) => v !== '0';
const list = (v: string) => v.split(',').filter(Boolean);
const json = (v: string) => { const x = JSON.parse(v); return Array.isArray(x) ? x.filter((s) => typeof s === 'string') : undefined; };

const OLD: [lsKey: string, kind: PrefKind, key: string, convert: (v: string) => unknown][] = [
  ['sd-kb-layout', 'settings', 'keyboard.layout', (v) => v || undefined],
  ['sd-kb-preset', 'settings', 'keyboard.preset', (v) => v || undefined],
  ['sd-vim', 'settings', 'vim.enabled', bool('1')],
  ['sd-vim-delete-clipboard', 'settings', 'vim.deleteToClipboard', notZero],
  ['sd-tips', 'settings', 'tips.enabled', notZero],
  ['sd-hints', 'settings', 'hints.enabled', notZero],
  ['sd-mode', 'settings', 'editor.mode', (v) => v || undefined],
  ['sd-raw', 'settings', 'editor.mode', (v) => (v === '1' ? 'raw' : undefined)],
  ['sd-toolbar', 'settings', 'editor.toolbar', bool('1')],
  ['sd-page-width', 'settings', 'editor.pageWidth', (v) => v || undefined],
  ['dyadox.ai.mode', 'settings', 'ai.changeMode', (v) => v || undefined],
  ['sd-cmd-recent', 'state', 'commands.recent', list],
  ['sd-tips-shown', 'state', 'tips.shown', list],
  ['sd-src-open', 'state', 'sourcePane.open', notZero],
  ['dyadox.ai.chatOpen', 'state', 'chat.open', bool('1')],
  ['sd-expanded', 'project', 'tree.expanded', json],
  ['sd-file-recent', 'project', 'files.recent', json],
];

async function migrateFromLocalStorage() {
  let ls: Storage;
  try { ls = localStorage; if (ls.getItem(MIGRATED)) return; } catch { return; }
  const found: string[] = [];
  for (const [lsKey, kind, key, convert] of OLD) {
    const raw = ls.getItem(lsKey);
    if (raw === null) continue;
    found.push(lsKey);
    // What is already in the file wins; a broken file is not touched
    if (prefsInfo.errors[kind] || data[kind][key] !== undefined) continue;
    let v: unknown;
    try { v = convert(raw); } catch { continue; }
    if (v !== undefined) setPref(kind, key, v);
  }
  // Clean up only when everything is safely in the files
  if (Object.keys(prefsInfo.errors).length || !(await flushPrefs())) return;
  ls.setItem(MIGRATED, '1');
  for (const k of found) ls.removeItem(k);
}
