// The app's only keydown dispatcher: finds the command for a key press in the active scopes and runs it, waits for
// the second key of a sequence (G H), shows the shortcuts while Ctrl is held. commandKeys() gives CodeMirror the same
// shortcuts before its own key bindings.
import { Prec, type Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import type { CommandDef, Scope } from '../commandDefs';
import { parseBinding, parseSequence, isSequence, matches, needsCodeFallback, isChord, displayKey, localKey, type Binding, type KeyInput } from '../keys';
import { allCommands, commandDef, hasHandler, canRun, runCommand } from './registry';
import { bindingsOf, mac, kb, detectLayout, learnLayout, loadUserKeys } from './bindings';
import { activeScopes, modalOpen, topModal } from './scopes';
import { ranByKey, ui } from './overlays';

/** Does the text editor claim a key before the app dispatcher (e.g. Ctrl+B in Vim normal mode = page up)? */
type EditorKeyFilter = (e: KeyboardEvent, view: EditorView) => boolean;
let editorKeyFilter: EditorKeyFilter = () => false;
export function setEditorKeyFilter(f: EditorKeyFilter) {
  editorKeyFilter = f;
}

/** Pass a key from an editor directly to the app dispatcher (Vim normal mode: Esc = up one level). */
export function dispatchToApp(e: KeyboardEvent): boolean {
  return !modalOpen.value && dispatch(e, activeScopes());
}

/**
 * For CodeMirror: keys for which `test` is true are seen neither by the editor nor by the app. They are stopped in
 * the capture phase, but without preventDefault, so the browser triggers its real paste/cut
 * (Vim mode: Ctrl+V, Ctrl+X).
 */
export function passKeysToBrowser(test: EditorKeyFilter): Extension {
  return ViewPlugin.fromClass(class {
    private onKey = (e: KeyboardEvent) => { if (!modalOpen.value && test(e, this.view)) e.stopPropagation(); };
    constructor(private view: EditorView) { view.dom.addEventListener('keydown', this.onKey, true); }
    destroy() { this.view.dom.removeEventListener('keydown', this.onKey, true); }
  });
}

type Ctx = 'form' | 'code' | null;

function textContext(target: EventTarget | null): Ctx {
  if (!(target instanceof Element)) return null;
  if (target.closest('.cm-editor')) return 'code';
  if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return 'form';
  return null;
}

/** Is the shortcut used where the focus is? In text fields and editors only chords, unless the command allows more. */
function usableIn(d: CommandDef, b: Binding, ctx: Ctx): boolean {
  if (ctx === 'form') return d.forms ?? isChord(b);
  if (ctx === 'code') return d.code ?? isChord(b);
  return true;
}

/** Shortcuts of the command that work with the focus on `target` (e.g. "Ctrl+#" instead of "?" in the editor). */
export function usableBindings(id: string, target: EventTarget | null = document.activeElement): string[] {
  const d = commandDef(id);
  if (!d) return [];
  const ctx = textContext(target);
  // Sequences (G T) only start outside text fields (see dispatch)
  return bindingsOf(id).filter((k) => (isSequence(k) ? ctx === null : usableIn(d, bindingOf(k), ctx)));
}

const parsed = new Map<string, Binding>();
function bindingOf(s: string): Binding {
  let b = parsed.get(s);
  if (!b) { b = parseBinding(s); parsed.set(s, b); }
  return b;
}

function runByKey(def: CommandDef, e: KeyboardEvent) {
  ranByKey.value = { title: def.title, event: e };
  runCommand(def.id, e);
}

interface Match { def: CommandDef; binding: Binding }

function candidatesFor(scopes: string[]): CommandDef[] {
  return allCommands()
    .filter((d) => scopes.includes(d.scope ?? 'global') && hasHandler(d.id) && bindingsOf(d.id).length)
    .sort((a, b) => scopes.indexOf(a.scope ?? 'global') - scopes.indexOf(b.scope ?? 'global'));
}

/** Finds the matching command for the key press: first via the character in all scopes, then via the physical key. */
function findMatch(ev: KeyboardEvent, scopes: string[], ctx: Ctx): Match | undefined {
  const candidates = candidatesFor(scopes);
  const e = localKey(ev, kb.layout);
  for (const viaCode of [false, true]) {
    if (viaCode && !needsCodeFallback(e)) break;
    for (const d of candidates) {
      for (const k of bindingsOf(d.id)) {
        if (isSequence(k)) continue;
        const b = bindingOf(k);
        if (!matches(b, e, mac, viaCode)) continue;
        if (!usableIn(d, b, ctx)) continue;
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

/** Tells of every key press before anything else handles it, except of a held modifier (ui/regions.ts). It cannot stop it. */
export function onAnyKey(fn: () => void) {
  window.addEventListener('keydown', (e) => { if (!isModifierKey(e)) fn(); }, true);
}

const keyMatches = (b: Binding, ev: KeyboardEvent) => {
  const e: KeyInput = localKey(ev, kb.layout);
  return matches(b, e, mac) || (needsCodeFallback(e) && matches(b, e, mac, true));
};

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
  runByKey(hit.def, e);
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
  runByKey(m.def, e);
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
/** The hint bar goes after the click, not when the button goes down: the layout above it moves, and the click would miss. */
function onPointerDone() {
  setTimeout(() => { ui.keyboardMode = false; });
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
    const scope = topModal();
    if (scope === undefined) return;
    dispatch(e, [scope]);
  };
  // First of all listeners: the layout is known before any shortcut is matched (Ctrl+# on QWERTZ)
  window.addEventListener('keydown', learnLayout, true);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keydown', onSeqKey, true);
  window.addEventListener('keydown', onModalKey, true);
  window.addEventListener('keydown', onHoldDown, true);
  window.addEventListener('keyup', onHoldEnd, true);
  window.addEventListener('blur', onHoldEnd);
  window.addEventListener('pointerdown', onHoldEnd, true);
  window.addEventListener('pointerup', onPointerDone, true);
  window.addEventListener('pointercancel', onPointerDone, true);
  void detectLayout();
  void loadUserKeys();
  return () => {
    window.removeEventListener('keydown', learnLayout, true);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keydown', onSeqKey, true);
    window.removeEventListener('keydown', onModalKey, true);
    window.removeEventListener('keydown', onHoldDown, true);
    window.removeEventListener('keyup', onHoldEnd, true);
    window.removeEventListener('blur', onHoldEnd);
    window.removeEventListener('pointerdown', onHoldEnd, true);
    window.removeEventListener('pointerup', onPointerDone, true);
    window.removeEventListener('pointercancel', onPointerDone, true);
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
    keydown: (e, view) => !modalOpen.value && !editorKeyFilter(e, view) && dispatch(e, activeScopes(), scope),
  }));
}
