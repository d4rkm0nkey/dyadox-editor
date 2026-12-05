<script setup lang="ts">
import Icon from './Icon.vue';
// Selection of all view types with description, live preview and cheat sheet.
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue';
import { allPlugins, type PluginDef } from '../core/registry';
import { mount, docSheet } from '../core/render';
import { graphPlugins } from '../plugins';
import { fileOf } from '../core/components';
import { typeFolder, folderLabel, compareFolders } from '../core/typePaths';
import { openFile, nav } from './nav';
import { t, translate, getLocale } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';

export type PickMode = 'inline' | 'file';

const props = defineProps<{ modes: PickMode[]; title?: string; hint?: string }>();
const emit = defineEmits<{
  (e: 'choose', v: { def: PluginDef | null; template: string; mode: PickMode; name: string }): void;
  (e: 'close'): void;
}>();

/** Starting content of a custom HTML view; it is written into the documentation, so it follows the document language. */
const htmlTemplate = () => translate(docLang(), 'ui.pickerHtmlTemplate');

interface Item { key: string; def: PluginDef | null; icon: string; title: string; description: string; useWhen?: string; template: string; syntax: { code: string; text: string }[]; group: string }

// Category = subfolder of the type file in components/; without a file (built in, custom HTML) → "Other"
const OTHER = '\u0000other';
const groupOf = (d: PluginDef) => { const f = fileOf(d.alias); return f ? typeFolder(f) : OTHER; };
const groupLabel = (g: string) => (g === OTHER ? t('ui.pickerOther') : folderLabel(g));
const compareGroups = (a: string, b: string) => (a === b ? 0 : a === OTHER ? 1 : b === OTHER ? -1 : compareFolders(a, b));

