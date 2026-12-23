<script setup lang="ts">
// Entries of the embedding page (ui/host.ts) in the "…" menu of the open file.
import Icon from './Icon.vue';
import { host } from './host';
import { nav, entryFile } from './nav';

const emit = defineEmits<{ ran: [] }>();
function run(id: string) {
  const path = nav.stack[0] ? entryFile(nav.stack[0]) : null;
  emit('ran');
  if (path) host.pageActions.find((a) => a.id === id)?.run(path);
}
</script>

<template>
  <button v-for="a in host.pageActions" :key="a.id" type="button" class="page-action" role="menuitem" :class="{ marked: a.mark }" @click="run(a.id)">
    <Icon :name="a.icon ?? 'arrow-up-right'" /><span>{{ a.title }}</span>
  </button>
</template>

<style scoped>
.page-action { border: 0; background: none; display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: var(--ui-r-m); font-size: 14px; color: var(--ui-text); cursor: pointer; text-align: left; white-space: nowrap; }
.page-action:hover { background: var(--ui-hover); }
.page-action:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: -2px; }
.page-action .sd-icon { color: var(--ui-muted); }
.marked { font-weight: 600; }
.marked .sd-icon { color: var(--ui-accent); }
</style>
