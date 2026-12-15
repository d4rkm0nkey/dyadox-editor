// Settings and state of the user (files and meaning see server/prefs.ts).
//
// loadPrefs() runs once before the app starts (main.ts). After that all modules read synchronously with
// getPref(); setPref() collects changes briefly and sends them to the server as a patch.
//
//   settings  deliberate settings, editable by hand (~/.config/dyadox/settings.json)
//   state     what the app remembers across projects (recently used commands, shown tips)
//   project   what the app remembers per documentation folder (expanded folders, recently opened files)
import { api, HUB_SPACE } from './base';
import { t } from './i18n';
import { reactive } from 'vue';

export type PrefKind = 'settings' | 'state' | 'project';
const KINDS: PrefKind[] = ['settings', 'state', 'project'];

type Prefs = Record<string, unknown>;
const data: Record<PrefKind, Prefs> = { settings: {}, state: {}, project: {} };
const pending: Record<PrefKind, Prefs> = { settings: {}, state: {}, project: {} };

/** File paths and errors (e.g. broken JSON) for display. */
export const prefsInfo = reactive({
  paths: {} as Partial<Record<PrefKind, string>>,
  errors: {} as Partial<Record<PrefKind, string>>,
  loaded: false,
});

/**
 * In the hub there is no file in the user's home: the browser keeps the preferences (localStorage) until the hub
 * stores them per person (UserSettings). `project` is kept per space.
 */
const hubKey = (kind: PrefKind) => `dyadox-hub:prefs:${kind}${kind === 'project' ? `:${HUB_SPACE}` : ''}`;

function readHubPrefs() {
  for (const k of KINDS) {
    try {
      const v = JSON.parse(localStorage.getItem(hubKey(k)) ?? '{}') as unknown;
      data[k] = v && typeof v === 'object' && !Array.isArray(v) ? v as Prefs : {};
    } catch {
      data[k] = {};
    }
  }
}

export async function loadPrefs() {
  if (HUB_SPACE != null) {
    readHubPrefs();
    prefsInfo.loaded = true;
    return;
  }
  try {
    const r = await fetch(api('/api/prefs'));
    if (!r.ok) throw new Error(t('core.prefsUnreadable', { status: r.status }));
    const j = await r.json() as Record<PrefKind, Prefs> & { paths: Record<PrefKind, string>; errors: Record<PrefKind, string> };
    for (const k of KINDS) data[k] = j[k] ?? {};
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
    if (HUB_SPACE != null) {
      localStorage.setItem(hubKey(kind), JSON.stringify(data[kind]));
      continue;
    }
    try {
      const r = await fetch(api(`/api/prefs?kind=${kind}`), { method: 'POST', body: JSON.stringify(patch) });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? t('core.prefsError', { status: r.status }));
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
    if (HUB_SPACE != null) {
      void flushPrefs();
      return;
    }
    for (const kind of KINDS) {
      if (!Object.keys(pending[kind]).length) continue;
      navigator.sendBeacon(api(`/api/prefs?kind=${kind}`), new Blob([JSON.stringify(pending[kind])], { type: 'application/json' }));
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
