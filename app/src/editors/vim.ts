// Vim mode for all CodeMirror editors, Neovim-like (docs/19-vim-modus.md):
// clipboard like `clipboard=unnamedplus`, Ctrl+C/V/X as in the browser, a fixed rule for the other Ctrl keys.
import { EditorView } from '@codemirror/view';
import { Prec } from '@codemirror/state';
import { completionStatus } from '@codemirror/autocomplete';
import type { Extension } from '@codemirror/state';
import { vim, Vim, getCM } from '@replit/codemirror-vim';
import { runCommand, openPalette, setEditorKeyFilter, passKeysToBrowser, dispatchToApp, vimSettings } from '../core/commands';
import { skippedLines } from './lineNumbers';
import { ctrlOwner, pickPaste, writesClipboard, type VimMode } from './vimPolicy';

interface VimState {
  insertMode?: boolean; visualMode?: boolean;
  inputState?: { keyBuffer: string[]; prefixRepeat: string[]; operator: unknown; registerName?: string };
}
interface Register { linewise: boolean; blockwise: boolean; setText(t: string, linewise?: boolean, blockwise?: boolean): void; toString(): string }
interface RegisterController {
  registers: Record<string, Register>;
  getRegister(name?: string): Register;
  pushText(name: string | null | undefined, operator: string, text: string, linewise?: boolean, blockwise?: boolean): void;
  __sdClipboard?: boolean;
}
type Cm = NonNullable<ReturnType<typeof getCM>>;

function vimState(view: EditorView): VimState | undefined {
  return (getCM(view)?.state as { vim?: VimState } | undefined)?.vim;
}

function modeOf(view: EditorView): VimMode | null {
  const s = vimState(view);
  if (!s) return null;
  return s.insertMode ? 'insert' : s.visualMode ? 'visual' : 'normal';
}

/**
 * Vim is in normal mode and is not waiting for another key (no count, no operator, no register).
 * Only then may j/k and the letters on renderings be bound differently (livePreview.ts).
 */
export function vimIdleNormal(view: EditorView): boolean {
  const s = vimState(view);
  const i = s?.inputState;
  return !!s && !s.insertMode && !s.visualMode && !!i && !i.keyBuffer.length && !i.prefixRepeat.length && !i.operator && !i.registerName;
}

/**
 * Vim draws a block cursor (normal or visual mode). It shows the document's character under it, also one
 * a decoration hides (e.g. the "#" of a heading), so the line under it has to show its raw text.
 */
export function vimBlockCursor(view: EditorView): boolean {
  const s = vimState(view);
  return !!s && !s.insertMode;
}

// --- Clipboard -------------------------------------------------------------------------------

/** What Dyadox last wrote to the clipboard; by this `p` recognizes foreign content. */
let lastWritten: string | null = null;

function writeClipboard(text: string) {
  lastWritten = text;
  navigator.clipboard?.writeText(text).catch(() => { /* without permission the Vim register remains */ });
}

function readClipboard(): Promise<string | null> {
  if (!navigator.clipboard?.readText) return Promise.resolve(null);
  return navigator.clipboard.readText().catch(() => null);
}

const rc = Vim.getRegisterController() as unknown as RegisterController;
if (!rc.__sdClipboard) {
  rc.__sdClipboard = true;
  const push = rc.pushText.bind(rc);
  rc.pushText = (name, operator, text, linewise, blockwise) => {
    const reg = name === '*' ? '+' : name;
    push(reg, operator, text, linewise, blockwise);
    if (writesClipboard(reg, operator, vimSettings.deleteToClipboard)) {
      writeClipboard(linewise && !text.endsWith('\n') ? `${text}\n` : text);
    }
  };
}
// "* is the same as "+ (on Linux actually the selection, in the browser there is only one clipboard)
try { Vim.defineRegister('*', rc.registers['+'] as never); } catch { /* already defined (hot reload) */ }

// p/P: a new clipboard wins, otherwise the register (which knows whether whole lines were copied)
Vim.defineAction('paste', function (this: { continuePaste: (...a: unknown[]) => void }, cm: Cm, args: { registerName?: string }, vim: unknown) {
  const name = args.registerName === '*' ? '+' : args.registerName;
  const reg = rc.getRegister(name);
  const system = !name || name === '"' || name === '+';
  if (!system) { this.continuePaste(cm, args, vim, reg.toString(), reg); return; }
  void readClipboard().then((clip) => {
    const p = pickPaste(clip, lastWritten, { text: reg.toString(), linewise: reg.linewise });
    if (p.fromClipboard) {
      reg.setText(p.text, p.linewise);
      lastWritten = p.text;
    }
    this.continuePaste(cm, args, vim, reg.toString(), reg);
  });
});

// --- Keys -------------------------------------------------------------------------------------

