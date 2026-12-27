<script setup lang="ts">
// A side panel of the embedding page (ui/host.ts): the editor's frame around it, the content is the page's element.
import { nextTick, onMounted, ref } from 'vue';
import HostSlot from './HostSlot.vue';
import Icon from './Icon.vue';
import { closeHostPanel, type HostPanel } from './host';
import { focusRegion } from './regions';
import { t } from '../core/i18n';

defineProps<{ panel: HostPanel }>();
const closeButton = ref<HTMLElement>();
onMounted(() => void nextTick(() => closeButton.value?.focus()));
function close() {
  closeHostPanel();
  focusRegion('editor');
}
</script>

<template>
  <aside class="host-panel" data-region="host-panel" :aria-label="panel.title" @keydown.esc.stop.prevent="close">
    <header class="head">
      <b>{{ panel.title }}</b>
      <button ref="closeButton" class="icon-btn" :title="t('ui.closeEsc')" @click="close"><Icon name="x" :size="15" /></button>
    </header>
    <div class="content"><HostSlot :el="panel.el" /></div>
  </aside>
</template>

<style scoped>
/* A side panel lies on the frame beside the sheet, without a line */
.host-panel { display: flex; flex-direction: column; min-height: 0; background: var(--ui-frame); font-size: 14px; }
.head { display: flex; align-items: center; justify-content: space-between; padding: 8px 10px 8px 12px; min-height: 46px; }
.head b { font-weight: 600; }
.content { flex: 1; min-height: 0; overflow: auto; padding: 0 8px 12px; }
</style>
