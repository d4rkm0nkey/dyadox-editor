<script setup lang="ts">
// Editor of a ```mermaid block: the drawing above, its text below. Mermaid is a notation for text, so there is nothing
// to drag; while the text has an error, the last good drawing stays and the message names the line.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import Icon from '../ui/Icon.vue';
import SourcePane from './SourcePane.vue';
import JumpHint from './JumpHint.vue';
import { getCached, replaceRange, subscribe, transact } from '../core/store';
import { fenceBody } from '../core/codeInfo';
import { mermaidAt, mermaidType } from '../core/mermaidBlocks';
import { kindOf } from '../core/mermaidKinds';
import { dedentSource } from './sourceIndent';
import type { Converted } from '../core/mermaid';
import { MERMAID_TAG } from '../core/mermaidElement';
import { pluginFor } from '../core/registry';
import { graphPlugins } from '../plugins';
import { replaceTopWithPlugin, type Entry } from '../ui/nav';
import { useCommands } from '../core/commands';
import { t } from '../core/i18n';

const props = defineProps<{ entry: Entry }>();
if (props.entry.kind !== 'mermaid') throw new Error('not a Mermaid entry');
const r = props.entry.ref;
const ORIGIN = Symbol('mermaid');

const version = ref(0);
const unsub = subscribe(r.file, () => version.value++);
onBeforeUnmount(unsub);

const text = () => getCached(r.file) ?? '';
const fence = computed(() => { void version.value; return mermaidAt(text(), r.start); });
const raw = computed(() => (fence.value ? fenceBody(text(), fence.value) : ''));
/** With an empty line before and after, as the content of a tag has them: the source pane hides these two (sourceIndent.ts). */
const framed = computed(() => `\n${raw.value}\n`);
const code = computed(() => dedentSource(framed.value).text);
const kind = computed(() => kindOf(mermaidType(code.value)));

function setFramed(v: string) {
  const f = fence.value, next = v.slice(1, -1);
  // A line of only ``` would end the block in the middle
  if (!f || next === raw.value || /^ {0,3}(?:`{3,}|~{3,})\s*$/m.test(next)) return;
  replaceRange(r.file, f.openEnd + 1, f.closeFrom, next ? `${next}\n` : '', ORIGIN);
}

// ---------------------------------------------------------------------------------------------
// Drawing

const canvas = ref<HTMLElement | null>(null);
const pv = ref<HTMLElement | null>(null);
const source = ref<InstanceType<typeof SourcePane> | null>(null);
const problem = shallowRef<{ line: number; message: string } | null>(null);
/** Counted as in `framed`, where the code starts in line 1. */
const errorLines = computed(() => (problem.value?.line ? [problem.value.line] : []));

function onDrawn(e: Event) {
  problem.value = (e as CustomEvent<{ line: number; message: string } | null>).detail;
  // Keep the last drawing instead of the error box
  if (problem.value) e.preventDefault();
}

onMounted(() => {
  const el = document.createElement(MERMAID_TAG) as HTMLElement & { code: string };
  el.dataset.sdFile = r.file;
  el.dataset.sdOwnEditor = '';
  el.addEventListener('sd-mermaid-drawn', onDrawn);
  el.code = code.value;
  canvas.value!.append(el);
  watch(code, (c) => { el.code = c; });
});

// ---------------------------------------------------------------------------------------------
// As a Dyadox diagram (core/mermaid.ts, loaded here because few need it)

const converted = shallowRef<{ result: Converted; title: string } | null>(null);
watch(code, async (c) => {
  const { convertMermaid, kindForm } = await import('../core/mermaid');
  if (c !== code.value) return;
  const flow = pluginFor('flow');
  const result = convertMermaid(c, flow && graphPlugins.has(flow.name) ? kindForm(graphPlugins.get(flow.name)!.dialect) : undefined);
  const def = result.ok ? pluginFor(result.tag) : undefined;
  converted.value = result.ok && def ? { result, title: def.title } : null;
}, { immediate: true });

async function convert() {
  const f = fence.value, c = converted.value;
  if (!f || !c) return;
  const { componentFor } = await import('../core/mermaid');
  const indent = /^ */.exec(text().slice(f.from))![0];
  await transact(async () => { replaceRange(r.file, f.from, f.to, componentFor(c.result, indent)); });
  await replaceTopWithPlugin(r.file, f.from + indent.length);
}

useCommands({ 'props.toSource': () => source.value?.toggle(errorLines.value[0] ?? 0) });
</script>

<template>
  <div class="me" data-scope="editor.props">
    <div class="body">
      <aside class="panel" data-region="panel" data-scope="panel" :aria-label="t('diagramEditor.panelProperties')">
        <div class="panel-title">Mermaid</div>
        <p class="kind">{{ kind.title }}</p>
        <p class="hint">{{ t('mermaid.editorHint') }}</p>
        <p><a class="docs" :href="kind.docs" target="_blank" rel="noopener">{{ t('mermaid.syntaxLink') }}</a></p>
        <div v-if="converted" class="convert">
          <button class="btn" @click="convert"><Icon name="arrow-left-right" :size="15" />{{ t('mermaid.convert', { title: converted.title }) }}</button>
          <p class="hint">{{ t('mermaid.convertHint') }}{{ converted.result.dropped.length ? ` ${t('mermaid.convertLossy')}` : '' }}</p>
        </div>
      </aside>
      <div ref="pv" class="pv" tabindex="-1" data-focus-default>
        <div ref="canvas" />
      </div>
      <JumpHint :canvas="canvas" selector=":not(*)" cmd="props.toSource" />
    </div>
    <div v-if="problem" class="problem" role="status">
      <Icon name="warn" :size="15" />
      <span>{{ problem.message }}</span>
      <button v-if="problem.line" class="btn small" @click="source?.reveal(problem.line)">{{ t('mermaid.errorJump', { line: problem.line }) }}</button>
    </div>
    <SourcePane ref="source" to-source="props.toSource" :value="framed" lang="text" :highlight="errorLines" @change="setFramed" />
  </div>
</template>

<style scoped>
.me { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.body { flex: 1; display: grid; grid-template-columns: 320px 1fr; min-height: 0; }
.panel { padding: 14px; overflow: auto; background: var(--ui-side); }
.panel p { margin: 0 0 10px; }
.kind { font-weight: 600; }
.docs { color: var(--ui-accent); }
.convert { margin-top: 18px; }
.convert .btn { margin-bottom: 8px; }
.pv { padding: 32px; overflow: auto; background: var(--doc-bg); outline: none; }
.problem { display: flex; align-items: center; gap: 8px; padding: 8px 12px; font-size: 13px; background: var(--doc-warning-bg); color: var(--doc-text); }
.problem span { flex: 1; min-width: 0; }
</style>
