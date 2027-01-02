// Plugin registry: each plugin = parser + renderer + editor + serializer for one diagram type.
import type { Positions } from './store';
import { translate, UI_LANGUAGES } from './i18n';

export interface AttrSpec {
  label: string;
  type: 'text' | 'number' | 'enum' | 'color' | 'textarea';
  values?: string[];
  default?: string;
  help?: string;
}

/** Something wrong in the shorthand of a component. */
export interface LineProblem {
  /** Counts from 0 in the raw content (line 0 = rest of the line with the opening tag) */
  line: number;
  message: string;
  /** Without it an error */
  severity?: 'warning';
  /** The characters of the line it is about (columns from 0, end not included); without it the whole line */
  span?: [from: number, to: number];
  /** What was probably meant: text that replaces the span */
  fix?: string;
}

export interface PluginCtx {
  el: HTMLElement;
  root: ShadowRoot;
  raw: string;                    // content between opening and closing tag
  attrs: Record<string, string>;
  file: string;                   // file the plugin stands in ('' = unknown)
  outerStart: number;             // absolute position of "<" in the file (-1 = unknown)
  innerStart: number;             // absolute position of the content
  layoutKey: string;
  layoutFile: string | null;      // page or view whose layout.json applies (null = not in a file)
  positions: Positions | undefined;
  editable: boolean;              // in an editor context (shows edit buttons)
  depth: number;
  /**
   * Only in an editor context with its own .viz file: store positions moved by hand in layout.json
   * (e.g. dragging in the preview of the HTML editor). Creates an id if needed.
   */
  savePositions?(moves: Positions, remove?: string[]): void;
  /**
   * Also only in an editor context: change the content between the tags (create element, connect).
   * `update` gets the current content of the file, not the one from the last draw.
   */
  editRaw?(update: (raw: string) => string): void;
  /** Renders embedded HTML/Markdown (e.g. <part> content) with correct positions. */
  renderFragment(container: HTMLElement, text: string, offsetInRaw: number): void;
  /** Attributes for a link written in the content, relative to `file`: the same a Markdown link gets (data-sd-link, broken mark). */
  linkAttrs?(href: string): Record<string, string>;
}

export type EditorKind = 'graph' | 'board' | 'properties' | 'timeline';

export interface PluginDef {
  name: string;               // custom element name, e.g. "sd-c4-context"
  alias: string;              // short name in the document, e.g. "c4-context"
  title: string;
  icon: string;               // a character/emoji for palette and tree
  description: string;
  attributes?: Record<string, AttrSpec>;
  editor: EditorKind;
  parts?: { node?: boolean; named?: string[] };
  /** Fixed part of the format (e.g. <code-file>): always available, not only via components/ of the documentation. */
  core?: boolean;
  /** Content is HTML/Markdown (card, board, columns) instead of shorthand. */
  htmlContent?: boolean;
  /** Content is a shorthand of its own (sequence, pipeline, bars): show the source in the properties editor. */
  textContent?: boolean;
  css?: string;
  template: string;           // example to insert
  /** Variant of an editor that several types share, kept by types that extend this one: 'gantt' for the timeline editor. */
  behavior?: 'gantt';
  /** Cheat sheet: notation → meaning (picker dialog, autocompletion) */
  syntax?: { code: string; text: string }[];
  /** What is the type good for? (one sentence for the picker dialog) */
  useWhen?: string;
  render(ctx: PluginCtx): void | Promise<void>;
  /**
   * Checks the shorthand without drawing: for `dyadox check` (in Node) and for the marks while writing
   * (editors/problems.ts).
   */
  validate?(raw: string, attrs: Record<string, string>): LineProblem[];
}

/** Converts error texts "Line 3: …" (counting from 1, in any UI language) into { line, message }. */
export function lineErrors(errors: string[]): { line: number; message: string }[] {
  const words = UI_LANGUAGES.map((l) => translate(l, 'common.line').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`^(?:${words.join('|')}) (\\d+):\\s*`);
  return errors.map((e) => {
    const m = re.exec(e);
    return m ? { line: Number(m[1]) - 1, message: e.slice(m[0].length) } : { line: 0, message: e };
  });
}

const byName = new Map<string, PluginDef>();
const byAlias = new Map<string, PluginDef>();
const registerListeners = new Set<(def: PluginDef) => void>();

/** Registers or replaces a plugin (also at runtime, e.g. from components/). */
export function registerPlugin(def: PluginDef) {
  const old = byName.get(def.name);
  if (old && old.alias !== def.alias) byAlias.delete(old.alias);
  byName.set(def.name, def);
  byAlias.set(def.alias, def);
  registerListeners.forEach((fn) => fn(def));
  announceChange();
}

export function unregisterPlugin(name: string) {
  const old = byName.get(name);
  if (!old) return;
  byName.delete(name);
  byAlias.delete(old.alias);
  announceChange();
}

/** Called on every registration (e.g. to define the custom element). */
export function onPluginRegistered(fn: (def: PluginDef) => void) {
  registerListeners.add(fn);
  for (const d of byName.values()) fn(d);
}

let changeTimer = 0;
/** Reports changed plugins to the UI in one batch (re-render). */
function announceChange() {
  if (typeof window === 'undefined') return;
  clearTimeout(changeTimer);
  changeTimer = window.setTimeout(() => window.dispatchEvent(new CustomEvent('sd-plugins-changed')), 30);
}

export function pluginFor(tag: string): PluginDef | undefined {
  const t = tag.toLowerCase();
  return byName.get(t) ?? byAlias.get(t);
}

/** May stick out of the text column (diagrams, boards, charts); text-like blocks (card, columns, kpi …) stay in it. */
export function isWide(def: PluginDef): boolean {
  return def.editor !== 'properties' || !!def.textContent;
}

export function isPluginTag(tag: string): boolean {
  return !!pluginFor(tag);
}

/**
 * Restoring a missing type from the catalog (set by core/components.ts). The placeholder for an unknown tag
 * (core/render.ts) offers a button when `can` says the catalog has the type.
 */
export const typeRestore = {
  can: (_name: string): boolean => false,
  run: async (_name: string): Promise<void> => {},
};

export function allPlugins(): PluginDef[] {
  return [...byName.values()];
}

// Module with state (registrations, custom elements): reload the whole page on changes,
// otherwise an open tab shows types as "unknown".
if (import.meta.hot) import.meta.hot.accept(() => location.reload());
