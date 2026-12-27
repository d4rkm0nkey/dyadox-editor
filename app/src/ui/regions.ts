// Large regions of the interface that F6 / Shift+F6 switch between:
//   file tree → breadcrumbs → editor → panel
// A region is an element with `data-region="…"`. Where the focus goes inside it:
//   1. a registered function (file tree: current entry)
//   2. an element with `data-focus-default` (e.g. canvas)
//   3. the text editor (.cm-content)
//   4. the first focusable element

import { nextTick } from 'vue';
import { onAnyKey } from '../core/commands/dispatch';

const focusers = new Map<string, () => boolean>();

/** Custom focus logic for a region; returns a function to unregister. */
export function registerFocuser(region: string, fn: () => boolean): () => void {
  focusers.set(region, fn);
  return () => { if (focusers.get(region) === fn) focusers.delete(region); };
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function visible(el: Element): boolean {
  return (el as HTMLElement).getClientRects().length > 0;
}

function regions(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-region]')].filter(visible);
}

/** Innermost region that holds the focus. */
export function currentRegion(): HTMLElement | null {
  const a = document.activeElement;
  return a && a !== document.body ? a.closest<HTMLElement>('[data-region]') : null;
}

/** Where the focus can go in a region (without subregions such as the panel in the editor). */
function targets(el: HTMLElement): HTMLElement[] {
  const inOwn = (x: Element) => x.closest('[data-region]') === el;
  return [
    ...el.querySelectorAll<HTMLElement>('[data-focus-default]'),
    ...el.querySelectorAll<HTMLElement>('.cm-content'),
    ...el.querySelectorAll<HTMLElement>(FOCUSABLE),
  ].filter((x) => inOwn(x) && visible(x));
}

function focusIn(el: HTMLElement): boolean {
  const own = focusers.get(el.dataset.region!);
  if (own && own()) return true;
  const t = targets(el)[0];
  if (!t) return false;
  t.focus();
  return document.activeElement === t || el.contains(document.activeElement);
}

/**
 * Can the focus move into this region? The properties editor (columns, card …) for example has no
 * canvas: then Esc in the panel should not go "to the canvas" (and do nothing) but one level back.
 */
export function canFocusRegion(name: string): boolean {
  const el = regions().find((r) => r.dataset.region === name);
  return !!el && (focusers.has(name) || targets(el).length > 0);
}

export function focusRegion(name: string): boolean {
  const el = regions().find((r) => r.dataset.region === name);
  return !!el && focusIn(el);
}

export function cycleRegion(dir: 1 | -1) {
  const list = regions();
  if (!list.length) return;
  const cur = currentRegion();
  let i = cur ? list.indexOf(cur) : -1;
  for (let n = 0; n < list.length; n++) {
    i = (i + dir + list.length) % list.length;
    if (focusIn(list[i])) return;
  }
}

// ---------------------------------------------------------------------------------------------
// Focus request: "the focus belongs in region X in a moment", even if the region is still being rebuilt
// (e.g. the tree after renaming the open page, which is reloaded in the process). Expires after one second, and as soon
// as the person clicks or presses a key: from then on they decide where the focus is. Otherwise the next key would go
// into the tree, where Delete deletes a page.

let wanted: { region: string; until: number } | null = null;

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('pointerdown', () => { wanted = null; }, true);
  onAnyKey(() => {
    const a = document.activeElement;
    // While the focus is nowhere, or in the dialog that is about to close, a key decides nothing
    if (a && a !== document.body && !a.closest('[role="dialog"]')) wanted = null;
  });
}

/** `now: false`: only note it (e.g. while a dialog is still open). */
export function requestFocus(region: string, now = true) {
  wanted = { region, until: Date.now() + 1000 };
  if (now) focusRegion(region);
}

/** Does another region want the focus right now? (Then, for example, a newly opened editor does not take it.) */
export function focusWanted(region: string): boolean {
  if (wanted && wanted.until < Date.now()) wanted = null;
  return wanted?.region === region;
}

/**
 * After a view change: do not leave the focus nowhere, but keep it where it is (dialog, palette, side panel, the page
 * editor that took it by itself). Runs `focus` only if the focus got lost.
 */
export async function whenFocusLost(focus: () => void) {
  await nextTick();
  await nextTick();
  const a = document.activeElement;
  if (!a || a === document.body || !a.isConnected) focus();
}

/** After a view change: the editor takes the focus if it is nowhere else. */
export function keepFocusInEditor() {
  return whenFocusLost(() => focusRegion('editor'));
}
