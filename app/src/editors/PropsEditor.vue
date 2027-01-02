<script setup lang="ts">
import Icon from '../ui/Icon.vue';
// Properties editor for simple plugins (metric, card, columns).
import { onMounted, ref, watch } from 'vue';
import { usePluginEntry } from './usePluginEntry';
import { mount, docSheet, applyFileCss } from '../core/render';
import { getCached } from '../core/store';
import { pushFragment, type Entry } from '../ui/nav';
import SourcePane from './SourcePane.vue';
import JumpHint from './JumpHint.vue';
import { useCommands } from '../core/commands';
import { t } from '../core/i18n';

const props = defineProps<{ entry: Entry }>();
const p = usePluginEntry(props.entry);
const preview = ref<HTMLElement | null>(null);
const pv = ref<HTMLElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const source = ref<InstanceType<typeof SourcePane> | null>(null);
const hasSource = () => !!(p.def.value.htmlContent || p.def.value.textContent);
let sr: ShadowRoot | null = null;

function render() {
  const e = p.el.value;
  if (!sr || !e) return;
  const text = (getCached(p.ref.file) ?? '').slice(e.outerStart, e.outerEnd);
  const box = document.createElement('div');
  // editable: the plugin may change its text (dragging cards and points of the grid views), without a button leading back here
  box.dataset.sdOwnEditor = '';
  sr.replaceChildren(box);
  applyFileCss(sr, getCached(p.ref.file) ?? '');
  mount(box, text, { file: p.ref.file, base: e.outerStart, depth: 1, editable: true });
}

function editContent() {
  const e = p.el.value;
  if (!e) return;
  pushFragment(p.ref.file, e.innerStart, e.innerEnd, t('diagramEditor.propsContentTitle', { title: p.def.value.title }));
}

/**
 * Mod+J, as on the canvases of the other editors: between the preview and the source. Types without a text inside
 * the tag (a metric, a code file …) have no source here; their text is the fields in the panel.
 */
function toSource() {
  if (hasSource()) { source.value?.toggle(0); return; }
  if (pv.value?.contains(document.activeElement)) panel.value?.querySelector<HTMLElement>('input, select')?.focus();
  else pv.value?.focus();
}
useCommands({ 'props.toSource': toSource });

watch(() => p.version.value, render);
onMounted(() => {
  const host = document.createElement('div');
  preview.value!.appendChild(host);
  sr = host.attachShadow({ mode: 'open' });
  sr.adoptedStyleSheets = [docSheet];
  render();
});
</script>

<template>
  <div class="pe" data-scope="editor.props">
    <div class="body">
      <aside ref="panel" class="panel" data-region="panel" data-scope="panel" :aria-label="t('diagramEditor.panelProperties')">
        <div class="panel-title">{{ p.def.value.title }}</div>
        <template v-for="(spec, name) in p.def.value.attributes" :key="name">
          <label class="field">
            <span>{{ spec.label }}</span>
            <select v-if="spec.type === 'enum'" :value="p.attrMap.value[name] ?? spec.default ?? ''" @change="p.setAttr(name as string, ($event.target as HTMLSelectElement).value)">
              <option v-for="v in spec.values" :key="v" :value="v">{{ v }}</option>
            </select>
            <input v-else :type="spec.type === 'number' ? 'number' : 'text'" :value="p.attrMap.value[name] ?? ''" :placeholder="spec.default"
              @change="p.setAttr(name as string, ($event.target as HTMLInputElement).value)" />
            <span v-if="spec.help" class="hint">{{ spec.help }}</span>
          </label>
        </template>
        <label class="field"><span>{{ t('diagramEditor.propsId') }}</span>
          <input :value="p.attrMap.value.id ?? ''" @change="p.setAttr('id', ($event.target as HTMLInputElement).value)" />
        </label>
        <div v-if="p.def.value.htmlContent" class="field">
          <button class="btn primary" @click="editContent"><Icon name="pencil" :size="15" />{{ t('diagramEditor.propsEditContent') }}</button>
          <div class="hint">{{ t('diagramEditor.propsEditContentHint') }}</div>
        </div>
      </aside>
      <div ref="pv" class="pv" :class="{ wide: p.def.value.textContent }" tabindex="-1" data-focus-default><div ref="preview" /></div>
      <JumpHint v-if="hasSource()" :canvas="preview" selector=":not(*)" cmd="props.toSource" />
    </div>
    <SourcePane v-if="hasSource()" ref="source" to-source="props.toSource" :value="p.raw.value" :checks="p.checks.value" :lang="p.def.value.htmlContent ? 'html' : 'text'" @change="p.setRaw" />
  </div>
</template>

<style scoped>
.pe { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.body { flex: 1; display: grid; grid-template-columns: 320px 1fr; min-height: 0; }
.panel { padding: 14px; overflow: auto; background: var(--ui-side); }
.pv { padding: 32px; overflow: auto; background: var(--doc-bg); outline: none; }
.pv > div { max-width: 520px; }
.pv.wide > div { max-width: none; }
</style>
