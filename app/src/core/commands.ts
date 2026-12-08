// Commands at runtime: registry, execution, scopes and the app's only keydown dispatcher.
//
//   Definition (title, shortcuts, scope)  → commandDefs.ts
//   Execution                             → components register it with useCommands({ id: run })
//   Shortcuts                             → installKeyDispatcher() + commandKeys() for CodeMirror
//
// Scopes: an element marks its scope with `data-scope="…"`. Active are all scopes from the focused
// element outwards plus `global`. If the focus is nowhere (body), the scope of the open editor applies.
// Overlays (fullscreen, palette) lock everything below them with pushModal().
import { setTipSink, showNotice } from './notice';
import { api } from './base';
import { reactive, computed, getCurrentInstance, onBeforeUnmount } from 'vue';
import { Prec, type Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { COMMANDS, type CommandDef, type Scope } from './commandDefs';
import { getPref, setPref } from './prefs';
import { getSetting, onSetting, setSetting } from './settings';
import { t } from './i18n';
import { compactKey, parseBinding, parseSequence, isSequence, matches, needsCodeFallback, isChord, keysFor, displayKey, displayParts, findConflicts, type Layout, type Binding, type Preset } from './keys';

export type { CommandDef, Scope };

type Run = (arg?: unknown) => unknown;
interface Handler { run: Run; enabled?: () => boolean }

export const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const reg = reactive({
  defs: new Map<string, CommandDef>(COMMANDS.map((d) => [d.id, d])),
  handlers: new Map<string, Handler[]>(),
  modal: [] as string[],
});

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

/** Does the text editor claim a key before the app dispatcher (e.g. Ctrl+B in Vim normal mode = page up)? */
type EditorKeyFilter = (e: KeyboardEvent, view: EditorView) => boolean;
let editorKeyFilter: EditorKeyFilter = () => false;
export function setEditorKeyFilter(f: EditorKeyFilter) {
  editorKeyFilter = f;
}

/** Pass a key from an editor directly to the app dispatcher (Vim normal mode: Esc = up one level). */
export function dispatchToApp(e: KeyboardEvent): boolean {
  return !reg.modal.length && dispatch(e, activeScopes());
}

/**
 * For CodeMirror: keys for which `test` is true are seen neither by the editor nor by the app. They are stopped in
 * the capture phase, but without preventDefault, so the browser triggers its real paste/cut
 * (Vim mode: Ctrl+V, Ctrl+X).
 */
export function passKeysToBrowser(test: EditorKeyFilter): Extension {
  return ViewPlugin.fromClass(class {
    private onKey = (e: KeyboardEvent) => { if (!reg.modal.length && test(e, this.view)) e.stopPropagation(); };
    constructor(private view: EditorView) { view.dom.addEventListener('keydown', this.onKey, true); }
    destroy() { this.view.dom.removeEventListener('keydown', this.onKey, true); }
  });
}

/**
 * Custom bindings like in VS Code: `{ "key": "Mod+Shift+D", "command": "md.diagram" }` adds,
 * `{ "key": "Mod+B", "command": "-md.bold" }` removes, `{ "key": "", "command": "-md.bold" }` removes all.
 * Stored per user via the server (file see userKeys.path).
 */
export interface UserBinding { key: string; command: string }
export const userKeys = reactive({ list: [] as UserBinding[], path: '', loaded: false, error: '' });

export async function loadUserKeys() {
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
// Registry

/** Register further commands (e.g. from plugins). */
export function defineCommands(defs: CommandDef[]) {
  for (const d of defs) reg.defs.set(d.id, d);
  if (import.meta.env?.DEV) for (const l of ['de', 'us'] as const) for (const pr of ['standard', 'vim'] as const) findConflicts([...reg.defs.values()], l, pr).forEach((c) => console.warn('[shortcuts]', c));
}

export function commandDef(id: string): CommandDef | undefined {
  return reg.defs.get(id);
}

export function allCommands(): CommandDef[] {
  return [...reg.defs.values()];
}

/** Attach an execution; returns a function to unregister. The handler registered last wins. */
export function bindCommand(id: string, run: Run, enabled?: () => boolean): () => void {
  if (!reg.defs.has(id)) console.warn(`[commands] unknown command "${id}" – missing in commandDefs.ts?`);
  const h: Handler = { run, enabled };
  const list = reg.handlers.get(id) ?? [];
  reg.handlers.set(id, [...list, h]);
  return () => {
    const cur = reg.handlers.get(id) ?? [];
    const next = cur.filter((x) => x !== h);
    if (next.length) reg.handlers.set(id, next); else reg.handlers.delete(id);
  };
}

/** In a component: register handlers, unregister automatically on unmount. */
export function useCommands(map: Record<string, Run | Handler>) {
  const offs = Object.entries(map).map(([id, h]) => (typeof h === 'function' ? bindCommand(id, h) : bindCommand(id, h.run, h.enabled)));
  if (getCurrentInstance()) onBeforeUnmount(() => offs.forEach((o) => o()));
  return () => offs.forEach((o) => o());
}

function handler(id: string): Handler | undefined {
  const l = reg.handlers.get(id);
  return l?.[l.length - 1];
}

export function hasHandler(id: string): boolean {
  return !!handler(id);
}

export function canRun(id: string): boolean {
  const h = handler(id);
  return !!h && (h.enabled ? h.enabled() : true);
}

export function runCommand(id: string, arg?: unknown): boolean {
  const h = handler(id);
  if (!h || (h.enabled && !h.enabled())) return false;
  if (reg.defs.get(id)?.palette !== false) noteRecent(id);
  void h.run(arg);
  return true;
}

// ---------------------------------------------------------------------------------------------
// Display of shortcuts

/** Shortcuts of the command in the current layout and with the chosen preset, after custom bindings. */
export function bindingsOf(id: string): string[] {
  let keys = keysFor(reg.defs.get(id)?.keys, kb.layout, preset.value);
  for (const b of userKeys.list) {
    if (b.command === `-${id}`) keys = b.key ? keys.filter((k) => k.toLowerCase() !== b.key.toLowerCase()) : [];
    else if (b.command === id && b.key && !keys.includes(b.key)) keys = [...keys, b.key];
  }
  return keys;
}

/** Conflicts of the bindings actually in effect (for the overview). */
export function currentConflicts(): string[] {
  const defs = [...reg.defs.values()].map((d) => ({ id: d.id, scope: d.scope, keys: bindingsOf(d.id) }));
  return findConflicts(defs, kb.layout).map((c) => c.replace(/^[a-z]+(\/[a-z]+)?: /, ''));
}

/** e.g. "Ctrl+B" (first shortcut) or '' */
export function shortcut(id: string): string {
  const k = bindingsOf(id)[0];
  return k ? displayKey(k, mac) : '';
}

/** Short form of the first shortcut for badges ("⌃B") or '' */
export function shortcutCompact(id: string): string {
  const k = bindingsOf(id)[0];
  return k ? compactKey(k, mac) : '';
}

export function shortcutParts(binding: string): string[] {
  return displayParts(binding, mac);
}

export function formatBinding(binding: string): string {
  return displayKey(binding, mac);
}

/** Tooltip text: "Bold (Ctrl+B)" */
export function tip(id: string, title?: string): string {
  const text = title ?? reg.defs.get(id)?.title ?? id;
  const k = shortcut(id);
  return k ? `${text} (${k})` : text;
}

// ---------------------------------------------------------------------------------------------
// Scopes

/** Open an overlay: until it closes only shortcuts of this scope apply. */
export function pushModal(scope: string): () => void {
  reg.modal.push(scope);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const i = reg.modal.lastIndexOf(scope);
    if (i >= 0) reg.modal.splice(i, 1);
  };
}

export const modalOpen = computed(() => reg.modal.length > 0);

function scopesFrom(el: Element | null): string[] {
  const out: string[] = [];
  let cur: Element | null = el;
  while (cur) {
    const s = cur.closest('[data-scope]');
    if (!s) {
      // continue searching outwards from a shadow root
      const root = cur.getRootNode();
      cur = root instanceof ShadowRoot ? root.host : null;
      continue;
    }
    out.push(s.getAttribute('data-scope')!);
    cur = s.parentElement;
  }
  return out;
}

/** Active scopes, most specific first, `global` last. */
export function activeScopes(): string[] {
  if (reg.modal.length) return [reg.modal[reg.modal.length - 1]];
  // Old dialogs (DialogHost, DiagramPicker) handle their keys themselves
  if (document.querySelector('.backdrop')) return ['dialog'];
  let s = scopesFrom(document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
  if (!s.length) s = scopesFrom(document.querySelector('[data-editor-root] [data-scope]'));
  return [...s, 'global'];
}

// ---------------------------------------------------------------------------------------------
// Dispatcher

type Ctx = 'form' | 'code' | null;

function textContext(target: EventTarget | null): Ctx {
  if (!(target instanceof Element)) return null;
  if (target.closest('.cm-editor')) return 'code';
  if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return 'form';
  return null;
}

const parsed = new Map<string, Binding>();
function bindingOf(s: string): Binding {
  let b = parsed.get(s);
  if (!b) { b = parseBinding(s); parsed.set(s, b); }
  return b;
}

interface Match { def: CommandDef; binding: Binding }

function candidatesFor(scopes: string[]): CommandDef[] {
  return [...reg.defs.values()]
    .filter((d) => scopes.includes(d.scope ?? 'global') && hasHandler(d.id) && bindingsOf(d.id).length)
    .sort((a, b) => scopes.indexOf(a.scope ?? 'global') - scopes.indexOf(b.scope ?? 'global'));
}

/** Finds the matching command for the key press: first via the character in all scopes, then via the physical key. */
function findMatch(e: KeyboardEvent, scopes: string[], ctx: Ctx): Match | undefined {
  const candidates = candidatesFor(scopes);
  for (const viaCode of [false, true]) {
    if (viaCode && !needsCodeFallback(e)) break;
    for (const d of candidates) {
      for (const k of bindingsOf(d.id)) {
        if (isSequence(k)) continue;
        const b = bindingOf(k);
        if (!matches(b, e, mac, viaCode)) continue;
        if (ctx === 'form' && !(d.forms ?? isChord(b))) continue;
        if (ctx === 'code' && !(d.code ?? isChord(b))) continue;
        if (!canRun(d.id)) continue;
        return { def: d, binding: b };
      }
    }
  }
  return undefined;
}

export function findCommand(e: KeyboardEvent, scopes: string[] = activeScopes()): CommandDef | undefined {
  return findMatch(e, scopes, textContext(e.composedPath()[0] ?? e.target))?.def;
}

// --- Key sequences (G H …) ---------------------------------------------------------------------
// After the first key the dispatcher briefly waits for the second; after 400 ms ui.pending shows
// which keys continue (like which-key). Only outside of text fields.

interface SeqCandidate { def: CommandDef; rest: Binding[]; keys: string }
let pending: { cands: SeqCandidate[]; timer: number; hintTimer: number } | null = null;

const isModifierKey = (e: KeyboardEvent) => ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(e.key);
const keyMatches = (b: Binding, e: KeyboardEvent) => matches(b, e, mac) || (needsCodeFallback(e) && matches(b, e, mac, true));

function clearPending() {
  if (!pending) return;
  clearTimeout(pending.timer);
  clearTimeout(pending.hintTimer);
  pending = null;
  ui.pending = null;
}

/** Does a key sequence start with this key? (The file tree then keeps it out of type-ahead search.) */
export function startsSequence(e: KeyboardEvent, scopes: string[] = activeScopes()): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  return candidatesFor(scopes).some((d) => canRun(d.id) && bindingsOf(d.id).some((k) => isSequence(k) && keyMatches(parseSequence(k)[0], e)));
}

function startSequence(e: KeyboardEvent, scopes: string[]): boolean {
  const cands: SeqCandidate[] = [];
  for (const d of candidatesFor(scopes)) {
    if (!canRun(d.id)) continue;
    for (const k of bindingsOf(d.id)) {
      if (!isSequence(k)) continue;
      const [first, ...rest] = parseSequence(k);
      if (keyMatches(first, e)) cands.push({ def: d, rest, keys: k });
    }
  }
  if (!cands.length) return false;
  clearPending();
  const prefix = displayKey(cands[0].keys.split(/\s+/)[0], mac);
  pending = {
    cands,
    timer: window.setTimeout(clearPending, 2000),
    hintTimer: window.setTimeout(() => {
      ui.pending = { prefix, items: cands.map((c) => ({ keys: c.keys.split(/\s+/).slice(1).join(' '), title: c.def.title })) };
    }, 400),
  };
  return true;
}

function continueSequence(e: KeyboardEvent): boolean {
  if (!pending) return false;
  if (isModifierKey(e)) return true; // wait for Shift etc.
  const cands = pending.cands;
  clearPending();
  if (e.key === 'Escape') return true;
  const hit = cands.find((c) => keyMatches(c.rest[0], e));
  if (!hit) return false;
  if (hit.rest.length > 1) return false; // longer sequences do not exist (yet)
  runCommand(hit.def.id, e);
  return true;
}

/**
 * `editorScope` (only from CodeMirror): commands of other scopes without a modifier (e.g. Esc) are left to
 * CodeMirror first (it closes e.g. the autocompletion); the global dispatcher gets them afterwards.
 */
function dispatch(e: KeyboardEvent, scopes: string[], editorScope?: string): boolean {
  if (e.isComposing || (e.repeat && e.key === 'Escape')) return false;
  const target = e.composedPath()[0] ?? e.target;
  // Enter/Space on buttons and links trigger those, not a command of the scope
  if ((e.key === 'Enter' || e.key === ' ') && !e.ctrlKey && !e.metaKey && !e.altKey
    && target instanceof Element && target.closest('button, a[href], summary, [role="menuitem"], [role="option"]')) return false;
  const ctx = textContext(target);
  const m = findMatch(e, scopes, ctx);
  if (!m) {
    // First key of a sequence? Only without text field and without modifiers
    if (!editorScope && ctx === null && !e.ctrlKey && !e.metaKey && !e.altKey && !isModifierKey(e) && startSequence(e, scopes)) {
      e.preventDefault();
      e.stopPropagation();
      return true;
    }
    return false;
  }
  if (editorScope && (m.def.scope ?? 'global') !== editorScope && !isChord(m.binding)) return false;
  e.preventDefault();
  e.stopPropagation();
  runCommand(m.def.id, e);
  return true;
}

// --- Holding Ctrl: shortcut badges on all buttons ----------------------------------------------
let holdTimer = 0;
function onHoldDown(e: KeyboardEvent) {
  // Keyboard mode: whoever navigates with Tab or F keys gets the hint bar (HintBar)
  if (e.key === 'Tab' || /^F\d{1,2}$/.test(e.key)) ui.keyboardMode = true;
  clearTimeout(holdTimer);
  if ((e.key === (mac ? 'Meta' : 'Control')) && !e.repeat && !e.shiftKey && !e.altKey) {
    holdTimer = window.setTimeout(() => { ui.keyHints = true; }, 700);
  } else ui.keyHints = false;
}
function onHoldEnd() {
  clearTimeout(holdTimer);
  ui.keyHints = false;
}
function onPointer() {
  onHoldEnd();
  ui.keyboardMode = false;
}

/** The app's only global keydown listener. */
export function installKeyDispatcher(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return;
    dispatch(e, activeScopes());
  };
  // Overlays must get the keys before everything else (CodeMirror too)
  // The second key of a sequence belongs to the sequence: catch it before element handlers
  // (otherwise e.g. the file tree's type-ahead takes the H of G H and the sequence never completes)
  const onSeqKey = (e: KeyboardEvent) => {
    if (!pending || e.isComposing) return;
    if (continueSequence(e)) { e.preventDefault(); e.stopPropagation(); }
  };
  const onModalKey = (e: KeyboardEvent) => {
    if (!reg.modal.length) return;
    dispatch(e, [reg.modal[reg.modal.length - 1]]);
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keydown', onSeqKey, true);
  window.addEventListener('keydown', onModalKey, true);
  window.addEventListener('keydown', onHoldDown, true);
  window.addEventListener('keyup', onHoldEnd, true);
  window.addEventListener('blur', onHoldEnd);
  window.addEventListener('pointerdown', onPointer, true);
  void detectLayout();
  void loadUserKeys();
  return () => {
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keydown', onSeqKey, true);
    window.removeEventListener('keydown', onModalKey, true);
    window.removeEventListener('keydown', onHoldDown, true);
    window.removeEventListener('keyup', onHoldEnd, true);
    window.removeEventListener('blur', onHoldEnd);
    window.removeEventListener('pointerdown', onPointer, true);
  };
}

/**
 * For CodeMirror: the app's shortcuts run before its own key bindings
 * (otherwise e.g. its Ctrl+I "select syntax" wins over "Italic" and Alt+← over "Back").
 */
export function commandKeys(scope: Scope): Extension {
  return Prec.highest(EditorView.domEventHandlers({
    // Search with all active scopes, so that a match via the character (e.g. Ctrl+# global)
    // wins over a match via the physical key (Ctrl+3 in the editor)
    keydown: (e, view) => !reg.modal.length && !editorKeyFilter(e, view) && dispatch(e, activeScopes(), scope),
  }));
}

// ---------------------------------------------------------------------------------------------
// Recently used

export const recent = reactive({ commands: getPref<string[]>('state', 'commands.recent', []) });

function noteRecent(id: string) {
  recent.commands = [id, ...recent.commands.filter((x) => x !== id)].slice(0, 12);
  setPref('state', 'commands.recent', recent.commands);
}

// Tips: whoever triggers a command that has a shortcut three times with the mouse gets one hint about it.
export const tips = reactive({ get on(): boolean { return getSetting('tips.enabled'); }, shown: new Set(getPref<string[]>('state', 'tips.shown', [])) });
const mouseUses = new Map<string, number>();

// Notice line (core/notice.ts): still offered here so existing imports keep working
export { setTipSink, showNotice };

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
  showNotice(t('core.tipShortcut', { title: reg.defs.get(id)?.title ?? id, keys: k, all: shortcut('app.shortcuts') }));
}

