<script setup lang="ts">
// Shows a shortcut as keys: either the first shortcut of a command (`cmd`) or a specific one (`binding`).
// Same notation as the tooltips (formatBinding); key sequences (G H) appear as "G then H".
import { computed } from 'vue';
import { bindingsOf, formatBinding } from '../core/commands';

const props = defineProps<{ cmd?: string; binding?: string }>();
const steps = computed(() => {
  const b = props.binding ?? (props.cmd ? bindingsOf(props.cmd)[0] : undefined);
  return b ? b.trim().split(/\s+/).map(formatBinding) : [];
});
</script>

<template>
  <span v-if="steps.length" class="keys">
    <template v-for="(s, i) in steps" :key="i">
      <span v-if="i" class="then">{{ t('ui.kbdThen') }}</span>
      <kbd>{{ s }}</kbd>
    </template>
  </span>
</template>

<style scoped>
.keys { display: inline-flex; gap: 2px; white-space: nowrap; align-items: center; }
.then { font-size: 10.5px; color: var(--ui-muted); margin: 0 2px; }
</style>
