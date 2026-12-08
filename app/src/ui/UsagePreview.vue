<script setup lang="ts">
// Shows a piece of documentation (template or a usage from a file) rendered in a shadow root.
// Redraws when diagram types change (workshop) or the text itself.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { mount, docSheet } from '../core/render';

const props = defineProps<{ source: string; file?: string; start?: number }>();
const host = ref<HTMLElement | null>(null);
let sr: ShadowRoot | null = null;

function render() {
  if (!sr) return;
  const box = document.createElement('div');
  sr.replaceChildren(box);
  // With file and position: layout (layout.json) and relative images/links fit as in the page
  mount(box, props.source, { file: props.file ?? '', base: props.file ? props.start ?? -1 : -1, depth: 1, editable: false });
}

onMounted(() => {
  const h = document.createElement('div');
  host.value!.appendChild(h);
  sr = h.attachShadow({ mode: 'open' });
  sr.adoptedStyleSheets = [docSheet];
  render();
  window.addEventListener('sd-plugins-changed', render);
});
onBeforeUnmount(() => window.removeEventListener('sd-plugins-changed', render));
watch(() => [props.source, props.file, props.start], render);
</script>

<template>
  <div ref="host" class="pv" />
</template>

<style scoped>
.pv { border: 1px dashed var(--ui-border); border-radius: var(--ui-r-l); padding: 12px; background: var(--doc-bg); overflow: auto; }
</style>
