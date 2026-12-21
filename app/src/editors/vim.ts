// The Vim mode at the start: the package and its bindings (editors/vimMode.ts) load only when Vim is turned on.
// Until they are there, an editor runs without Vim and gets it as soon as they arrive (editors/cm.ts).
import { ref } from 'vue';
import type { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { vimSettings } from '../core/commands';

let mode: typeof import('./vimMode') | null = null;
let loading: Promise<unknown> | null = null;
/** Becomes true when the Vim module has loaded; the editors then take it in. */
export const vimLoaded = ref(false);

function load() {
  loading ??= import('./vimMode').then((m) => {
    mode = m;
    vimLoaded.value = true;
  });
}

/** The extension for an editor (empty while Vim is off or still loading); must come before all other key bindings. */
export function vimExtension(): Extension {
  if (!vimSettings.on) return [];
  if (!mode) {
    load();
    return [];
  }
  return mode.vimExtension();
}

/**
 * Vim is in normal mode and is not waiting for another key (no count, no operator, no register).
 * Only then may j/k and the letters on renderings be bound differently (livePreview.ts).
 */
export function vimIdleNormal(view: EditorView): boolean {
  return !!mode && mode.vimIdleNormal(view);
}
