// What the key display (ui/KeyDisplay.vue) shows for a key press: shortcuts and special keys as keys, typed text
// as one growing piece of text. Pure functions without DOM so they can be tested.
import { bindingFromEvent, type KeyInput } from './keys';

export interface KeyEntry {
  id: number;
  /** A key or shortcut in the notation of core/keys.ts … */
  binding?: string;
  /** … or text typed into a field */
  text?: string;
  /** How often the same key was pressed in a row */
  count: number;
  /** The command it ran */
  title?: string;
}

const MAX_ENTRIES = 4;
const MAX_TEXT = 32;

/** `typing`: the focus is in a text field, so characters are text and not shortcuts. Returns a new list. */
export function addKey(entries: readonly KeyEntry[], e: KeyInput, mac: boolean, typing: boolean, altGraph = false): KeyEntry[] {
  if (e.key === 'Dead' || e.key === 'Unidentified' || e.key === 'Process') return [...entries];
  const last = entries.at(-1);
  const id = (last?.id ?? 0) + 1;
  const push = (entry: KeyEntry) => [...entries, entry].slice(-MAX_ENTRIES);
  const chars = [...e.key];
  // AltGr reports Ctrl+Alt on Windows, but types a character (@, {, |)
  if (typing && chars.length === 1 && (altGraph || (!e.ctrlKey && !e.metaKey && !e.altKey))) {
    if (last?.text === undefined) return push({ id, text: e.key, count: 1 });
    const text = [...last.text, ...chars];
    const cut = text.length > MAX_TEXT ? ['…', ...text.slice(1 - MAX_TEXT)] : text;
    return [...entries.slice(0, -1), { ...last, text: cut.join('') }];
  }
  const binding = bindingFromEvent(e, mac);
  if (!binding) return [...entries]; // modifier alone
  if (last?.binding === binding) return [...entries.slice(0, -1), { ...last, count: last.count + 1 }];
  return push({ id, binding, count: 1 });
}
