<script setup lang="ts">
import Icon from './Icon.vue';
import { computed, ref, watch, nextTick } from 'vue';
import { nav, openFile } from './nav';
import { state, makeDir, getCached, setText, createFile } from '../core/store';
import { childDirOf, type TreeNode } from '../core/tree';
import { createPage, createViz, relocate, movesFor, deleteWithCompanion, embedLine, uniquePath } from '../core/ops';
import { allPlugins, type PluginDef } from '../core/registry';
import DiagramPicker from './DiagramPicker.vue';
import { focusRegion, requestFocus } from './regions';
import { createType, missingExamples, addExamples } from '../core/components';
import { COMPONENTS_DIR, specPath, typeFolder, folderLabel, compareFolders } from '../core/typePaths';
import { dirname, join, stem } from '../core/paths';
import { START_FILE } from '../core/start';
import { TEMPLATES_DIR, templateStarter } from '../core/templates';
import { t, translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';

const d = computed(() => nav.dialog);
const node = computed(() => (d.value?.node ?? null) as TreeNode | null);
const name = ref('');
const vizType = ref('sd-c4-context');
const busy = ref(false);
const typeKind = ref<'graph' | 'block' | 'example'>('graph');
const examples = computed(() => missingExamples());
// Examples grouped by category (subfolder), "General" last
const exampleGroups = computed(() => {
  const by = new Map<string, typeof examples.value>();
  for (const e of examples.value) by.set(e.folder, [...(by.get(e.folder) ?? []), e]);
  return [...by.entries()].sort(([a], [b]) => compareFolders(a, b)).map(([folder, list]) => ({ folder, label: folderLabel(folder), list }));
});
// New type from within a category folder in the tree: create it there
const typeDir = computed(() => {
  const dir = node.value?.special === 'types' ? node.value.dir ?? '' : '';
  return dir.startsWith(COMPONENTS_DIR + '/') ? typeFolder(dir + '/x') : '';
});
const picked = ref<string[]>([]);
const input = ref<HTMLInputElement | null>(null);

const plugins = computed(() => allPlugins());

// Focus: remember on open, return on close (or to the tree if the entry is gone)
let returnFocus: Element | null = null;
let openedKind = '';
watch(d, async (v, before) => {
  if (v && !before) { returnFocus = document.activeElement; openedKind = v.kind; }
  if (!v) {
    await nextTick();
    await nextTick();
    // Rename/delete/folder from within the tree: keep working in the tree, even if a page was newly opened
    const fromTree = returnFocus instanceof Element && !!returnFocus.closest('[data-region="tree"]');
    if (fromTree && ['rename', 'delete', 'newFolder'].includes(openedKind)) {
      if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus();
      else requestFocus('tree');
      returnFocus = null;
      return;
    }
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected) return; // e.g. a newly opened page has the focus
    if (returnFocus instanceof HTMLElement && returnFocus.isConnected && returnFocus !== document.body) returnFocus.focus();
    else if (!focusRegion('tree')) focusRegion('editor');
    returnFocus = null;
    return;
  }
  // "New page from template" has its own dialog (TemplateDialog.vue)
  if (v.kind === 'fromTemplate') return;
  busy.value = false;
  name.value = v.kind === 'rename' ? node.value?.name ?? '' : (v.defaultName as string) ?? '';
  // Documentation without its own types: offer the examples first
  if (v.kind === 'newType') typeKind.value = allPlugins().length ? 'graph' : 'example';
  await nextTick();
  if (input.value) {
    input.value.focus();
    input.value.select();
  } else {
    // Dialog without an input field (e.g. delete): focus the main button, Enter confirms
    document.querySelector<HTMLElement>('.dialog .btn.primary, .dialog .actions button:last-child')?.focus();
  }
});

function close() { nav.dialog = null; }

const target = computed(() => childDirOf(node.value));

async function run(fn: () => Promise<void>) {
  busy.value = true;
  if (returnFocus instanceof Element && returnFocus.closest('[data-region="tree"]') && ['rename', 'delete', 'newFolder'].includes(openedKind)) requestFocus('tree', false);
  try { await fn(); close(); } catch (e) { state.error = (e as Error).message; busy.value = false; }
}

