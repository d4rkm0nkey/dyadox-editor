<script setup lang="ts">
import Icon from './Icon.vue';
// Selection of all view types with description, live preview and cheat sheet.
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue';
import { allPlugins, type PluginDef } from '../core/registry';
import { mount, docSheet } from '../core/render';
import { fileOf } from '../core/components';
import { OTHER, MERMAID, groupOf, groupLabel, comparePlugins } from './pluginGroups';
import { mermaidKinds } from '../core/mermaidKinds';
import { openFile, nav } from './nav';
import { t, translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';
import { single } from '../core/single';

export type PickMode = 'inline' | 'file';

const props = defineProps<{ modes: PickMode[]; title?: string; hint?: string }>();
const emit = defineEmits<{
  (e: 'choose', v: { def: PluginDef | null; template: string; mode: PickMode; name: string }): void;
  (e: 'close'): void;
}>();

/** Starting content of a custom HTML view; it is written into the documentation, so it follows the document language. */
const htmlTemplate = () => translate(docLang(), 'ui.pickerHtmlTemplate');

interface Item { key: string; def: PluginDef | null; icon: string; title: string; description: string; useWhen?: string; template: string; syntax: { code: string; text: string }[]; group: string; /** Page of the Mermaid docs: a code block, no diagram type */ docs?: string }

const items = computed<Item[]>(() => [
  ...[...allPlugins()].sort(comparePlugins)
    .map((d) => ({ key: d.name, def: d, icon: d.icon, title: d.title, description: d.description, useWhen: d.useWhen, template: d.template, syntax: d.syntax ?? [], group: groupOf(d) })),
  // Custom HTML needs a .viz file of its own; without its folder (core/single.ts) the page cannot have one
  ...(single.value ? [] : [{ key: 'html', def: null, group: OTHER, icon: 'code', title: t('ui.pickerHtmlTitle'), description: t('ui.pickerHtmlDescription'), useWhen: t('ui.pickerHtmlUseWhen'), template: htmlTemplate(), syntax: [
    { code: '<div class="x">…</div>', text: t('ui.pickerHtmlSyntaxHtml') },
    { code: '<style>…</style>', text: t('ui.pickerHtmlSyntaxStyle') },
    { code: '<script>…<\/script>', text: t('ui.pickerHtmlSyntaxScript') },
  ] }]),
  // Mermaid belongs into the page: in a file of its own GitHub and GitLab would not draw it
  ...(props.modes.includes('inline') ? mermaidKinds().map((k) => ({ key: `mermaid-${k.key}`, def: null, group: MERMAID, icon: k.icon, title: k.title, description: 'Mermaid', useWhen: t('mermaid.useWhen'), template: k.template, syntax: [], docs: k.docs })) : []),
]);

const filter = ref('');
const shown = computed(() => {
  const f = filter.value.trim().toLowerCase();
  return f ? items.value.filter((i) => `${i.title} ${i.description} ${i.useWhen ?? ''}`.toLowerCase().includes(f)) : items.value;
});
// Heading before the first entry of each category (only if there is more than one)
const headingFor = computed(() => {
  const list = shown.value;
  const multi = new Set(list.map((i) => i.group)).size > 1;
  return (i: number) => (multi && (i === 0 || list[i - 1].group !== list[i].group) ? groupLabel(list[i].group) : '');
});
const current = shallowRef<Item | null>(null);
const name = ref('');
const preview = ref<HTMLElement | null>(null);
const search = ref<HTMLInputElement | null>(null);
let sr: ShadowRoot | null = null;
// Phones show one column: the list, and after a click the detail with a way back
const detailOpen = ref(false);

function select(i: Item) {
  current.value = i;
  name.value = i.def?.alias ?? translate(docLang(), 'ui.pickerDefaultFileName');
}

watch(shown, (s) => { if (!current.value || !s.includes(current.value)) current.value = s[0] ?? null; });
watch(current, async () => {
  await nextTick();
  if (!preview.value || !current.value) return;
  if (!sr) {
    const host = document.createElement('div');
    preview.value.appendChild(host);
    sr = host.attachShadow({ mode: 'open' });
    sr.adoptedStyleSheets = [docSheet];
  }
  const box = document.createElement('div');
  sr.replaceChildren(box);
  // Preview without positions (no editing), scripts are not executed
  mount(box, current.value.template.replace(/<script[\s\S]*?<\/script>/gi, ''), { file: '', base: -1, depth: 1, editable: false });
});

function choose(mode: PickMode) {
  if (!current.value) return;
  if (mode === 'file' && (!name.value.trim() || current.value.docs)) return;
  if (mode === 'inline' && current.value.key === 'html') return;
  emit('choose', { def: current.value.def, template: current.value.template, mode, name: name.value.trim() });
}

async function editType() {
  const d = current.value?.def;
  if (!d) return;
  emit('close');
  const f = fileOf(d.alias);
  if (f) openFile(f);
}

function newType() {
  emit('close');
  nav.dialog = { kind: 'newType', node: null };
}

function onKey(e: KeyboardEvent) {
  const list = shown.value;
  const i = current.value ? list.indexOf(current.value) : -1;
  if (e.key === 'ArrowDown') { e.preventDefault(); select(list[Math.min(list.length - 1, i + 1)]); }
  if (e.key === 'ArrowUp') { e.preventDefault(); select(list[Math.max(0, i - 1)]); }
  if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') { e.preventDefault(); choose(props.modes[0]); }
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); emit('close'); }
}