let files: string[] = getPref<string[]>('project', 'files.recent', []).filter((x) => typeof x === 'string');

export function noteRecentFile(f: string) {
  files = [f, ...files.filter((x) => x !== f)].slice(0, 15);
  setPref('project', 'files.recent', files);
}

export function recentFiles(): string[] {
  return files;
}

// ---------------------------------------------------------------------------------------------
// Overlays of the app (palette, shortcut overview)

/** Entry of a picker (openPicker), e.g. target for "Move to …" */
export interface PickItem { key: string; label: string; detail?: string; icon?: string; /** Status: a dot in its color instead of an icon */ status?: string; run: () => unknown }

export const ui = reactive({
  /** Open palette with initial content ('' = pages, '>' = commands, '@' = headings) or a custom picker */
  palette: null as null | { id: number; initial: string; scopes: string[]; returnFocus: Element | null; pick?: { placeholder: string; items: PickItem[] } },
  shortcuts: null as null | { scopes: string[]; returnFocus: Element | null },
  /** Settings dialog open (ui/SettingsDialog.vue) */
  settings: null as null | { returnFocus: Element | null },
  /** Running key sequence: which keys continue (next-key hint) */
  pending: null as null | { prefix: string; items: { keys: string; title: string }[] },
  /** Ctrl is held: show shortcuts on all buttons */
  keyHints: false,
  /** Currently operated by keyboard (Tab/F keys); a mouse click ends it */
  keyboardMode: false,
  /** Jump mode open */
  jump: false,
});

let paletteSeq = 0;

export function openPalette(initial = '') {
  ui.shortcuts = null;
  ui.palette = { id: ++paletteSeq, initial, scopes: activeScopes(), returnFocus: document.activeElement };
}

/** Palette as a picker with custom entries. */
export function openPicker(placeholder: string, items: PickItem[]) {
  ui.shortcuts = null;
  ui.palette = { id: ++paletteSeq, initial: '', scopes: activeScopes(), returnFocus: document.activeElement, pick: { placeholder, items } };
}

export function openSettings() {
  ui.palette = null;
  ui.shortcuts = null;
  ui.settings = { returnFocus: document.activeElement };
}

export function openShortcuts() {
  ui.palette = null;
  ui.settings = null;
  ui.shortcuts = { scopes: activeScopes(), returnFocus: document.activeElement };
}