// Undo is app-wide (across all files, also changes from the UI) – Vim should use the same
Vim.defineAction('sdUndo', () => { runCommand('app.undo'); });
Vim.defineAction('sdRedo', () => { runCommand('app.redo'); });
Vim.mapCommand('u', 'action', 'sdUndo', {}, { context: 'normal' });
Vim.mapCommand('<C-r>', 'action', 'sdRedo', {}, { context: 'normal' });
// j/k with a count (5j) go as far as pressing j five times. A single j/k in normal mode stops at a drawn diagram (one
// stop for the whole block, see stopAtBlocks in livePreview.ts); with a count, the package would count the lines
// hidden in the block. Like Neovim over a closed fold, and like the relative line numbers (lineNumbers.ts), a block
// that replaces several lines is one line here too.
type Pos = { line: number; ch: number };
type MotionArgs = { repeat: number; repeatOffset?: number; forward?: boolean };
type MotionState = { lastMotion: unknown; lastHPos: number };
type MotionFn = (cm: { cm6: EditorView }, head: Pos, args: MotionArgs, vim: MotionState) => Pos;
Vim.defineMotion('sdMoveByLines', function (this: Record<string, MotionFn>, cm: { cm6: EditorView }, head: Pos, args: MotionArgs, vim: MotionState) {
  const doc = cm.cm6.state.doc;
  const skipped = skippedLines(cm.cm6);
  const hiddenIn = (line: number) => skipped.find(([a, b]) => line >= a && line <= b);
  // Document lines count from 1, Vim's positions from 0
  let line = head.line + 1;
  for (let i = args.repeat + (args.repeatOffset || 0); i > 0; i--) {
    const next = args.forward ? line + 1 : line - 1;
    if (next < 1 || next > doc.lines) break;
    const block = hiddenIn(next);
    line = !block ? next : args.forward ? block[1] + 1 : block[0] - 1;
    if (line > doc.lines) { line = block![0] - 1; break; }
  }
  // Keep the column across vertical moves, like the package does
  const vertical = [this.sdMoveByLines, this.moveByLines, this.moveByDisplayLines, this.moveByScroll, this.moveToColumn, this.moveToEol];
  if (!vertical.includes(vim.lastMotion as MotionFn)) vim.lastHPos = head.ch;
  const text = doc.line(line).text;
  const Ctor = head.constructor as new (line: number, ch: number) => Pos;
  return new Ctor(line - 1, Math.max(0, Math.min(vim.lastHPos, text.length)));
} as never);
// dd, yy, cc and Y: the package takes only the cursor's line, so at a drawn diagram dd removed just its first line
// (the opening tag). Here a block that replaces several lines counts as one line, as for j/k: the whole block goes,
// and 3dd takes the block and the two lines after it.
Vim.defineMotion('expandToLine', function (cm: { cm6: EditorView }, head: Pos, args: MotionArgs) {
  const doc = cm.cm6.state.doc;
  const skipped = skippedLines(cm.cm6);
  // skippedLines leaves out a block's first line, the one the cursor stops on
  const blockAt = (line: number) => skipped.find(([a, b]) => line >= a - 1 && line <= b);
  const firstOf = (line: number) => { const b = blockAt(line); return b ? b[0] - 1 : line; };
  const lastOf = (line: number) => blockAt(line)?.[1] ?? line;
  // Document lines count from 1, Vim's positions from 0
  const start = firstOf(head.line + 1);
  let end = lastOf(start);
  for (let i = args.repeat - 1; i > 0 && end < doc.lines; i--) end = lastOf(end + 1);
  const Ctor = head.constructor as new (line: number, ch: number) => Pos;
  // [anchor, head] sets both ends of the operator's range
  return [new Ctor(start - 1, 0), new Ctor(end - 1, Infinity)];
} as never);
Vim.mapCommand('j', 'motion', 'sdMoveByLines', { forward: true, linewise: true }, {});
Vim.mapCommand('k', 'motion', 'sdMoveByLines', { forward: false, linewise: true }, {});
// Block selection: Ctrl+V pastes, therefore Ctrl+Q (like Vim on Windows) and Ctrl+Alt+V (Firefox/Linux quits with Ctrl+Q)
Vim.mapCommand('<C-A-v>', 'action', 'toggleVisualMode', { blockwise: true }, {});

// Vim keys (Ctrl+B = page up etc.) before the app dispatcher, see vimPolicy.ts
setEditorKeyFilter((e, view) => {
  const m = modeOf(view);
  return !!m && ctrlOwner(e, m) === 'vim';
});

// Ctrl+V and Ctrl+X (visual) go directly to the browser: real paste, no permission prompt
const browserKeys = passKeysToBrowser((e, view) => {
  const m = modeOf(view);
  return !!m && ctrlOwner(e, m) === 'browser';
});

/**
 * Esc in normal mode when Vim is waiting for nothing: to the app (one level back, to the canvas …).
 * In insert or visual mode and with open completion Esc stays with Vim or CodeMirror.
 */
const escToApp = Prec.highest(EditorView.domEventHandlers({
  keydown: (e, view) => {
    if (e.key !== 'Escape' || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.repeat) return false;
    if (!vimIdleNormal(view) || completionStatus(view.state) !== null) return false;
    return dispatchToApp(e);
  },
}));

/** After pasting or cutting over a selection, back to normal mode. */
function leaveVisual(view: EditorView) {
  setTimeout(() => {
    const cm = getCM(view);
    if (cm && vimState(view)?.visualMode) Vim.exitVisualMode(cm as never, false);
  });
}
const afterClipboard = EditorView.domEventObservers({
  paste: (_e, view) => leaveVisual(view),
  cut: (_e, view) => leaveVisual(view),
});

// --- Ex commands -----------------------------------------------------------------------------

const save = () => { runCommand('app.save'); };
const quit = () => { runCommand('nav.back'); };
Vim.defineEx('write', 'w', save);
Vim.defineEx('quit', 'q', quit);
Vim.defineEx('wq', 'wq', () => { save(); quit(); });
Vim.defineEx('xit', 'x', () => { save(); quit(); });
Vim.defineEx('edit', 'e', (_cm, params) => { openPalette(params.argString?.trim() ?? ''); });

/** The extension for an editor; must come before all other key bindings. */
export function vimExtension(): Extension {
  return vimSettings.on ? [vim({ status: true }), escToApp, browserKeys, afterClipboard] : [];
}
