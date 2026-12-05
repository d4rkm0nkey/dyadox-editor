<script setup lang="ts">
// Narrow line at the bottom with the shortcuts that fit right now (as in nano or Helix).
// Appears only in keyboard mode: after Tab or an F key; a mouse click hides it again.
// Which ones these are is listed per scope in HINTS (core/commandDefs.ts). Can be turned off via the palette.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { HINTS } from '../core/commandDefs';
import { activeScopes, bindingsOf, canRun, commandDef, hasHandler, modalOpen, ui, useCommands } from '../core/commands';
import { nav } from './nav';
import { getSetting, setSetting } from '../core/settings';
import Kbd from './Kbd.vue';
import { t } from '../core/i18n';

const on = computed(() => getSetting('hints.enabled'));
useCommands({
  'app.toggleHints': () => setSetting('hints.enabled', !on.value),
});

// Scopes change with the focus; it is not reactive, so re-read on focus changes
const scopes = ref<string[]>(['global']);
const refresh = () => { if (!modalOpen.value) scopes.value = activeScopes(); };
const later = () => setTimeout(refresh, 0);
onMounted(() => {
  document.addEventListener('focusin', refresh);
  document.addEventListener('focusout', later);
  refresh();
});
onBeforeUnmount(() => {
  document.removeEventListener('focusin', refresh);
  document.removeEventListener('focusout', later);
});

const hints = computed(() => {
  void nav.stack.length; // "Back one level" depends on the stack
  const scope = scopes.value.find((s) => HINTS[s]) ?? 'global';
  return HINTS[scope]
    .filter((id) => hasHandler(id) && canRun(id) && bindingsOf(id).length)
    .slice(0, 5)
    // On the page itself "back" leads to the navigation
    .map((id) => ({ id, title: id === 'nav.back' && nav.stack.length <= 1 ? t('ui.hintToNavigation') : commandDef(id)?.title ?? id }));
});
</script>

<template>
  <footer v-if="on && ui.keyboardMode && hints.length" class="hints" :aria-label="t('ui.hintBarLabel')">
    <span v-for="h in hints" :key="h.id" class="h"><Kbd :cmd="h.id" /> {{ h.title }}</span>
  </footer>
</template>

<style scoped>
.hints { display: flex; gap: 18px; padding: 5px 14px; border-top: 1px solid var(--ui-border); background: var(--ui-side); font-size: 11.5px; color: var(--ui-muted);
  overflow: hidden; white-space: nowrap; flex: none; animation: sd-fade var(--ui-med); }
.h { display: inline-flex; gap: 5px; align-items: center; }
</style>
