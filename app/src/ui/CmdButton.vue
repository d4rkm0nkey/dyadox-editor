<script lang="ts">
import { nextTick, ref, watch } from 'vue';
import { ui } from '../core/commands';

/** Shift that keeps box `r` of `el` inside its visible area: the nearest ancestor that clips (e.g. the header bar), otherwise the window. */
function fitX(el: HTMLElement, r: DOMRect): number {
  let box = { left: 0, right: innerWidth };
  for (let e = el.parentElement; e; e = e.parentElement) if (getComputedStyle(e).overflowX !== 'visible') { box = e.getBoundingClientRect(); break; }
  return Math.max(box.left + 2 - r.left, Math.min(0, box.right - 2 - r.right));
}

// Badges are wider than their buttons: keep each inside its visible box and move it off a neighbour it would cover
watch(() => ui.keyHints, async (on) => {
  if (!on) return;
  await nextTick();
  const placed: DOMRect[] = [];
  for (const b of document.querySelectorAll<HTMLElement>('.cmd-badge')) {
    const r = b.getBoundingClientRect();
    const dx = fitX(b, r);
    const hits = (y: number) => placed.some((p) => r.left + dx < p.right + 2 && r.right + dx > p.left - 2 && r.top + y < p.bottom && r.bottom + y > p.top);
    // first on its own row, then up onto the button, only then further down (below the bar it may be covered)
    let dy = 0;
    for (const level of [0, -1, 1, 2, 3]) if (r.top + (dy = level * (r.height + 2)) >= 0 && !hits(dy)) break;
    b.style.translate = `${dx}px ${dy}px`;
    placed.push(new DOMRect(r.left + dx, r.top + dy, r.width, r.height));
  }
});

// One tooltip at a time: the button it belongs to
const tipOwner = ref(0);
let tipTimer = 0;
let lastId = 0;
</script>

<script setup lang="ts">
// Button for a command: title, tooltip with shortcut and enabled state come from the command registry.
//   <CmdButton cmd="md.bold"><b>F</b></CmdButton>
//   keep-focus: focus stays in the editor (for toolbars above text)
//   kbd: show the shortcut visibly in the button (for menus)
// Whoever holds Ctrl sees each button's shortcut. Whoever triggers a command several times by mouse
// gets a hint about the shortcut once (can be turned off).
import { computed } from 'vue';
import { commandDef, canRun, runCommand, tip, shortcut, noteMouseUse } from '../core/commands';
import Kbd from './Kbd.vue';

const props = defineProps<{ cmd: string; label?: string; keepFocus?: boolean; kbd?: boolean; arg?: unknown }>();
const emit = defineEmits<{ ran: [] }>();
const def = computed(() => commandDef(props.cmd));
const title = computed(() => tip(props.cmd, props.label ?? def.value?.title));

// Own tooltip instead of the browser's: appears sooner, shows the keys, on hover and on keyboard focus.
// It lives in <body>, so the header bar (overflow-x: clip) does not cut it off; a key on the button or a click hides it.
// eslint-disable-next-line no-useless-assignment -- lastId lives in the module script and counts across all buttons
const id = ++lastId;
const btn = ref<HTMLElement>();
const tipEl = ref<HTMLElement>();
function showTip(e: Event) {
  if (props.kbd || (e instanceof PointerEvent ? e.pointerType !== 'mouse' : !btn.value?.matches(':focus-visible'))) return;
  clearTimeout(tipTimer);
  tipTimer = window.setTimeout(async () => {
    tipOwner.value = id;
    await nextTick();
    const t = tipEl.value, b = btn.value?.getBoundingClientRect();
    if (!t || !b) return;
    const r = new DOMRect(b.left + (b.width - t.offsetWidth) / 2, b.bottom + 6, t.offsetWidth, t.offsetHeight);
    if (r.bottom > innerHeight) r.y = b.top - 6 - r.height;
    t.style.left = `${r.left + fitX(t, r)}px`;
    t.style.top = `${r.top}px`;
  }, 400);
}
function hideTip() {
  clearTimeout(tipTimer);
  if (tipOwner.value === id) tipOwner.value = 0;
}

function onClick(e: MouseEvent) {
  if (!runCommand(props.cmd, props.arg)) return;
  // detail > 0: real mouse click (not Enter/Space)
  if (e.detail > 0) noteMouseUse(props.cmd);
  emit('ran');
}
</script>

<template>
  <button ref="btn" type="button" class="cmd-btn" :aria-label="title" :disabled="!canRun(cmd)"
    @mousedown="keepFocus && $event.preventDefault()" @click="onClick"
    @pointerenter="showTip" @focus="showTip" @pointerleave="hideTip" @blur="hideTip" @pointerdown="hideTip" @keydown="hideTip">
    <slot>{{ label ?? def?.title ?? cmd }}</slot>
    <Kbd v-if="kbd" :cmd="cmd" class="cmd-kbd" />
    <kbd v-if="ui.keyHints && !kbd && shortcut(cmd)" class="cmd-badge" aria-hidden="true">{{ shortcut(cmd) }}</kbd>
    <Teleport v-if="tipOwner === id && !ui.keyHints" to="body">
      <span ref="tipEl" class="cmd-tip" aria-hidden="true">{{ label ?? def?.title }}<Kbd :cmd="cmd" /></span>
    </Teleport>
  </button>
</template>
