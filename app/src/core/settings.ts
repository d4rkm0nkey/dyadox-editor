// The user's settings in one place: every setting with its values, default and section is declared here, once.
// They are stored in ~/.config/dyadox/settings.json (core/prefs.ts, server/prefs.ts); a value equal to the
// default is not written, so the file only holds what was deliberately changed.
//
// Read with getSetting() (reactive in Vue), change with setSetting(). Modules that must react to a change beyond
// re-rendering (e.g. switching the color scheme) register with onSetting(). The settings dialog
// (ui/SettingsDialog.vue) is built from SETTINGS, so a new setting appears there without further work.
import { readOnly } from './lock';
import { reactive, ref } from 'vue';
import { flushPrefs, getRawPref, setPref } from './prefs';

export type SettingSection = 'appearance' | 'editor' | 'keyboard' | 'ai' | 'media' | 'help';

interface Common {
  section: SettingSection;
  /** Takes effect only after reloading the window (texts are resolved once at load time). */
  reload?: boolean;
}
export interface ChoiceDef<T extends string = string> extends Common {
  kind: 'choice';
  options: readonly T[];
  default: T;
  /** Old stored values and what they mean today. */
  legacy?: Record<string, T>;
}
export interface ToggleDef extends Common {
  kind: 'toggle';
  /** A function when the default depends on another setting; then the value is always written. */
  default: boolean | (() => boolean);
}
export type SettingDef = ChoiceDef | ToggleDef;

const choice = <T extends string>(section: SettingSection, options: readonly T[], def: NoInfer<T>, extra: Partial<ChoiceDef<NoInfer<T>>> = {}): ChoiceDef<T> =>
  ({ kind: 'choice', section, options, default: def, ...extra });
const toggle = (section: SettingSection, def: ToggleDef['default'], extra: Partial<ToggleDef> = {}): ToggleDef =>
  ({ kind: 'toggle', section, default: def, ...extra });

/** All settings, in the order of the settings dialog. */
export const SETTINGS = {
  'ui.theme': choice('appearance', ['auto', 'light', 'dark'] as const, 'auto'),
  'ui.language': choice('appearance', ['auto', 'en', 'de'] as const, 'auto', { reload: true }),
  // Only the default for new windows, the window's own mode: getViewMode()
  'editor.mode': choice('editor', ['edit', 'read', 'raw'] as const, 'edit'),
  // How pages are edited: with Markdown in the cursor line, or visually without any Markdown (editors/visual.ts)
  'editor.writing': choice('editor', ['markdown', 'visual'] as const, 'markdown'),
  // Values stored before 2026-12-03 were German
  'editor.pageWidth': choice('editor', ['readable', 'wide', 'full'] as const, 'readable', { legacy: { lesbar: 'readable', breit: 'wide', voll: 'full' } }), // i18n-ok
  'editor.lineNumbers': choice('editor', ['off', 'on', 'relative'] as const, 'off'),
  'editor.toolbar': toggle('editor', false),
  'keyboard.preset': choice('keyboard', ['standard', 'vim'] as const, 'standard'),
  'keyboard.layout': choice('keyboard', ['auto', 'de', 'us'] as const, 'auto'),
  // Anyone who had only chosen the "Vim" preset before keeps the Vim mode
  'vim.enabled': toggle('keyboard', () => getRawPref('settings', 'keyboard.preset') === 'vim'),
  'vim.deleteToClipboard': toggle('keyboard', true),
  'keyboard.showKeys': toggle('keyboard', false),
  'ai.changeMode': choice('ai', ['review', 'auto'] as const, 'review'),
  'media.removeLocation': toggle('media', true),
  'tips.enabled': toggle('help', true),
  'hints.enabled': toggle('help', true),
} satisfies Record<string, SettingDef>;

export type SettingKey = keyof typeof SETTINGS;
type Def<K extends SettingKey> = (typeof SETTINGS)[K];
export type SettingValue<K extends SettingKey> = Def<K> extends ChoiceDef<infer T> ? T : boolean;

export const SECTIONS: SettingSection[] = ['appearance', 'editor', 'keyboard', 'ai', 'media', 'help'];

const defs = SETTINGS as Record<SettingKey, SettingDef>;
/** Values read from the file (initSettings) or set since; missing keys are read on access. */
const values = reactive<Partial<Record<SettingKey, string | boolean>>>({});
const listeners = new Map<SettingKey, ((value: never) => void)[]>();

/** Defaults a page that embeds the editor sets for itself (lib.ts), e.g. the hub's writing mode. */
const overrides: Partial<Record<SettingKey, string | boolean>> = {};

