<script setup lang="ts">
// Shows a shortcut as keys: either the first shortcut of a command (`cmd`) or a specific one (`binding`).
// Key sequences (G H) appear as "G then H".
import { computed } from 'vue';
import { bindingsOf, shortcutParts } from '../core/commands';
import { SEQ_SEP } from '../core/keys';

const props = defineProps<{ cmd?: string; binding?: string }>();
const parts = computed(() => {
  const b = props.binding ?? (props.cmd ? bindingsOf(props.cmd)[0] : undefined);
  return b ? shortcutParts(b) : [];
});
</script>

<template>
  <span v-if="parts.length" class="keys">
    <template v-for="(p, i) in parts" :key="i">
      <span v-if="p === SEQ_SEP" class="then">{{ t('ui.kbdThen') }}</span>
      <kbd v-else>{{ p }}</kbd>
    </template>
  </span>
</template>

<style scoped>
.keys { display: inline-flex; gap: 2px; white-space: nowrap; align-items: center; }
.then { font-size: 10.5px; color: var(--ui-muted); margin: 0 2px; }
</style>