function submit() {
  const v = d.value!;
  const n = name.value.trim();
  if (v.kind === 'newPage' && node.value?.special === 'templates') {
    if (!n) return;
    return run(async () => {
      const p = uniquePath(TEMPLATES_DIR, n, '.md');
      await createFile(p, templateStarter(n));
      openFile(p);
    });
  }
  if (v.kind === 'newPage') {
    if (!n) return;
    return run(async () => { openFile(await createPage(target.value, n)); });
  }
  if (v.kind === 'newFolder') {
    if (!n) return;
    return run(async () => { await makeDir(join(target.value, n)); });
  }
  if (v.kind === 'newViz') {
    if (!n) return;
    return run(async () => {
      const def = plugins.value.find((p) => p.name === vizType.value);
      const content = def ? def.template : translate(docLang(), 'ui.dialogVizHtmlTemplate');
      const dir = (v.dir as string | undefined) ?? target.value;
      const p = await createViz(dir, n, content);
      const onCreated = v.onCreated as ((p: string) => void) | undefined;
      if (onCreated) onCreated(p);
      else if (node.value?.kind === 'page' && node.value.file) {
        // append to the page
        const md = node.value.file;
        const text = getCached(md) ?? '';
        setText(md, text.replace(/\s*$/, '') + `\n\n${embedLine(md, p, n)}\n`);
      }
    });
  }
  if (v.kind === 'newType' && typeKind.value === 'example') {
    if (!picked.value.length) return;
    return run(async () => {
      const files = await addExamples(picked.value);
      picked.value = [];
      if (files.length === 1) openFile(files[0]);
      else state.notice = t('ui.dialogExamplesAdded', { n: files.length });
    });
  }
  if (v.kind === 'newType') {
    const slug = typeSlug.value;
    if (!n || !slug) return;
    return run(async () => { openFile(await createType(slug, n, typeKind.value === 'block' ? 'block' : 'graph', typeDir.value)); });
  }
  if (v.kind === 'rename') {
    const nd = node.value!;
    if (!n || n === nd.name) return close();
    return run(async () => {
      const parent = nd.file ? dirname(nd.file) : dirname(nd.dir!);
      const moves = movesFor(nd.file, nd.dir, parent, n);
      await relocate(moves);
      const cur = nav.stack[0] && 'file' in nav.stack[0] ? nav.stack[0].file : '';
      const moved = moves.find((m) => m.from === cur);
      if (moved) openFile(moved.to);
    });
  }
}

async function pickViz(v: { def: PluginDef | null; template: string; name: string }) {
  const d = nav.dialog!;
  await run(async () => {
    const dir = (d.dir as string | undefined) ?? target.value;
    const p = await createViz(dir, v.name, v.template);
    const onCreated = d.onCreated as ((p: string) => void) | undefined;
    if (onCreated) onCreated(p);
    else if (node.value?.kind === 'page' && node.value.file) {
      const md = node.value.file;
      const text = getCached(md) ?? '';
      setText(md, text.replace(/\s*$/, '') + `\n\n${embedLine(md, p, v.def?.title ?? v.name)}\n`);
    }
  });
}

function del(mode: 'all' | 'lift') {
  const nd = node.value!;
  return run(async () => {
    const cur = nav.stack[0] && 'file' in nav.stack[0] ? nav.stack[0].file : '';
    await deleteWithCompanion(nd.file, nd.dir, mode);
    if (cur === nd.file || (nd.dir && cur.startsWith(nd.dir + '/'))) openFile(START_FILE);
  });
}

function act(a: { run: () => unknown }) {
  run(async () => { await a.run(); });
}

const typeSlug = computed(() => name.value.trim().toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss') // i18n-ok: transliterate German umlauts
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^(\d)/, 'd$1'));

const titles: Record<string, string> = {
  newType: t('ui.dialogNewType'),
  newPage: t('ui.dialogNewPage'), newFolder: t('ui.dialogNewFolder'), newViz: t('ui.dialogNewViz'), rename: t('common.rename'), delete: t('common.delete'),
};
void uniquePath; void stem;
</script>

