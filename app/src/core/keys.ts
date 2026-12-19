// Keyboard shortcuts: notation, matching against key presses, display, conflicts.
// Pure functions without DOM so they can be tested.
//
// Notation: parts joined with "+", e.g. `Mod+Shift+P`, `Alt+ArrowLeft`, `?`, `Delete`, `+`.
// Key sequences with spaces: `G H` = first G, then H (like GitHub/Gmail).
//   Mod   = Ctrl (Windows, Linux) or ⌘ (macOS)
//   Shift = Shift, Alt = Alt or ⌥
//   Key   = letter/digit in lower case, symbols as typed, otherwise `KeyboardEvent.key` (Escape, ArrowUp, F1 …)
import { t } from './i18n';

/** Object whose values are translated when read (texts are needed only after the UI language is set). */
function translated<K extends string>(keys: Record<K, Parameters<typeof t>[0]>): Record<K, string> {
  const out = {} as Record<K, string>;
  for (const k of Object.keys(keys) as K[]) Object.defineProperty(out, k, { get: () => t(keys[k]), enumerable: true });
  return out;
}

export type Layout = 'de' | 'us';
export const LAYOUTS: Record<Layout, string> = translated({ de: 'core.layoutDe', us: 'core.layoutUs' });

export interface Binding { mod: boolean; shift: boolean; alt: boolean; key: string }

/** Binding preset: standard, or additionally Vim keys (hjkl) in the tree and canvases. */
export type Preset = 'standard' | 'vim';
export const PRESETS: Record<Preset, string> = translated({ standard: 'core.presetStandard', vim: 'core.presetVim' });

/** Shortcuts of a command: the same for all layouts or different per layout, `vim` only with the Vim preset. */
export type KeySpec = string[] | { all?: string[]; de?: string[]; us?: string[]; vim?: string[] };

export function keysFor(spec: KeySpec | undefined, layout: Layout, preset: Preset = 'standard'): string[] {
  if (!spec) return [];
  if (Array.isArray(spec)) return spec;
  return [...(spec.all ?? []), ...(spec[layout] ?? []), ...(preset === 'vim' ? spec.vim ?? [] : [])];
}

/** Key sequence? (`G H`; the space bar itself is called `Space`) */
export function isSequence(s: string): boolean {
  return s.trim().includes(' ');
}

export function parseSequence(s: string): Binding[] {
  return s.trim().split(/\s+/).map(parseBinding);
}

export function parseBinding(s: string): Binding {
  if (isSequence(s)) throw new Error(t('core.keyIsSequence', { keys: s }));
  const parts = s.split('+');
  // "+" as key: `+` → ['', ''], `Mod++` → ['Mod', '', '']
  let key = parts.pop()!;
  if (key === '' && parts.length && parts[parts.length - 1] === '') { parts.pop(); key = '+'; }
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  for (const m of mods) if (!['mod', 'shift', 'alt'].includes(m)) throw new Error(t('core.keyUnknownModifier', { mod: m, keys: s }));
  return { mod: mods.has('mod'), shift: mods.has('shift'), alt: mods.has('alt'), key: normKey(key) };
}

function normKey(k: string): string {
  if (k === 'Space' || k === ' ') return 'Space';
  return k.length === 1 ? k.toLowerCase() : k;
}

/** Symbols that are typed with or without Shift depending on the layout: only the character counts. */
function isSymbol(k: string) {
  return k.length === 1 && !/[a-z0-9]/.test(k);
}

/** What is needed from a KeyboardEvent. */
export interface KeyInput { key: string; code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }

/**
 * Does the key press match the shortcut?
 * `viaCode`: match via the physical key (`code`) instead of the character (`key`). Needed for
 * digits with Shift (on QWERTZ Ctrl+Shift+7 produces the character "/") and for letters when
 * Alt produces a different character on macOS.
 */
