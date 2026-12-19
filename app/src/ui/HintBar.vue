<script setup lang="ts">
// Narrow line at the bottom with the shortcuts that fit right now (as in nano or Helix).
// Appears only in keyboard mode: after Tab or an F key; a mouse click hides it again.
// Which ones these are is listed per scope in HINTS (core/commandDefs.ts). Can be turned off via the palette.
import { computed, onMounted, ref } from 'vue';
import { useEventListener } from '../composables/useEventListener';
import { HINTS } from '../core/commandDefs';
import { activeScopes, canRun, commandDef, hasHandler, modalOpen, ui, usableBindings, useCommands } from '../core/commands';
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
// The focused element decides which shortcut works: in the text editor Ctrl+# instead of "?"
const focused = ref<Element | null>(null);
const refresh = () => { if (!modalOpen.value) { scopes.value = activeScopes(); focused.value = document.activeElement; } };
const later = () => setTimeout(refresh, 0);
onMounted(refresh);
useEventListener(document, 'focusin', refresh);
useEventListener(document, 'focusout', later);

const hints = computed(() => {
  void nav.stack.length; // "Back one level" depends on the stack
  const scope = scopes.value.find((s) => HINTS[s]) ?? 'global';
  return HINTS[scope]
    .map((id) => ({ id, keys: usableBindings(id, focused.value)[0] }))
    .filter(({ id, keys }) => hasHandler(id) && canRun(id) && keys)
    .slice(0, 5)
    // On the page itself "back" leads to the navigation
    .map(({ id, keys }) => ({ id, keys, title: id === 'nav.back' && nav.stack.length <= 1 ? t('ui.hintToNavigation') : commandDef(id)?.title ?? id }));
});
</script>

<template>
  <footer v-if="on && ui.keyboardMode && hints.length" class="hints" :aria-label="t('ui.hintBarLabel')">
    <span v-for="h in hints" :key="h.id" class="h"><Kbd :binding="h.keys" /> {{ h.title }}</span>
  </footer>
</template>

<style scoped>
/* On the frame below the sheet */
.hints { display: flex; gap: 18px; padding: 0 14px 6px; margin-top: -4px; background: var(--ui-frame); font-size: 13px; color: var(--ui-muted);
  overflow: hidden; white-space: nowrap; flex: none; animation: sd-fade var(--ui-dur-base) var(--ui-ease-snap); }
.h { display: inline-flex; gap: 5px; align-items: center; }
</style>