const items = computed<Item[]>(() => [
  ...[...allPlugins()]
    .map((d) => ({ key: d.name, def: d, icon: d.icon, title: d.title, description: d.description, useWhen: d.useWhen, template: d.template, syntax: d.syntax ?? [], group: groupOf(d) }))
    // by category; within it diagrams before building blocks, then alphabetically
    .sort((a, b) => compareGroups(a.group, b.group) || Number(graphPlugins.has(b.key)) - Number(graphPlugins.has(a.key)) || a.title.localeCompare(b.title, getLocale())),
  { key: 'html', def: null, group: OTHER, icon: 'code', title: t('ui.pickerHtmlTitle'), description: t('ui.pickerHtmlDescription'), useWhen: t('ui.pickerHtmlUseWhen'), template: htmlTemplate(), syntax: [
    { code: '<div class="x">…</div>', text: t('ui.pickerHtmlSyntaxHtml') },
    { code: '<style>…</style>', text: t('ui.pickerHtmlSyntaxStyle') },
    { code: '<script>…<\/script>', text: t('ui.pickerHtmlSyntaxScript') },
  ] },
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
  if (mode === 'file' && !name.value.trim()) return;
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
      <div class="body">
        <ul class="list">
          <template v-for="(i, n) in shown" :key="i.key">
            <li v-if="headingFor(n)" class="group">{{ headingFor(n) }}</li>
            <li :class="{ on: current === i }" @click="select(i)" @dblclick="choose(modes[0])">
              <span class="ic"><Icon :name="i.icon" :size="18" /></span>
              <span><b>{{ i.title }}</b><br /><span class="hint">{{ i.description }}</span></span>
            </li>
          </template>
          <li v-if="!shown.length" class="hint">{{ t('ui.paletteNothingFound') }}</li>
        </ul>
        <div v-if="current" class="detail">
          <div class="use-row">
            <p class="use">{{ current.useWhen }}</p>
            <button v-if="current.def" class="btn small" :title="t('ui.pickerEditTypeTitle')" @click="editType"><Icon name="pencil" :size="14" />{{ t('ui.pickerEditType') }}</button>
          </div>
          <div class="panel-title">{{ t('ui.pickerPreview') }}</div>
          <div ref="preview" class="pv" />
          <div class="panel-title">{{ t('ui.pickerSyntax') }}</div>
          <table class="syntax">
            <tr v-for="s in current.syntax" :key="s.code"><td><code>{{ s.code }}</code></td><td>{{ s.text }}</td></tr>
          </table>
          <p class="hint" v-if="current.def">{{ t('ui.pickerAutocompleteBefore') }}<kbd>{{ t('ui.keyCtrl') }}</kbd>+<kbd>{{ t('ui.keySpace') }}</kbd>{{ t('ui.pickerAutocompleteAfter') }}</p>
        </div>
      </div>
      <div class="foot">
        <button class="btn small" :title="t('ui.pickerNewTypeTitle')" @click="newType"><Icon name="blocks" :size="14" />{{ t('ui.pickerNewType') }}</button>
        <span v-if="hint" class="hint">{{ hint }}</span>
        <label v-if="modes.includes('file')" class="nm">{{ t('ui.pickerFileName') }} <input v-model="name" @keydown.enter.prevent="choose('file')" /><span class="hint">.viz</span></label>
        <span class="spacer" />
        <button class="btn" @click="emit('close')">{{ t('common.cancel') }}</button>
        <button v-if="modes.includes('file')" class="btn" :class="{ primary: modes[0] === 'file' }" :disabled="!name.trim()" @click="choose('file')"><Icon name="file-plus" :size="15" />{{ t('ui.pickerAsFile') }}</button>
        <button v-if="modes.includes('inline')" class="btn" :class="{ primary: modes[0] === 'inline' }" :disabled="current?.def === null" :title="current?.def === null ? t('ui.pickerHtmlNeedsFile') : ''" @click="choose('inline')">{{ t('ui.pickerInsert') }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.backdrop { position: fixed; inset: 0; background: var(--ui-scrim); display: flex; align-items: center; justify-content: center; z-index: 100; animation: sd-fade var(--ui-fast); }
.picker { background: var(--ui-raised); border-radius: var(--ui-r-xl); width: min(1000px, 94vw); height: min(680px, 88vh); display: flex; flex-direction: column; box-shadow: var(--ui-shadow-3); overflow: hidden; animation: sd-pop var(--ui-med); }
.head { display: flex; gap: 16px; align-items: center; padding: 14px 18px; border-bottom: 1px solid var(--ui-border); }
.head h3 { margin: 0; font-size: 16px; font-weight: 600; letter-spacing: -.01em; white-space: nowrap; }
.body { flex: 1; display: grid; grid-template-columns: 300px 1fr; min-height: 0; }
.list { list-style: none; margin: 0; padding: 8px; overflow: auto; border-right: 1px solid var(--ui-border); background: var(--ui-side); }
.list li { display: flex; gap: 10px; align-items: flex-start; padding: 8px 10px; border-radius: var(--ui-r-m); cursor: pointer; font-size: 13px; }
.list li b { font-weight: 600; }
.list li:hover { background: var(--ui-hover); }
.list li.on { background: var(--ui-active); }
.list li.on .ic { background: var(--ui-accent); color: var(--ui-on-accent); }
.ic { width: 32px; height: 32px; border-radius: var(--ui-r-m); background: var(--ui-hover); color: var(--ui-muted); display: grid; place-items: center; flex: none; }
.detail { padding: 16px 20px; overflow: auto; }
.use-row { display: flex; gap: 12px; align-items: flex-start; margin-bottom: 14px; }
.use { margin: 0; font-size: 14px; flex: 1; }
.pv { border: 1px solid var(--ui-border); border-radius: var(--ui-r-l); padding: 14px; margin-bottom: 16px; background: var(--doc-bg); overflow: auto; max-height: 300px; }
.syntax { border-collapse: collapse; width: 100%; font-size: 12.5px; margin-bottom: 10px; }
.syntax td { border-bottom: 1px solid var(--ui-border); padding: 5px 8px; vertical-align: top; }
.syntax td:first-child { width: 45%; }
.syntax code { white-space: pre; font-size: 12px; }
.foot { display: flex; gap: 8px; align-items: center; padding: 12px 18px; border-top: 1px solid var(--ui-border); background: var(--ui-side); flex-wrap: wrap; }
.nm { display: flex; gap: 6px; align-items: center; font-size: 13px; white-space: nowrap; }
.foot > .hint { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 0 1 auto; }
.nm input { width: 150px; }
.spacer { flex: 1; }
.list li.group { display: block; cursor: default; padding: 12px 10px 4px; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--ui-muted); }
.list li.group:first-child { padding-top: 4px; }
.list li.group:hover { background: none; }
</style>