export function matches(b: Binding, e: KeyInput, mac: boolean, viaCode = false): boolean {
  const mod = mac ? e.metaKey : e.ctrlKey;
  if (b.mod !== mod || b.alt !== e.altKey) return false;
  if (!mac && e.metaKey) return false;
  if (viaCode) {
    const k = codeKey(e.code);
    return k !== null && k === b.key && b.shift === e.shiftKey;
  }
  if (normKey(e.key) !== b.key) return false;
  return isSymbol(b.key) || b.shift === e.shiftKey;
}

function codeKey(code: string): string | null {
  const d = /^Digit(\d)$/.exec(code);
  if (d) return d[1];
  const k = /^Key([A-Z])$/.exec(code);
  return k ? k[1].toLowerCase() : null;
}

/**
 * Chrome on Linux reports the US character instead of an umlaut while Ctrl is held (Ctrl with the umlaut o arrives as Ctrl+;), so
 * that shortcuts work on non-Latin layouts. On QWERTZ this gives the umlaut back, by the physical key.
 */
const QWERTZ_UMLAUTS: Record<string, Record<string, string>> = {
  Semicolon: { ';': 'ö', ':': 'Ö' }, // i18n-ok: keys of the German layout
  Quote: { "'": 'ä', '"': 'Ä' }, // i18n-ok
  BracketLeft: { '[': 'ü', '{': 'Ü' }, // i18n-ok
  Minus: { '-': 'ß' }, // i18n-ok
};

/** The key press with the character the layout really has on that key (see QWERTZ_UMLAUTS). */
export function localKey(e: KeyInput, layout: Layout): KeyInput {
  const key = layout === 'de' ? QWERTZ_UMLAUTS[e.code]?.[e.key] : undefined;
  if (!key) return e;
  return { key, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey };
}

/**
 * Which layout a key press reveals: the character a physical key types differs between QWERTZ and QWERTY
 * (KeyY types z, Backslash types #, Semicolon types an umlaut). Undefined for keys that are the same on both.
 * Works in every browser, unlike navigator.keyboard (missing in Firefox and Safari, often wrong on Linux/Wayland).
 */
export function layoutFromKey(e: Pick<KeyInput, 'key' | 'code' | 'altKey'>): Layout | undefined {
  if (e.altKey) return undefined; // Alt/AltGr types other characters
  const k = e.key.toLowerCase();
  if ('äöüß'.includes(k) && k.length === 1) return 'de'; // i18n-ok: the umlauts of QWERTZ
  if (e.code === 'KeyY') return k === 'z' ? 'de' : k === 'y' ? 'us' : undefined;
  if (e.code === 'KeyZ') return k === 'y' ? 'de' : k === 'z' ? 'us' : undefined;
  if (e.code === 'Backslash' && (k === '#' || k === "'")) return 'de';
  if (e.code === 'Slash' && (k === '-' || k === '_')) return 'de';
  if (e.code === 'Slash' && (k === '/' || k === '?')) return 'us';
  return undefined;
}

/** Only match via `code` if `key` is not a Latin letter or digit (otherwise Ctrl+Z on QWERTZ would also match Ctrl+Y). */
export function needsCodeFallback(e: KeyInput): boolean {
  return !/^[a-z0-9]$/i.test(e.key);
}

/** Does the shortcut have a modifier (or is it an F key)? Only those apply in text fields by default. */
export function isChord(b: Binding): boolean {
  return b.mod || b.alt || /^F\d{1,2}$/.test(b.key);
}

// ---------------------------------------------------------------------------------------------
// Display

const KEY_SYMBOLS: Record<string, string> = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Backspace: '⌫', Enter: 'Enter', Tab: 'Tab',
};
/** Key names that differ per UI language (catalog keys) */
const KEY_NAMES = translated({
  Escape: 'core.keyEscape', Delete: 'core.keyDelete', Space: 'core.keySpace',
  Insert: 'core.keyInsert', Home: 'core.keyHome', End: 'core.keyEnd', PageUp: 'core.keyPageUp', PageDown: 'core.keyPageDown',
}) as Record<string, string>;

