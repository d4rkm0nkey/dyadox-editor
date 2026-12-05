<script setup lang="ts">
// Button for a command: title, tooltip with shortcut and enabled state come from the command registry.
//   <CmdButton cmd="md.bold"><b>F</b></CmdButton>
//   keep-focus: focus stays in the editor (for toolbars above text)
//   kbd: show the shortcut visibly in the button (for menus)
// Whoever holds Ctrl sees each button's shortcut. Whoever triggers a command several times by mouse
// gets a hint about the shortcut once (can be turned off).
import { computed } from 'vue';
import { commandDef, canRun, runCommand, tip, shortcut, shortcutCompact, ui, noteMouseUse } from '../core/commands';
import Kbd from './Kbd.vue';

const props = defineProps<{ cmd: string; label?: string; keepFocus?: boolean; kbd?: boolean; arg?: unknown }>();
const emit = defineEmits<{ ran: [] }>();
const def = computed(() => commandDef(props.cmd));
const title = computed(() => tip(props.cmd, props.label ?? def.value?.title));

function onClick(e: MouseEvent) {
  if (!runCommand(props.cmd, props.arg)) return;
  // detail > 0: real mouse click (not Enter/Space)
  if (e.detail > 0) noteMouseUse(props.cmd);
  emit('ran');
}
</script>

<template>
  <button type="button" class="cmd-btn" :title="title" :aria-label="title" :disabled="!canRun(cmd)"
    @mousedown="keepFocus && $event.preventDefault()" @click="onClick">
    <slot>{{ label ?? def?.title ?? cmd }}</slot>
    <Kbd v-if="kbd" :cmd="cmd" class="cmd-kbd" />
    <kbd v-if="ui.keyHints && !kbd && shortcut(cmd)" class="cmd-badge" aria-hidden="true">{{ shortcutCompact(cmd) }}</kbd>
  </button>
</template>