onMounted(() => {
  select(items.value[0]);
  search.value?.focus();
});
</script>

<template>
  <div class="backdrop" @mousedown.self="emit('close')" @keydown="onKey">
    <div class="picker" role="dialog" aria-modal="true" aria-labelledby="sd-picker-title">
      <div class="head">
        <h3 id="sd-picker-title">{{ title ?? t('ui.pickerTitle') }}</h3>
        <input ref="search" v-model="filter" :placeholder="t('ui.pickerSearch')" :aria-label="t('ui.pickerSearch')" />
      </div>
      <div class="body" :class="{ 'detail-open': detailOpen }">
        <ul class="list">
          <template v-for="(i, n) in shown" :key="i.key">
            <li v-if="headingFor(n)" class="group">{{ headingFor(n) }}</li>
            <li :class="{ on: current === i }" @click="select(i); detailOpen = true" @dblclick="choose(modes[0])">
              <span class="ic"><Icon :name="i.icon" :size="18" /></span>
              <span><b>{{ i.title }}</b><br /><span class="hint">{{ i.description }}</span></span>
            </li>
          </template>
          <li v-if="!shown.length" class="hint">{{ t('ui.paletteNothingFound') }}</li>
        </ul>
        <div v-if="current" class="detail">
          <button class="btn small back" @click="detailOpen = false"><Icon name="chevron-left" :size="14" />{{ t('ui.pickerBack') }}</button>
          <div class="use-row">
            <p class="use">{{ current.useWhen }}</p>
            <button v-if="current.def && fileOf(current.def.alias)" class="btn small" :title="t('ui.pickerEditTypeTitle')" @click="editType"><Icon name="pencil" :size="14" />{{ t('ui.pickerEditType') }}</button>
          </div>
          <div class="panel-title">{{ t('ui.pickerPreview') }}</div>
          <div ref="preview" class="pv" />
          <div class="panel-title">{{ t('ui.pickerSyntax') }}</div>
          <p v-if="current.docs"><a class="docs" :href="current.docs" target="_blank" rel="noopener">{{ t('mermaid.syntaxLink') }}</a></p>
          <table v-else class="syntax">
            <tr v-for="s in current.syntax" :key="s.code"><td><code>{{ s.code }}</code></td><td>{{ s.text }}</td></tr>
          </table>
          <p class="hint" v-if="current.def">{{ t('ui.pickerAutocompleteBefore') }}<kbd>{{ t('ui.keyCtrl') }}+{{ t('ui.keySpace') }}</kbd>{{ t('ui.pickerAutocompleteAfter') }}</p>
        </div>
      </div>
      <div class="foot">
        <button v-if="!single" class="btn small" :title="t('ui.pickerNewTypeTitle')" @click="newType"><Icon name="blocks" :size="14" />{{ t('ui.pickerNewType') }}</button>
        <span v-if="current?.docs || hint" class="hint">{{ current?.docs ? t('mermaid.onlyInPage') : hint }}</span>
        <label v-if="modes.includes('file') && !current?.docs" class="nm">{{ t('ui.pickerFileName') }} <input v-model="name" @keydown.enter.prevent="choose('file')" /><span class="hint">.viz</span></label>
        <span class="spacer" />
        <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
        <button v-if="modes.includes('file') && !current?.docs" class="btn" :class="{ primary: modes[0] === 'file' }" :disabled="!name.trim()" @click="choose('file')"><Icon name="file-plus" :size="15" />{{ t('ui.pickerAsFile') }}</button>
        <button v-if="modes.includes('inline')" class="btn" :class="{ primary: modes[0] === 'inline' }" :disabled="current?.key === 'html'" :title="current?.key === 'html' ? t('ui.pickerHtmlNeedsFile') : ''" @click="choose('inline')">{{ t('ui.pickerInsert') }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.backdrop { position: fixed; inset: 0; background: var(--ui-scrim); display: flex; align-items: center; justify-content: center; z-index: 100; animation: sd-fade var(--ui-dur-flow) var(--ui-ease-flow); }
.picker { background: var(--ui-raised); border-radius: var(--ui-r-l); width: min(1000px, 94vw); height: min(680px, 88vh); display: flex; flex-direction: column; box-shadow: var(--ui-shadow-2); overflow: hidden; animation: sd-grow var(--ui-dur-flow) var(--ui-ease-flow); }
.head { display: flex; gap: 16px; align-items: center; padding: 14px 18px; }
.head h3 { margin: 0; font-size: 16px; font-weight: 700; white-space: nowrap; }
.body { flex: 1; display: grid; grid-template-columns: 300px 1fr; min-height: 0; }
.list { list-style: none; margin: 0; padding: 8px; overflow: auto; background: var(--ui-side); }
.list li { display: flex; gap: 10px; align-items: flex-start; padding: 8px 10px; border-radius: var(--ui-r-m); cursor: pointer; font-size: 14px; position: relative; }
.list li b { font-weight: 600; }
.list li:hover { background: var(--ui-hover); }
.docs { color: var(--ui-accent); font-size: 14px; }
/* Chosen entry: a well and a bar before it, as in every list */
.list li.on { background: var(--ui-well); }
.list li.on::before { content: ''; position: absolute; left: 2px; top: 50%; width: 4px; height: 16px; margin-top: -8px; border-radius: 2px; background: var(--ui-accent); }
/* Icon tiles: a well with the icon in the text color; on the chosen (well) row the tile takes the sheet color */
.list li.on .ic { background: var(--ui-raised); }
.ic { width: 32px; height: 32px; border-radius: var(--ui-r-m); background: var(--ui-well); color: var(--ui-text); display: grid; place-items: center; flex: none; }
.detail { padding: 16px 20px; overflow: auto; }
.use-row { display: flex; gap: 12px; align-items: flex-start; margin-bottom: 14px; }
.use { margin: 0; font-size: 14px; flex: 1; }
.pv { border: 1px solid var(--ui-border); border-radius: var(--ui-r-l); padding: 14px; margin-bottom: 16px; background: var(--doc-bg); overflow: auto; max-height: 300px; }
.syntax { border-collapse: collapse; width: 100%; font-size: 13px; margin-bottom: 10px; }
.syntax td { border-bottom: 1px solid var(--ui-border); padding: 5px 8px; vertical-align: top; }
.syntax td:first-child { width: 45%; }
.syntax code { white-space: pre; font-size: 12px; }
.foot { display: flex; gap: 8px; align-items: center; padding: 12px 18px; background: var(--ui-side); flex-wrap: wrap; }
.nm { display: flex; gap: 6px; align-items: center; font-size: 14px; white-space: nowrap; }
.foot > .hint { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 0 1 auto; }
.nm input { width: 150px; }
.spacer { flex: 1; }
.list li.group { display: block; cursor: default; padding: 12px 10px 4px; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--ui-muted); }
.list li.group:first-child { padding-top: 4px; }
.list li.group:hover { background: none; }
.list li.group::before { display: none; }
.back { display: none; margin-bottom: 12px; }
@media (max-width: 760px) {
  .body { grid-template-columns: minmax(0, 1fr); }
  .body.detail-open .list, .body:not(.detail-open) .detail { display: none; }
  .back { display: inline-flex; }
}
</style>
