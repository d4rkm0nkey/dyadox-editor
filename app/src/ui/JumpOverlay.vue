<script setup lang="ts">
// Jump mode (like Vimium): letters appear on every visible, clickable element.
// Typing selects: input fields get the focus, everything else is clicked.
// This makes everything reachable without a mouse, including interface that has no shortcut of its own (yet).
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { ui, pushModal } from '../core/commands';

interface Target { el: HTMLElement; x: number; y: number; label: string }

// Easily reachable letters first; without y/z (swapped on QWERTZ and QWERTY)
const ALPHABET = 'asdfjklghqweruiopcvbnmtx';

const CLICKABLE = [
  'button:not([disabled])', 'a[href]', 'input:not([type="hidden"]):not([disabled])', 'select:not([disabled])', 'textarea:not([disabled])',
  '[role="treeitem"]', '[role="option"]', '[role="menuitem"]', '[role="tab"]', 'summary', '[tabindex]:not([tabindex="-1"])',
  '.cm-content', '.cm-lp-block', '.sd-node[data-id]', '.sd-edge[data-line]', '.sd-group-label', '.bar[data-i]', '.ms[data-i]', '.board-item', '.lane .ln',
].join(',');

const targets = ref<Target[]>([]);
const typed = ref('');
const input = ref<HTMLInputElement | null>(null);
const popModal = pushModal('jump');
onBeforeUnmount(popModal);

function visible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false;
  const c = (el as HTMLElement & { checkVisibility?: (o: object) => boolean }).checkVisibility;
  if (c && !c.call(el, { opacityProperty: true, visibilityProperty: true })) return false;
  return true;
}

/** All candidates, also in open shadow roots (diagrams, previews). */
function collect(root: ParentNode, out: HTMLElement[]) {
  root.querySelectorAll<HTMLElement>(CLICKABLE).forEach((el) => out.push(el));
  root.querySelectorAll<HTMLElement>('*').forEach((el) => { if (el.shadowRoot) collect(el.shadowRoot, out); });
}

function labels(n: number): string[] {
  const A = ALPHABET;
  if (n <= A.length) return A.slice(0, n).split('');
  const out: string[] = [];
  for (const a of A) for (const b of A) { out.push(a + b); if (out.length === n) return out; }
  return out;
}

onMounted(() => {
  // If a dialog is open, jump only inside it
  const scope = document.querySelector<HTMLElement>('.backdrop, .sd-fs') ?? document.body;
  const els: HTMLElement[] = [];
  collect(scope, els);
  const seen = new Set<string>();
  const list = els.filter((el) => !el.closest('.sd-jump') && visible(el)).filter((el) => {
    // Nested hits at almost the same place only once
    const r = el.getBoundingClientRect();
    const k = `${Math.round(r.left / 6)}:${Math.round(r.top / 6)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const ls = labels(list.length);
  targets.value = list.map((el, i) => {
    const r = el.getBoundingClientRect();
    return { el, x: Math.max(0, r.left), y: Math.max(0, r.top), label: ls[i] };
  });
  input.value?.focus();
});

const shown = computed(() => targets.value.filter((t) => t.label.startsWith(typed.value)));

function close() {
  ui.jump = false;
}

function activate(el: HTMLElement) {
  close();
  const r = el.getBoundingClientRect();
  const at = { bubbles: true, composed: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + Math.min(r.height / 2, 20), button: 0 };
  const isInput = el.matches('input, textarea, select, .cm-content, [contenteditable="true"]')
    && !el.matches('input[type="checkbox"], input[type="radio"], input[type="button"], input[type="submit"]');
  requestAnimationFrame(() => {
    if (isInput) { el.focus(); return; }
    if (el.matches('.cm-lp-block')) { el.querySelector<HTMLElement>('.cm-lp-bar button')?.click(); return; }
    if (el.matches('[role="treeitem"]')) el.focus();
    // Like a real click: elements in diagrams react to pointerdown/pointerup
    el.dispatchEvent(new PointerEvent('pointerdown', { ...at, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mousedown', at));
    el.dispatchEvent(new PointerEvent('pointerup', { ...at, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mouseup', at));
    el.dispatchEvent(new MouseEvent('click', at));
  });
}

function onKey(e: KeyboardEvent) {
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'Escape') return close();
  if (e.key === 'Backspace') { typed.value = typed.value.slice(0, -1); return; }
  if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
  const next = typed.value + e.key.toLowerCase();
  const hits = targets.value.filter((t) => t.label.startsWith(next));
  if (!hits.length) return;
  typed.value = next;
  const exact = hits.find((t) => t.label === next);
  if (exact && hits.length === 1) activate(exact.el);
}
</script>

<template>
  <div class="sd-jump" @mousedown="close">
    <input ref="input" class="sink" :aria-label="t('ui.jumpLabel')" @keydown="onKey" @blur="close" />
    <span v-for="tg in shown" :key="tg.label" class="lbl" :style="{ left: `${tg.x}px`, top: `${tg.y}px` }">
      <b>{{ tg.label.slice(0, typed.length) }}</b>{{ tg.label.slice(typed.length) }}
    </span>
    <div class="info">{{ t('ui.jumpInfo') }} · <kbd>⌫</kbd> {{ t('ui.jumpBack') }} · <kbd>Esc</kbd> {{ t('ui.jumpCancel') }}</div>
  </div>
</template>

<style scoped>
.sd-jump { position: fixed; inset: 0; z-index: 2000; }
.sink { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
.lbl { position: fixed; transform: translate(-4px, -6px); background: #ffd84d; color: #1d2330; border: 1px solid #b8960b; border-radius: var(--ui-r-s);
  font: 700 11px/1.2 var(--doc-font-mono); padding: 1px 4px; text-transform: uppercase; box-shadow: 0 1px 3px rgba(0,0,0,.3); pointer-events: none; }
.lbl b { color: #b45309; }
.info { position: fixed; bottom: 12px; left: 50%; transform: translateX(-50%); background: var(--ui-text); color: var(--ui-bg); padding: 4px 12px;
  border-radius: var(--ui-r-m); font-size: 12px; }
.info kbd { color: var(--ui-text); background: var(--ui-bg); }
</style>