<template>
  <DiagramPicker v-if="d && d.kind === 'newViz'" :modes="['file']" :title="t('ui.dialogNewViz')"
    :hint="node?.kind === 'page' ? t('ui.dialogVizEmbedHint', { name: node.name }) : ''" @choose="pickViz" @close="close" />
  <div v-else-if="d && d.kind !== 'fromTemplate'" class="backdrop" @mousedown.self="close" @keydown.esc.stop="close">
    <!-- Only one of the headings below is shown at a time; they share the id that names the dialog -->
    <form class="dialog" role="dialog" aria-modal="true" aria-labelledby="sd-dialog-title" @submit.prevent="submit">
      <template v-if="d.kind === 'confirm'">
        <h3 id="sd-dialog-title">{{ d.title }}</h3>
        <p class="text">{{ d.text }}</p>
        <div class="actions">
          <button type="button" class="btn" @click="close">{{ t('common.cancel') }}</button>
          <button v-for="(a, i) in (d.actions as any[])" :key="i" type="button" class="btn" :class="{ primary: a.primary }" :disabled="busy" @click="act(a)">{{ a.label }}</button>
        </div>
      </template>

      <template v-else-if="d.kind === 'delete'">
        <h3 id="sd-dialog-title">{{ t('ui.dialogDeleteTitle', { name: node?.name ?? '' }) }}</h3>
        <p v-if="node?.dir && node?.file" class="text">{{ node.kind === 'page' ? t('ui.dialogDeleteCompanionPage') : t('ui.dialogDeleteCompanionViz') }} <code>{{ node.dir }}/</code>{{ t('ui.dialogDeleteCompanionQuestion') }}</p>
        <p v-else class="text">{{ t('ui.dialogDeleteIrreversible') }}</p>
        <div class="actions">
          <button type="button" class="btn" @click="close">{{ t('common.cancel') }}</button>
          <button v-if="node?.dir && node?.file" type="button" class="btn" :disabled="busy" @click="del('lift')">{{ t('ui.dialogDeleteLift') }}</button>
          <button type="button" class="btn primary danger-bg" :disabled="busy" @click="del('all')">{{ node?.dir ? t('ui.dialogDeleteAll') : t('common.delete') }}</button>
        </div>
      </template>

      <template v-else>
        <h3 id="sd-dialog-title">{{ d.kind === 'newPage' && node?.special === 'templates' ? t('ui.dialogNewTemplate') : titles[d.kind] }}</h3>
        <div v-if="d.kind === 'newType'" class="types">
          <label class="type" :class="{ on: typeKind === 'graph' }">
            <input type="radio" value="graph" v-model="typeKind" />
            <span class="ti"><Icon name="workflow" :size="18" /></span>
            <span><b>{{ t('ui.dialogTypeGraph') }}</b><br /><span class="hint">{{ t('ui.dialogTypeGraphHint') }}</span></span>
          </label>
          <label class="type" :class="{ on: typeKind === 'block' }">
            <input type="radio" value="block" v-model="typeKind" />
            <span class="ti"><Icon name="square" :size="18" /></span>
            <span><b>{{ t('ui.dialogTypeBlock') }}</b><br /><span class="hint">{{ t('ui.dialogTypeBlockHint') }}</span></span>
          </label>
          <label class="type wide" :class="{ on: typeKind === 'example' }">
            <input type="radio" value="example" v-model="typeKind" />
            <span class="ti"><Icon name="boxes" :size="18" /></span>
            <span><b>{{ t('ui.dialogTypeExample') }}</b><br /><span class="hint">{{ examples.length ? t('ui.dialogTypeExampleHint', { n: examples.length }) : t('ui.dialogTypeExampleNone') }}</span></span>
          </label>
        </div>
        <template v-if="d.kind === 'newType' && typeKind === 'example'">
          <div class="examples">
            <template v-for="g in exampleGroups" :key="g.folder">
              <div v-if="exampleGroups.length > 1" class="ex-group">{{ g.label }}</div>
              <label v-for="e in g.list" :key="e.name" class="ex">
                <input type="checkbox" :value="e.name" v-model="picked" />
                <span class="ti"><Icon :name="e.icon" :size="18" /></span>
                <span><b>{{ e.title }}</b> <code>&lt;{{ e.name }}&gt;</code><br /><span class="hint">{{ e.description }}</span></span>
              </label>
            </template>
          </div>
          <p v-if="examples.length > 1" class="hint"><a href="#" @click.prevent="picked = examples.map((e) => e.name)">{{ t('ui.dialogSelectAll') }}</a></p>
        </template>
        <p v-if="d.kind === 'newType' && typeKind !== 'example'" class="hint">{{ t('ui.dialogTypeNameHint') }}</p>
        <p v-else-if="d.kind !== 'rename' && d.kind !== 'newType'" class="hint">{{ t('ui.dialogLocation') }} <code>{{ ((d.dir as string) ?? target) || t('ui.dialogRoot') }}/</code></p>
        <p v-else-if="node?.dir && node?.file" class="hint">{{ t('ui.dialogRenameFolderBefore') }} <code>{{ node.dir }}/</code> {{ t('ui.dialogRenameFolderAfter') }}</p>
        <label v-if="!(d.kind === 'newType' && typeKind === 'example')" class="field"><span>{{ t('ui.dialogName') }}</span><input ref="input" v-model="name" /></label>
        <p v-if="d.kind === 'newType' && typeKind !== 'example' && typeSlug" class="hint">{{ t('ui.dialogTypeTag') }} <code>&lt;{{ typeSlug }}&gt;</code> · {{ t('ui.dialogTypeFile') }} <code>{{ specPath(typeSlug, typeDir) }}</code></p>
        <div v-if="d.kind === 'newViz'" class="types">
          <label v-for="p in plugins" :key="p.name" class="type" :class="{ on: vizType === p.name }">
            <input type="radio" :value="p.name" v-model="vizType" />
            <span class="ti"><Icon :name="p.icon" :size="18" /></span>
            <span><b>{{ p.title }}</b><br /><span class="hint">{{ p.description }}</span></span>
          </label>
          <label class="type" :class="{ on: vizType === 'html' }">
            <input type="radio" value="html" v-model="vizType" />
            <span class="ti"><Icon name="code" :size="18" /></span>
            <span><b>{{ t('ui.pickerHtmlTitle') }}</b><br /><span class="hint">{{ t('ui.pickerHtmlDescription') }}</span></span>
          </label>
        </div>
        <div class="actions">
          <button type="button" class="btn" @click="close">{{ t('common.cancel') }}</button>
          <button v-if="d.kind === 'newType' && typeKind === 'example'" type="submit" class="btn primary" :disabled="busy || !picked.length">{{ t('ui.dialogApplyCount', { n: picked.length }) }}</button>
          <button v-else type="submit" class="btn primary" :disabled="busy || !name.trim()">{{ d.kind === 'rename' ? t('common.rename') : t('ui.dialogCreate') }}</button>
        </div>
      </template>
    </form>
  </div>