/** Sets or clears (`undefined`) the default of a setting; call before initSettings. A setting with such a default is always written. */
export function setSettingDefault(key: SettingKey, value: string | boolean | undefined) {
  if (value === undefined) delete overrides[key];
  else overrides[key] = value;
}

/** Settings a page that embeds the editor decides itself, e.g. the language: neither the dialog nor the palette offers them. */
const fixed = reactive(new Set<SettingKey>());
export function fixSetting(key: SettingKey, on: boolean) {
  if (on) fixed.add(key);
  else fixed.delete(key);
}
export const isFixed = (key: SettingKey) => fixed.has(key);

function defaultOf(key: SettingKey): string | boolean {
  if (key in overrides) return overrides[key]!;
  const d = defs[key].default;
  return typeof d === 'function' ? d() : d;
}

/** Stored value of a setting, checked against its definition: anything unknown counts as the default. */
function read(key: SettingKey): string | boolean {
  const def = defs[key];
  const stored = getRawPref('settings', key);
  if (def.kind === 'toggle') return typeof stored === 'boolean' ? stored : defaultOf(key);
  if (typeof stored === 'string') {
    if ((def.options as readonly string[]).includes(stored)) return stored;
    if (def.legacy?.[stored]) return def.legacy[stored];
  }
  return defaultOf(key);
}

/** Reads all settings once the files are loaded (main.ts, after loadPrefs). */
export function initSettings() {
  for (const key of Object.keys(defs) as SettingKey[]) values[key] = read(key);
}

export function getSetting<K extends SettingKey>(key: K): SettingValue<K> {
  return (key in values ? values[key] : read(key)) as SettingValue<K>;
}

export function isDefault(key: SettingKey): boolean {
  return getSetting(key) === defaultOf(key);
}

/** Changes a setting, stores it and informs the listeners. Settings with `reload` reload the window. */
export function setSetting<K extends SettingKey>(key: K, value: SettingValue<K>) {
  const def = defs[key];
  if (def.kind === 'choice' && !(def.options as readonly string[]).includes(value as string)) throw new Error(`Unknown value "${String(value)}" for setting ${key}`);
  if (def.kind === 'toggle' && typeof value !== 'boolean') throw new Error(`Setting ${key} expects true or false`);
  const old = getSetting(key);
  values[key] = value;
  // A choice equal to the default is not written; one against a page's own default is (the page may change it later)
  const always = typeof def.default === 'function' || key in overrides;
  setPref('settings', key, !always && value === def.default ? undefined : value);
  if (old === value) return;
  for (const fn of listeners.get(key) ?? []) (fn as (v: SettingValue<K>) => void)(value);
  if (def.reload) void flushPrefs().then(() => location.reload());
}

/** Back to the default (the key disappears from the settings file). */
export function resetSetting(key: SettingKey) {
  setSetting(key, defaultOf(key) as never);
}

/** The default as value (for display). */
export function settingDefault(key: SettingKey): string | boolean {
  return defaultOf(key);
}

/** Calls `fn` whenever the setting changes through setSetting. */
export function onSetting<K extends SettingKey>(key: K, fn: (value: SettingValue<K>) => void) {
  const list = listeners.get(key) ?? [];
  list.push(fn as (value: never) => void);
  listeners.set(key, list);
}

export function settingDef(key: SettingKey): SettingDef {
  return defs[key];
}

export function settingKeys(section?: SettingSection): SettingKey[] {
  return (Object.keys(defs) as SettingKey[]).filter((k) => !section || defs[k].section === section);
}

// The view mode (edit, read, text) belongs to the window: switching it must not switch other windows or projects.
// It lasts in sessionStorage across a reload of the tab; a window that never switched shows the default.
export type ViewMode = SettingValue<'editor.mode'>;
const VIEW_MODE = 'dyadox.viewMode';
const windowMode = ref<ViewMode | null>(null);
try {
  const stored = sessionStorage.getItem(VIEW_MODE) as ViewMode;
  if (SETTINGS['editor.mode'].options.includes(stored)) windowMode.value = stored;
} catch { /* no sessionStorage (Node, blocked storage): the window starts with the default */ }

export function getViewMode(): ViewMode {
  // Read only (core/lock.ts): pages open in the read view, whatever the window had
  if (readOnly.value !== null) return 'read';
  return windowMode.value ?? getSetting('editor.mode');
}

export function setViewMode(mode: ViewMode) {
  windowMode.value = mode;
  try { sessionStorage.setItem(VIEW_MODE, mode); } catch { /* lasts until reload */ }
}

// Whoever changes the default in the settings dialog wants to see it right away, at least in this window
onSetting('editor.mode', setViewMode);
