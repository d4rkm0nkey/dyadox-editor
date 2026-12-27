<script setup lang="ts">
// Below the file tree while entries are selected (treeSelection.ts): how many, and what to do with them.
import Icon from './Icon.vue';
import { host } from './host';
import { t } from '../core/i18n';

defineProps<{ count: number }>();
const emit = defineEmits<{ move: []; delete: []; host: [id: string]; end: [] }>();
</script>

<template>
  <div class="selbar" role="group" :aria-label="t('ui.treeSelectionLabel')" @keydown.esc.stop.prevent="emit('end')">
    <div class="line">
      <b role="status">{{ t('ui.treeSelected', { n: count }) }}</b>
      <button type="button" class="icon-btn" :title="t('ui.treeSelectionEnd')" @click="emit('end')"><Icon name="x" :size="15" /></button>
    </div>
    <button type="button" class="do" @click="emit('move')"><Icon name="folder" />{{ t('ui.treeMove') }}</button>
    <button v-for="a in host.treeActions" :key="a.id" type="button" class="do" @click="emit('host', a.id)"><Icon :name="a.icon ?? 'arrow-up-right'" />{{ a.title }}</button>
    <button type="button" class="do danger" @click="emit('delete')"><Icon name="trash" />{{ t('ui.treeDelete') }}</button>
  </div>
</template>

<style scoped>
.selbar { flex: none; display: flex; flex-direction: column; margin-top: 6px; padding: 4px; border-radius: var(--ui-r-l); background: var(--ui-raised); box-shadow: var(--ui-shadow-2);
  font-size: 14px; animation: sd-pop-up var(--ui-dur-base) var(--ui-ease-snap); transform-origin: bottom; }
.line { display: flex; align-items: center; justify-content: space-between; padding-left: 8px; }
.line b { font-weight: 600; }
.do { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 8px; border: 0; border-radius: var(--ui-r-m); background: none; color: var(--ui-text); text-align: left; cursor: pointer;
  transition: background var(--ui-fast); }
.do:hover { background: var(--ui-hover); }
.do:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: -2px; }
.do .sd-icon { color: var(--ui-muted); }
.danger, .danger .sd-icon { color: var(--ui-danger); }
</style>
