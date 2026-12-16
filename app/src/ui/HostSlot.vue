<script setup lang="ts">
// Places an element of the embedding page (ui/host.ts) into the editor's frame. The page renders into the element
// itself; the editor only moves it here, also from the placeholder while loading to the finished frame.
import { ref, watchEffect } from 'vue';

const props = defineProps<{ el: HTMLElement }>();
const box = ref<HTMLElement>();
watchEffect(() => {
  if (box.value && props.el.parentNode !== box.value) box.value.appendChild(props.el);
});
</script>

<template>
  <div ref="box" class="host-slot" />
</template>

<style scoped>
.host-slot { display: contents; }
</style>