/** The one notation of a shortcut on this platform (tooltips, badges, Kbd): "Ctrl+Shift+P" or "⌘⇧P"; sequences "G then H". */
export function displayKey(s: string, mac: boolean): string {
  if (isSequence(s)) return s.trim().split(/\s+/).map((p) => displayKey(p, mac)).join(` ${t('core.keyThen')} `);
  const b = parseBinding(s);
  const out: string[] = [];
  if (b.mod) out.push(mac ? '⌘' : t('core.keyMod'));
  if (b.alt) out.push(mac ? '⌥' : 'Alt');
  if (b.shift) out.push(mac ? '⇧' : t('core.keyShift'));
  out.push(KEY_SYMBOLS[b.key] ?? KEY_NAMES[b.key] ?? (b.key.length === 1 ? b.key.toUpperCase() : b.key));
  return out.join(mac ? '' : '+');
}

// ---------------------------------------------------------------------------------------------
// Conflicts

export interface KeyedDef { id: string; scope?: string; keys?: KeySpec }

function bindingId(b: Binding): string {
  return `${b.mod}|${b.alt}|${isSymbol(b.key) ? '*' : b.shift}|${b.key}`;
}

/** The same key twice in the same scope. Higher scopes (e.g. global) may be shadowed. */
export function findConflicts(defs: KeyedDef[], layout: Layout, preset: Preset = 'standard'): string[] {
  const seen = new Map<string, string>();
  const out: string[] = [];
  for (const d of defs) {
    for (const k of keysFor(d.keys, layout, preset)) {
      const id = `${d.scope ?? 'global'}|${parseSequence(k).map(bindingId).join(' ')}`;
      const other = seen.get(id);
      if (other && other !== d.id) out.push(`${layout}/${preset}: ${t('core.keyConflictDuplicate', { keys: k, scope: d.scope ?? 'global', first: other, second: d.id })}`);
      else seen.set(id, d.id);
    }
  }
  // A single key must not also be the start of a sequence in the same scope
  for (const [id, cmd] of seen) {
    const [scope, ...seq] = id.split('|');
    const parts = seq.join('|').split(' ');
    if (parts.length < 2) continue;
    const single = seen.get(`${scope}|${parts[0]}`);
    if (single) out.push(`${layout}: ${t('core.keyConflictSequence', { key: parts[0].split('|').pop()!, scope, single, sequence: cmd })}`);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Fuzzy search for palette and quick open

/** Score ≥ 0 if all characters of the query occur in order; otherwise -1. */
export function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase().replace(/\s+/g, '');
  if (!q) return 0;
  const lower = text.toLowerCase();
  let score = 0, ti = 0, prev = -2;
  for (const ch of q) {
    const i = lower.indexOf(ch, ti);
    if (i < 0) return -1;
    if (i === prev + 1) score += 5;                            // contiguous
    if (i === 0 || /[\s/._\-(]/.test(lower[i - 1])) score += 8; // word start
    score -= Math.min(i - ti, 10) * 0.2;                       // gaps cost a little
    prev = i;
    ti = i + 1;
  }
  if (lower.includes(q)) score += 15;
  return score - lower.length * 0.02;
}

// ---------------------------------------------------------------------------------------------
// Recording: key press → notation (for custom shortcuts in the overview)

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS']);

/** e.g. Ctrl+Shift+d → "Mod+Shift+D", Shift+/ (= "?" on the US layout) → "?". Modifiers alone → null. */
export function bindingFromEvent(e: KeyInput, mac: boolean): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  const mod = mac ? e.metaKey : e.ctrlKey;
  let key: string;
  let shift = e.shiftKey;
  const code = codeKey(e.code);
  if (e.key === ' ') key = 'Space';
  else if (/^[a-z]$/i.test(e.key)) key = e.key.toUpperCase();
  else if (code && (mod || e.altKey) && (e.shiftKey || e.altKey)) key = code.toUpperCase(); // Ctrl+Shift+7, ⌥+P on macOS
  else if (/^\d$/.test(e.key)) key = e.key;
  else if (e.key.length === 1) { key = e.key; shift = false; } // symbol: Shift is already part of the character
  else key = e.key;
  return [mod ? 'Mod' : '', e.altKey ? 'Alt' : '', shift ? 'Shift' : '', key].filter(Boolean).join('+');
}
