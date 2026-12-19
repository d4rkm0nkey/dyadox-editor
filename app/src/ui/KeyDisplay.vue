<script setup lang="ts">
// Shows every key press in large type at the bottom, with the command it ran: for screen recordings and
// presentations. Off by default (setting keyboard.showKeys); the palette switches it too. Only listens, never
// changes what a key does. Nothing typed into a password field is shown.
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useEventListener } from '../composables/useEventListener';
import { mac, kb, ranByKey, useCommands } from '../core/commands';
import { localKey } from '../core/keys';
import { addKey, type KeyEntry } from '../core/keyDisplay';
import { getSetting, setSetting } from '../core/settings';
import Kbd from './Kbd.vue';

const STAY_MS = 2000;

const on = computed(() => getSetting('keyboard.showKeys'));
useCommands({ 'app.toggleKeyDisplay': () => setSetting('keyboard.showKeys', !on.value) });

const entries = ref<KeyEntry[]>([]);
let timer = 0;
let lastEvent: KeyboardEvent | null = null;
const clear = () => { clearTimeout(timer); entries.value = []; };
onBeforeUnmount(clear);
watch(on, clear);

// Capture phase on window: sees the key before anything can stop it
useEventListener(window, 'keydown', (e) => {
  if (!on.value || e.isComposing) return;
  const target = e.composedPath()[0];
  const el = target instanceof Element ? target : null;
  if (el?.matches('input[type="password"]')) return;
  const typing = !!el?.closest('input, textarea, [contenteditable=""], [contenteditable="true"]');
  entries.value = addKey(entries.value, localKey(e, kb.layout), mac, typing, e.getModifierState('AltGraph'));
  lastEvent = e;
  addTitle();
  clearTimeout(timer);
  timer = window.setTimeout(clear, STAY_MS);
}, true);

// The dispatcher may see the key before or after this component: the title belongs to the entry of the same event
function addTitle() {
  const last = entries.value.at(-1);
  if (last?.binding && ranByKey.value && ranByKey.value.event === lastEvent) last.title = ranByKey.value.title;
}
watch(ranByKey, addTitle, { flush: 'sync' });

// In the browser's full screen only the content of that element is visible
const host = ref<Element | null>(document.fullscreenElement);
useEventListener(document, 'fullscreenchange', () => { host.value = document.fullscreenElement; });
</script>

<template>
  <Teleport :to="host ?? 'body'">
    <!-- Screen readers announce keys themselves -->
    <div v-if="on && entries.length" class="key-display" aria-hidden="true">
      <span v-for="k in entries" :key="k.id" class="entry">
        <span v-if="k.text !== undefined" class="typed">{{ k.text }}</span>
        <Kbd v-else :binding="k.binding" />
        <span v-if="k.count > 1" class="count">×{{ k.count }}</span>
        <span v-if="k.title" class="title">{{ k.title }}</span>
      </span>
    </div>
  </Teleport>
</template>

<style scoped>
/* Above everything, also above palette, dialogs and jump mode */
.key-display { position: fixed; left: 50%; bottom: 56px; transform: translateX(-50%); z-index: 2200; pointer-events: none;
  display: flex; align-items: center; gap: 20px; max-width: 92vw; padding: 12px 20px; overflow: hidden; white-space: nowrap;
  border-radius: var(--ui-r-l); background: var(--ui-text); color: var(--ui-bg); box-shadow: var(--ui-shadow-3); font-size: 18px;
  animation: sd-fade var(--ui-dur-base) var(--ui-ease-snap); }
.entry { display: inline-flex; align-items: center; gap: 10px; }
.entry :deep(kbd) { font-size: 20px; line-height: 1.5; padding: 2px 10px; color: var(--ui-text); background: var(--ui-bg); }
.typed { font: 400 20px/1.5 var(--ui-font-mono); white-space: pre; }
.count { font-variant-numeric: tabular-nums; }
</style>
<style>
/* Toasts move above the key display */
body:has(> .key-display) .toasts { bottom: 132px; }
</style>
