// Vim mode: who owns a Ctrl key, and what does `p` paste? Pure functions, see docs/19-vim-modus.md.

export type VimMode = 'normal' | 'visual' | 'insert';

/**
 * - `vim`: Vim gets the key before the app dispatcher (e.g. Ctrl+B = page up instead of bold).
 * - `browser`: neither Vim nor the app see the key, the browser does its copy/paste.
 * - `null`: as without Vim mode (first app, then Vim, then browser).
 */
export type KeyOwner = 'vim' | 'browser' | null;

/** Ctrl keys that belong to Vim in normal and visual mode. Y stays with the app (redo). */
export const VIM_CTRL_KEYS = ['a', 'b', 'd', 'e', 'f', 'i', 'o', 'r', 'u', 'x'] as const;

export interface KeyLike { key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }

export function ctrlOwner(e: KeyLike, mode: VimMode): KeyOwner {
  // Only Ctrl alone. On macOS Mod = ⌘, there Ctrl keys stay with Vim anyway.
  if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return null;
  const k = e.key.length === 1 ? e.key.toLowerCase() : '';
  if (k === 'v') return 'browser';
  if (k === 'x') return mode === 'normal' ? 'vim' : 'browser';
  if (mode === 'insert') return null;
  return (VIM_CTRL_KEYS as readonly string[]).includes(k) ? 'vim' : null;
}

/**
 * What `p` pastes if the clipboard could be read (`clip`, otherwise `null`).
 * The clipboard is new if SuperDoc did not write it last itself.
 */
export function pickPaste(
  clip: string | null,
  lastWritten: string | null,
  register: { text: string; linewise: boolean },
): { text: string; linewise: boolean; fromClipboard: boolean } {
  if (clip && clip !== lastWritten) return { text: clip, linewise: clip.endsWith('\n'), fromClipboard: true };
  return { ...register, fromClipboard: false };
}

/** Write to the clipboard after `pushText(register, operator, …)` – like `clipboard=unnamedplus`. */
export function writesClipboard(register: string | null | undefined, operator: string, deleteToClipboard: boolean): boolean {
  if (register === '_') return false;
  if (register === '+' || register === '*') return true;
  if (register && register !== '"') return false; // named registers stay internal
  return operator === 'yank' || deleteToClipboard;
}

// --- Renderings in the page editor (normal mode) -----------------------------------------------

export type BlockAct = 'edit' | 'src' | 'full' | 'export';

/** Letter per button of a selected rendering; shown as a badge on the button in normal mode. */
export const BLOCK_KEYS: Record<BlockAct, string> = { edit: 'e', src: 's', full: 'f', export: 'x' };

const plain = (e: KeyLike) => !e.ctrlKey && !e.altKey && !e.metaKey;

/** Button a key triggers when a rendering is selected (Enter = edit). */
export function blockAction(e: KeyLike): BlockAct | null {
  if (!plain(e)) return null;
  if (e.key === 'Enter' && !e.shiftKey) return 'edit';
  const hit = (Object.keys(BLOCK_KEYS) as BlockAct[]).find((a) => BLOCK_KEYS[a] === e.key);
  return hit ?? null;
}

/** j/k and ↓/↑ without modifiers: one line on, renderings count as one stop. */
export function verticalKey(e: KeyLike): 1 | -1 | null {
  if (!plain(e) || e.shiftKey) return null;
  if (e.key === 'j' || e.key === 'ArrowDown') return 1;
  if (e.key === 'k' || e.key === 'ArrowUp') return -1;
  return null;
}
