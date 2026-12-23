<script setup lang="ts">
// The "…" menu with the page's actions for files whose editor has no such menu itself (diagrams, images, attachments);
// the page editor shows the same entries at the top of its own (MarkdownEditor.vue).
import { onBeforeUnmount, ref, watch } from 'vue';
import Icon from './Icon.vue';
import PageActions from './PageActions.vue';
import { pageMenuTitle, pageMenuMarked } from './pageMenu';
import { leaveInert } from './motion';

const open = ref(false);
const wrap = ref<HTMLElement>();
const button = ref<HTMLElement>();
const outside = (e: PointerEvent) => { if (!wrap.value?.contains(e.target as Node)) open.value = false; };
watch(open, (on) => (on ? document.addEventListener('pointerdown', outside, true) : document.removeEventListener('pointerdown', outside, true)));
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside, true));
function onFocusOut(e: FocusEvent) {
  if (e.relatedTarget && !wrap.value?.contains(e.relatedTarget as Node)) open.value = false;
}
function onEsc(e: KeyboardEvent) {
  if (!open.value) return;
  e.stopPropagation();
  e.preventDefault();
  open.value = false;
  button.value?.focus();
}
</script>

<template>
  <div ref="wrap" class="page-menu" @keydown.esc="onEsc" @focusout="onFocusOut">
    <button ref="button" class="icon-btn" :class="{ on: open, 'has-mark': pageMenuMarked }" :title="pageMenuTitle" :aria-label="pageMenuTitle" aria-haspopup="menu" :aria-expanded="open" @click="open = !open"><Icon name="more" /></button>
    <Transition name="sd-out" @before-leave="leaveInert">
      <div v-if="open" class="list" role="menu"><PageActions @ran="open = false" /></div>
    </Transition>
  </div>
</template>

<style scoped>
.page-menu { position: relative; }
.list { position: absolute; right: 0; top: 100%; margin-top: 4px; z-index: 50; min-width: 220px; display: flex; flex-direction: column; background: var(--ui-raised);
  border-radius: var(--ui-r-l); padding: 4px; box-shadow: var(--ui-shadow-2); animation: sd-pop var(--ui-dur-base) var(--ui-ease-snap); transform-origin: top right; }
</style>
