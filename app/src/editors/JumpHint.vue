<script setup lang="ts">
// While the focus is in the source below, a small badge on the canvas shows where `cmd` (Mod+J) jumps to:
// at the selected element ("jumps here"), or at the top left of the canvas when nothing is selected.
// Counterpart of the hint above the source (SourcePane.vue) while the focus is on the canvas.
import { onMounted, onBeforeUnmount, ref } from 'vue';
import Kbd from '../ui/Kbd.vue';
import { t } from '../core/i18n';

const props = defineProps<{
  /** The editor's canvas; the drawing sits in the shadow root of its first child. */
  canvas: HTMLElement | null;
  /** Selected element(s) inside that shadow root; the badge sits at the first one. */
  selector: string;
  cmd: string;
}>();

const pos = ref<{ left: number; top: number; here: boolean } | null>(null);
let frame = 0;
let observer: MutationObserver | null = null;
let observedRoot: ShadowRoot | null = null;

/** Focus in the source pane of the same editor? */
function sourceFocused(c: HTMLElement): boolean {
  const a = document.activeElement;
  const editor = c.closest('[data-scope^="editor."]');
  return !!a && !!editor && editor.contains(a) && !!a.closest('[data-region="source"]');
}

function update() {
  frame = 0;
  const c = props.canvas;
  if (!c || !sourceFocused(c)) { pos.value = null; return; }
  const root = c.firstElementChild?.shadowRoot ?? null;
  observe(root);
  const box = c.getBoundingClientRect();
  const el = root?.querySelector(props.selector);
  if (!el) { pos.value = { left: box.left + 8, top: box.top + 8, here: false }; return; }
  const r = el.getBoundingClientRect();
  // Scrolled out of view: no badge rather than one floating over the toolbar or the source
  if (r.bottom < box.top || r.top > box.bottom || r.right < box.left || r.left > box.right) { pos.value = null; return; }
  const above = r.top - 26;
  pos.value = { left: Math.max(box.left + 4, r.left), top: above >= box.top ? above : r.bottom + 6, here: true };
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(update);
}

/** Redrawing and selecting change the shadow root: follow it. */
function observe(root: ShadowRoot | null) {
  if (root === observedRoot) return;
  observer?.disconnect();
  observedRoot = root;
  if (!root) return;
  observer = new MutationObserver(schedule);
  observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'transform'] });
}

onMounted(() => {
  document.addEventListener('focusin', schedule);
  document.addEventListener('focusout', schedule);
  document.addEventListener('scroll', schedule, true);
  window.addEventListener('resize', schedule);
  schedule();
});
onBeforeUnmount(() => {
  document.removeEventListener('focusin', schedule);
  document.removeEventListener('focusout', schedule);
  document.removeEventListener('scroll', schedule, true);
  window.removeEventListener('resize', schedule);
  observer?.disconnect();
  cancelAnimationFrame(frame);
});
</script>

<template>
  <div v-if="pos" class="jump-hint" :style="{ left: `${pos.left}px`, top: `${pos.top}px` }" aria-hidden="true">
    <template v-for="(s, i) in t(pos.here ? 'diagramEditor.jumpHere' : 'diagramEditor.jumpToCanvas').split(/(\{keys\})/)" :key="i">
      <Kbd v-if="s === '{keys}'" :cmd="cmd" /><template v-else>{{ s }}</template>
    </template>
  </div>
</template>

<style scoped>
.jump-hint {
  position: fixed; z-index: 20; pointer-events: none; display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 7px; border-radius: 6px; font-size: 11.5px; white-space: nowrap;
  background: var(--ui-raised); color: var(--ui-text); border: 1px solid var(--ui-accent); box-shadow: 0 2px 6px rgb(0 0 0 / 0.15);
}
</style>