</template>

<style scoped>
.backdrop { position: fixed; inset: 0; background: var(--ui-scrim); display: flex; align-items: flex-start; justify-content: center; padding-top: 12vh; z-index: 100; animation: sd-fade var(--ui-fast); }
.dialog { background: var(--ui-raised); border-radius: var(--ui-r-xl); padding: 20px 22px; width: min(560px, 92vw); box-shadow: var(--ui-shadow-3); max-height: 76vh; overflow: auto; animation: sd-pop var(--ui-med); }
h3 { margin: 0 0 12px; font-size: 16px; font-weight: 600; letter-spacing: -.01em; }
.text { margin: 0 0 14px; }
.actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 18px; flex-wrap: wrap; }
.types { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.type { display: flex; gap: 10px; align-items: flex-start; border: 1px solid var(--ui-border-strong); border-radius: var(--ui-r-l); padding: 10px; cursor: pointer; font-size: 13px;
  transition: border-color var(--ui-fast), background var(--ui-fast); }
.type:hover { background: var(--ui-hover); }
.type.on { border-color: var(--ui-accent); background: var(--ui-active); box-shadow: 0 0 0 1px var(--ui-accent); }
.type.on .ti { background: var(--ui-accent); color: var(--ui-on-accent); }
.type input { display: none; }
.ti { width: 32px; height: 32px; border-radius: var(--ui-r-m); background: var(--ui-hover); color: var(--ui-muted); display: grid; place-items: center; flex: none; }
.type.wide { grid-column: 1 / -1; }
.examples { display: flex; flex-direction: column; gap: 2px; max-height: 280px; overflow: auto; margin: 8px 0; border: 1px solid var(--ui-border-strong); border-radius: var(--ui-r-l); padding: 4px; }
.ex-group { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--ui-muted); padding: 8px 6px 2px; }
.ex-group:first-child { padding-top: 2px; }
.ex { display: flex; gap: 8px; align-items: flex-start; padding: 6px; border-radius: 6px; cursor: pointer; font-size: 13px; }
.ex:hover { background: var(--ui-hover); }
.ex input { width: auto; margin-top: 3px; }
.ex code { font-size: 11px; color: var(--ui-muted); }
.danger-bg { background: var(--ui-danger); }
code { font-size: 12px; }
</style>
