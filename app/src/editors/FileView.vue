<script setup lang="ts">
// Other files: show images, edit text files (CSS, JSON, YAML …).
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { codeEditor, type Lang } from './cm';
import { getText, setText, subscribe } from '../core/store';
import { ext } from '../core/paths';
import { fileUrl } from '../core/mediaRender';
import type { Entry } from '../ui/nav';

const props = defineProps<{ entry: Entry }>();
const file = (props.entry as { file: string }).file;
const e = ext(file);
const isImage = /\.(svg|png|jpe?g|gif|webp)$/i.test(file);
const isText = ['.css', '.json', '.txt', '.js', '.html', '.yaml', '.yml'].includes(e);
const host = ref<HTMLElement | null>(null);
let ed: ReturnType<typeof codeEditor> | null = null;
let unsub: (() => void) | null = null;
const ORIGIN = Symbol('file');

onMounted(async () => {
  if (!isText) return;
  const lang: Lang = e === '.css' ? 'css' : e === '.json' || e === '.js' ? 'js' : e === '.html' ? 'html' : 'text';
  ed = codeEditor({ parent: host.value!, doc: await getText(file), lang, onChange: (d, c) => setText(file, d, ORIGIN, c) });
  unsub = subscribe(file, (t, o, c) => { if (o !== ORIGIN) ed?.set(t, c); });
});
onBeforeUnmount(() => { ed?.destroy(); unsub?.(); });
</script>

<template>
  <div class="fv">
    <div v-if="isImage" class="img"><img :src="fileUrl(file) + `?v=${Date.now()}`" :alt="file" /></div>
    <div v-else-if="isText" ref="host" class="host" />
    <div v-else class="hint pad">{{ t('diagramEditor.fileNoPreview') }}</div>
  </div>
</template>

<style scoped>
.fv { height: 100%; display: flex; flex-direction: column; min-height: 0; }
.img { padding: 24px; overflow: auto; }
.img img { max-width: 100%; background: repeating-conic-gradient(var(--ui-hover) 0% 25%, transparent 0% 50%) 50% / 16px 16px; }
.host { flex: 1; min-height: 0; }
.host :deep(.cm-editor) { height: 100%; }
.pad { padding: 24px; }
</style>
