// Which keys run a command: keyboard layout, preset (standard / Vim), the user's own bindings, and how a shortcut
// is shown (tooltips, overview). Also the tips that point to a shortcut after repeated mouse use.
import { reactive } from 'vue';
import { api, HUB_SPACE } from '../base';
import { getPref, setPref } from '../prefs';
import { getSetting, onSetting, setSetting } from '../settings';
import { showNotice } from '../notice';
import { t } from '../i18n';
import { keysFor, displayKey, findConflicts, type Layout, type Preset } from '../keys';
import { commandDef, allCommands } from './registry';

export const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

// ---------------------------------------------------------------------------------------------
// Keyboard layout

export type LayoutSetting = Layout | 'auto';

export const kb = reactive({
  get setting(): LayoutSetting { return getSetting('keyboard.layout'); },
  detected: guessLayout(),
  get layout(): Layout { return this.setting === 'auto' ? this.detected : this.setting; },
});

function guessLayout(): Layout {
  return typeof navigator !== 'undefined' && /^de/i.test(navigator.language) ? 'de' : 'us';
}

/** Chrome and Edge reveal the real layout: if the key "KeyY" produces a z, it is QWERTZ. */
export async function detectLayout() {
  try {
    const kbd = (navigator as unknown as { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard;
    const map = await kbd?.getLayoutMap();
    const y = map?.get('KeyY');
    if (y === 'z') kb.detected = 'de';
    else if (y === 'y') kb.detected = 'us';
  } catch { /* not available: the browser language stays */ }
}

export function setLayout(s: LayoutSetting) {
  setSetting('keyboard.layout', s);
}

// ---------------------------------------------------------------------------------------------
// Preset (standard / Vim) and custom bindings

export const preset = reactive({ get value(): Preset { return getSetting('keyboard.preset'); } });

export function setPreset(p: Preset) {
  setSetting('keyboard.preset', p);
}
// Choosing the Vim preset (palette or settings dialog) also switches on the Vim mode in the text
onSetting('keyboard.preset', (p) => { if (p === 'vim') setSetting('vim.enabled', true); });

/**
 * Vim mode in the text editors (docs/19-vim-modus.md): off by default, independent of the preset.
 * Anyone who had only chosen the "Vim" preset before keeps it.
 */
export const vimSettings = reactive({
  get on(): boolean { return getSetting('vim.enabled'); },
  /** Like `clipboard=unnamedplus`: d/c/x also write to the system clipboard. */
  get deleteToClipboard(): boolean { return getSetting('vim.deleteToClipboard'); },
});

export function setVim(on: boolean) {
  setSetting('vim.enabled', on);
}

export function setVimDeleteToClipboard(on: boolean) {
  setSetting('vim.deleteToClipboard', on);
}

/**
 * Custom bindings like in VS Code: `{ "key": "Mod+Shift+D", "command": "md.diagram" }` adds,
 * `{ "key": "Mod+B", "command": "-md.bold" }` removes, `{ "key": "", "command": "-md.bold" }` removes all.
 * Stored per user via the server (file see userKeys.path).
 */
export interface UserBinding { key: string; command: string }
export const userKeys = reactive({ list: [] as UserBinding[], path: '', loaded: false, error: '' });

/** In the hub the browser keeps the own shortcuts until the hub stores them per person. */
const HUB_KEYS = 'dyadox-hub:keybindings';

export async function loadUserKeys() {
  if (HUB_SPACE != null) {
    try {
      const v = JSON.parse(localStorage.getItem(HUB_KEYS) ?? '[]') as unknown;
      userKeys.list = Array.isArray(v) ? v.filter((b) => b && typeof b.command === 'string' && typeof b.key === 'string') : [];
    } catch {
      userKeys.list = [];
    }
    userKeys.loaded = true;
    return;
  }
  try {
    const r = await fetch(api('/api/keybindings'));
    const j = await r.json() as { path: string; bindings: UserBinding[]; error?: string };
    userKeys.path = j.path;
    userKeys.list = Array.isArray(j.bindings) ? j.bindings.filter((b) => b && typeof b.command === 'string' && typeof b.key === 'string') : [];
    userKeys.error = j.error ?? '';
  } catch (e) {
    userKeys.error = (e as Error).message;
  }
  userKeys.loaded = true;
}

export async function saveUserKeys(list: UserBinding[]) {
  userKeys.list = list;
  if (HUB_SPACE != null) {
    localStorage.setItem(HUB_KEYS, JSON.stringify(list));
    return;
  }
  const r = await fetch(api('/api/keybindings'), { method: 'PUT', body: JSON.stringify(list, null, 2) });
  if (!r.ok) throw new Error(t('core.keysSaveFailed', { status: r.status }));
}

/** Replace the shortcut of a command (recording in the overview); `null` = back to default, `''` = none. */
export async function setUserBinding(id: string, key: string | null) {
  const rest = userKeys.list.filter((b) => b.command !== id && b.command !== `-${id}`);
  const next = key === null ? rest : [...rest, { key: '', command: `-${id}` }, ...(key ? [{ key, command: id }] : [])];
  await saveUserKeys(next);
}

export function isCustomized(id: string): boolean {
  return userKeys.list.some((b) => b.command === id || b.command === `-${id}`);
}

// ---------------------------------------------------------------------------------------------
// Display of shortcuts

/** Shortcuts of the command in the current layout and with the chosen preset, after custom bindings. */
export function bindingsOf(id: string): string[] {
  let keys = keysFor(commandDef(id)?.keys, kb.layout, preset.value);
  for (const b of userKeys.list) {
    if (b.command === `-${id}`) keys = b.key ? keys.filter((k) => k.toLowerCase() !== b.key.toLowerCase()) : [];
    else if (b.command === id && b.key && !keys.includes(b.key)) keys = [...keys, b.key];
  }
  return keys;
}

/** Conflicts of the bindings actually in effect (for the overview). */
export function currentConflicts(): string[] {
  const defs = allCommands().map((d) => ({ id: d.id, scope: d.scope, keys: bindingsOf(d.id) }));
  return findConflicts(defs, kb.layout).map((c) => c.replace(/^[a-z]+(\/[a-z]+)?: /, ''));
}

/** e.g. "Ctrl+B" (first shortcut) or '' */
export function shortcut(id: string): string {
  const k = bindingsOf(id)[0];
  return k ? displayKey(k, mac) : '';
}

export function formatBinding(binding: string): string {
  return displayKey(binding, mac);
}

/** Tooltip text: "Bold (Ctrl+B)" */
export function tip(id: string, title?: string): string {
  const text = title ?? commandDef(id)?.title ?? id;
  const k = shortcut(id);
  return k ? `${text} (${k})` : text;
}

// ---------------------------------------------------------------------------------------------
// Tips: whoever triggers a command that has a shortcut three times with the mouse gets one hint about it.
export const tips = reactive({ get on(): boolean { return getSetting('tips.enabled'); }, shown: new Set(getPref<string[]>('state', 'tips.shown', [])) });
const mouseUses = new Map<string, number>();

export function setTips(on: boolean) {
  setSetting('tips.enabled', on);
}

export function noteMouseUse(id: string) {
  const k = shortcut(id);
  if (!tips.on || !k || tips.shown.has(id)) return;
  const n = (mouseUses.get(id) ?? 0) + 1;
  mouseUses.set(id, n);
  if (n < 3) return;
  tips.shown.add(id);
  setPref('state', 'tips.shown', [...tips.shown]);
  showNotice(t('core.tipShortcut', { title: commandDef(id)?.title ?? id, keys: k, all: shortcut('app.shortcuts') }));
}
