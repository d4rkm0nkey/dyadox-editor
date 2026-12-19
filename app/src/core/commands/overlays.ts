// Overlays of the app: command palette (also as a picker), shortcut overview, settings dialog, and the hints of the
// dispatcher (next keys of a sequence, shortcuts while Ctrl is held, keyboard mode).
import { reactive, shallowRef } from 'vue';
import { activeScopes } from './scopes';

/** Entry of a picker (openPicker), e.g. target for "Move to …" */
export interface PickItem { key: string; label: string; detail?: string; icon?: string; /** Status: a dot in its color instead of an icon */ status?: string; run: () => unknown }

export const ui = reactive({
  /** Open palette with initial content ('' = pages, '>' = commands, '#' or '@' = headings) or a custom picker */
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

/** The last command run by a key press, and that key press (key display) */
export const ranByKey = shallowRef<{ title: string; event: KeyboardEvent } | null>(null);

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
