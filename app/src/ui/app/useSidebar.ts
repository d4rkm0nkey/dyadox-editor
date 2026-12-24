import { computed, nextTick, ref } from 'vue';
import { useEventListener } from '../../composables/useEventListener';
import { usePointerDrag } from '../../composables/usePointerDrag';
import { getPref, setPref } from '../../core/prefs';
import { focusRegion } from '../regions';
import { single } from '../../core/single';

/** Width of the file tree in px: limits and default. */
export const TREE_W = { min: 200, def: 252, max: 420 };

const clampTree = (w: number) => Math.round(Math.min(TREE_W.max, Math.max(TREE_W.min, w)));

/**
 * The sidebar with the file tree. Wider windows: it can be hidden and its width dragged at its right edge (both
 * remembered). Narrow screens (phones): it becomes a drawer over the page, opened from the bar.
 */
export function useSidebar() {
  const narrowQuery = window.matchMedia('(max-width: 760px)');
  const narrow = ref(narrowQuery.matches);
  /** The drawer is open (narrow screens only). */
  const sideOpen = ref(false);
  useEventListener(narrowQuery, 'change', (e) => { narrow.value = e.matches; if (!e.matches) sideOpen.value = false; });

  const treeHidden = ref(getPref('state', 'tree.hidden', false));
  const treeWidth = ref(clampTree(getPref('state', 'tree.width', TREE_W.def)));
  /** Hidden on a wide window: its column takes no room. With a single file there is no tree at all (core/single.ts). */
  const treeOff = computed(() => !!single.value || (!narrow.value && treeHidden.value));
  const treeShown = computed(() => !single.value && (narrow.value ? sideOpen.value : !treeHidden.value));

  function setTreeWidth(w: number) {
    treeWidth.value = clampTree(w);
    setPref('state', 'tree.width', treeWidth.value);
  }
  function toggleTree() {
    if (single.value) return;
    if (narrow.value) { sideOpen.value = !sideOpen.value; return; }
    treeHidden.value = !treeHidden.value;
    setPref('state', 'tree.hidden', treeHidden.value);
    if (treeHidden.value && document.activeElement?.closest('#sd-side')) focusRegion('editor');
  }
  /** Commands that lead into the tree show it first. */
  async function showTree() {
    if (!treeOff.value) return;
    toggleTree();
    await nextTick();
  }
  /** Closes the drawer; the focus goes back to the button that opened it. */
  function closeSide() {
    sideOpen.value = false;
    document.querySelector<HTMLElement>('.menu-btn')?.focus();
  }

  // The grip at the right edge: drag, or arrow keys (16 px), Home and End
  const startDrag = usePointerDrag();
  function onGripDown(e: PointerEvent) {
    e.preventDefault();
    const start = e.clientX - treeWidth.value;
    startDrag(e, e.currentTarget as HTMLElement, { move: (m) => setTreeWidth(m.clientX - start) });
  }
  function onGripKey(e: KeyboardEvent) {
    const w = { ArrowLeft: treeWidth.value - 16, ArrowRight: treeWidth.value + 16, Home: TREE_W.min, End: TREE_W.max }[e.key];
    if (w === undefined) return;
    e.preventDefault();
    setTreeWidth(w);
  }

  return { narrow, sideOpen, treeWidth, treeOff, treeShown, toggleTree, showTree, closeSide, onGripDown, onGripKey };
}
