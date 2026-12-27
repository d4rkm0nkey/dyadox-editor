<script setup lang="ts">
import Icon from './Icon.vue';
import { computed, ref, watch, nextTick } from 'vue';
import { nav, openFile } from './nav';
import { state, makeDir, getCached, setText, createFile } from '../core/store';
import { childDirOf, type TreeNode } from '../core/tree';
import { createPage, createViz, relocate, movesFor, deleteWithCompanion, deleteEntries, embedLine, uniquePath } from '../core/ops';
import { allPlugins, type PluginDef } from '../core/registry';
import DiagramPicker from './DiagramPicker.vue';
import { focusRegion, requestFocus } from './regions';
import { EditorView } from '@codemirror/view';
import {
  createType, missingExamples, addExamples, typeStatuses, markCatalogSeen, updateUnchanged, planTypeUpdate, buildTypeDef,
} from '../core/components';
import { isUpdate, type TypeStatus } from '../core/catalog';
import { usagesOf } from '../core/usageIndex';
import { compareUsages } from '../core/usages';
import { pluginFor as typeDef } from '../core/registry';
import { isSpecFile, specFileName } from '../core/typePaths';
import { COMPONENTS_DIR, specPath, typeFolder, folderLabel, compareFolders } from '../core/typePaths';
import { basename, dirname, join, stem } from '../core/paths';
import { START_FILE } from '../core/start';
import { TEMPLATES_DIR, templateStarter } from '../core/templates';
import { t, translate } from '../core/i18n';
import { leaveInert } from './motion';
import { host } from './host';
import { docLang } from '../core/i18n/docLang';

const d = computed(() => nav.dialog);
const node = computed(() => (d.value?.node ?? null) as TreeNode | null);
const name = ref('');
const vizType = ref('sd-c4-context');
const busy = ref(false);
const typeKind = ref<'graph' | 'block' | 'example' | 'updates'>('graph');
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

// --- Updates of types from the catalog (docs/28-diagrammtypen-aktualisieren.md) ---
const statuses = computed(() => typeStatuses());
const updates = computed(() => statuses.value.filter(isUpdate));
const unchanged = computed(() => updates.value.filter((s) => s.state === 'outdated'));
const changed = computed(() => updates.value.filter((s) => s.state === 'diverged'));
const retired = computed(() => statuses.value.filter((s) => s.state === 'retired'));
/** Types that were new when the dialog opened (marked as seen right away, the mark stays for this dialog) */
const newNames = ref(new Set<string>());
const pickedUpdates = ref<string[]>([]);
/** Usage check of each unchanged copy against its new version: file → result */
const updateChecks = ref<Record<string, { total: number; broken: number; error?: string }>>({});
async function checkUpdates() {
  const out: typeof updateChecks.value = {};
  for (const s of unchanged.value) {
    try {
      const plan = await planTypeUpdate(s);
      const name = s.localName ?? s.name;
      const cmp = compareUsages(usagesOf(name).map((usage) => ({ usage, text: getCached(usage.file) ?? '' })), typeDef(name), buildTypeDef(plan.text));
      out[s.file!] = { total: cmp.total, broken: cmp.broken.length };
    } catch (e) { out[s.file!] = { total: 0, broken: 0, error: (e as Error).message }; }
  }
  updateChecks.value = out;
  // Preselect what breaks nothing
  pickedUpdates.value = unchanged.value.filter((s) => !out[s.file!]?.broken && !out[s.file!]?.error).map((s) => s.file!);
}
watch(typeKind, (k) => { if (k === 'updates') void checkUpdates(); });
function compareType(s: TypeStatus) { close(); openFile(s.file!); }
/** Usages of the type in a file that is about to be deleted */
const deleteUsages = computed(() => {
  const f = node.value?.file;
  if (!f || !isSpecFile(f)) return 0;
  void state.version;
  return usagesOf(statuses.value.find((s) => s.file === f)?.localName ?? specFileName(f)).length;
});
const input = ref<HTMLInputElement | null>(null);

const plugins = computed(() => allPlugins());

// Focus: remember on open, return on close (or to the tree if the entry is gone)
let returnFocus: Element | null = null;
let openedKind = '';
/** The dialog opened a file it just created: the focus belongs in its editor, not back where it was. */
let createdFile = false;
watch(d, async (v, before) => {
  if (v && !before) { returnFocus = document.activeElement; openedKind = v.kind; createdFile = false; }
  if (!v) {
    await nextTick();
    await nextTick();
    if (createdFile) {
      returnFocus = null;
      createdFile = false;
      void focusNewFile();
      return;
    }
    // Rename/delete/folder from within the tree: keep working in the tree, even if a page was newly opened
    const fromTree = returnFocus instanceof Element && !!returnFocus.closest('[data-region="tree"]');
    if (fromTree && ['rename', 'delete', 'deleteMany', 'newFolder'].includes(openedKind)) {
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
  if (v.kind === 'newType') {
    newNames.value = new Set(typeStatuses().filter((x) => x.state === 'new').map((x) => x.name));
    markCatalogSeen();
    typeKind.value = v.tab === 'updates' && (updates.value.length || retired.value.length) ? 'updates' : allPlugins().length ? 'graph' : 'example';
    if (typeKind.value === 'updates') void checkUpdates();
  }
  await nextTick();
  if (input.value) {
    input.value.focus();
    input.value.select();
  } else {
    // Dialog without an input field: focus the main button, Enter confirms. Deleting has to be chosen: there it is
    // "Cancel", so that Delete and Enter pressed by mistake, or meant for another place, delete nothing.
    (document.querySelector<HTMLElement>('.dialog [data-first-focus]')
      ?? document.querySelector<HTMLElement>('.dialog .btn.primary, .dialog .actions button:last-child'))?.focus();
  }
});

function close() { nav.dialog = null; }

/** Open a file the dialog has just created; its editor takes the focus once the dialog is closed. */
async function openCreated(file: string) {
  createdFile = true;
  await openFile(file);
}

/** Focus the editor of the new file, cursor at the end (below the heading). It may still be mounting: wait up to a second. */
async function focusNewFile() {
  for (let i = 0; i < 20; i++) {
    if (focusRegion('editor')) {
      const el = document.activeElement?.closest('.cm-editor')?.querySelector('.cm-content');
      const view = el instanceof HTMLElement ? EditorView.findFromDOM(el) : null;
      if (view) view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}

const target = computed(() => childDirOf(node.value));

async function run(fn: () => Promise<void>) {
  busy.value = true;
  if (returnFocus instanceof Element && returnFocus.closest('[data-region="tree"]') && ['rename', 'delete', 'deleteMany', 'newFolder'].includes(openedKind)) requestFocus('tree', false);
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
      await openCreated(p);
    });
  }
  if (v.kind === 'newPage') {
    if (!n) return;
    return run(async () => { await openCreated(await createPage(target.value, n)); });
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
      if (files.length === 1) await openCreated(files[0]);
      else state.notice = t('ui.dialogExamplesAdded', { n: files.length });
    });
  }
  if (v.kind === 'newType' && typeKind.value === 'updates') {
    if (!pickedUpdates.value.length) return close();
    return run(async () => {
      const files = await updateUnchanged(unchanged.value.filter((s) => pickedUpdates.value.includes(s.file!)));
      state.notice = t('ui.dialogTypesUpdated', { n: files.length });
    });
  }
  if (v.kind === 'newType') {
    const slug = typeSlug.value;
    if (!n || !slug) return;
    return run(async () => { await openCreated(await createType(slug, n, typeKind.value === 'block' ? 'block' : 'graph', typeDir.value)); });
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

/** Several entries (treeSelection.ts), with the files in them */
const many = computed(() => (d.value?.kind === 'deleteMany' ? d.value.nodes as TreeNode[] : []));
const manyFiles = computed(() => state.files.filter((f) => f.type === 'file' && basename(f.path) !== 'layout.json'
  && many.value.some((n) => f.path === n.file || (n.dir && f.path.startsWith(n.dir + '/')))).length);
function delMany() {
  const nodes = many.value;
  return run(async () => {
    const cur = nav.stack[0] && 'file' in nav.stack[0] ? nav.stack[0].file : '';
    await deleteEntries(nodes);
    if (nodes.some((n) => cur === n.file || (n.dir && cur.startsWith(n.dir + '/')))) openFile(START_FILE);
  });
}
const deleteHint = computed(() => host.deleteHint || t('ui.dialogDeleteIrreversible'));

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
  <Transition name="sd-out-flow" @before-leave="leaveInert">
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
        <p v-else class="text">{{ deleteHint }}</p>
        <p v-if="deleteUsages" class="text warn-text">{{ t('ui.dialogDeleteTypeUsed', { n: deleteUsages }) }}</p>
        <div class="actions">
          <button type="button" class="btn" data-first-focus @click="close">{{ t('common.cancel') }}</button>
          <button v-if="node?.dir && node?.file" type="button" class="btn" :disabled="busy" @click="del('lift')">{{ t('ui.dialogDeleteLift') }}</button>
          <button type="button" class="btn primary danger-bg" :disabled="busy" @click="del('all')">{{ node?.dir ? t('ui.dialogDeleteAll') : t('common.delete') }}</button>
        </div>
      </template>

      <template v-else-if="d.kind === 'deleteMany'">
        <h3 id="sd-dialog-title">{{ t('ui.dialogDeleteManyTitle', { n: many.length }) }}</h3>
        <ul class="many">
          <li v-for="n in many" :key="n.key">{{ n.name }}</li>
        </ul>
        <p class="text">{{ t('ui.dialogDeleteManyFiles', { n: manyFiles }) }} {{ deleteHint }}</p>
        <div class="actions">
          <button type="button" class="btn" data-first-focus @click="close">{{ t('common.cancel') }}</button>
          <button type="button" class="btn primary danger-bg" :disabled="busy" @click="delMany">{{ t('common.delete') }}</button>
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
            <span><b>{{ t('ui.dialogTypeExample') }}</b><br /><span class="hint">{{ examples.length ? t('ui.dialogTypeExampleHint', { n: examples.length }) : t('ui.dialogTypeExampleNone') }}<template v-if="newNames.size"> · {{ t('ui.dialogTypeExampleNew', { n: newNames.size }) }}</template></span></span>
          </label>
          <label v-if="updates.length || retired.length" class="type wide" :class="{ on: typeKind === 'updates' }">
            <input type="radio" value="updates" v-model="typeKind" />
            <span class="ti"><Icon name="download" :size="18" /></span>
            <span><b>{{ t('ui.dialogTypeUpdates') }}</b><br /><span class="hint">{{ updates.length ? t('ui.dialogTypeUpdatesHint', { n: updates.length }) : t('ui.dialogTypeUpdatesNone') }}</span></span>
          </label>
        </div>
        <template v-if="d.kind === 'newType' && typeKind === 'example'">
          <div class="examples">
            <template v-for="g in exampleGroups" :key="g.folder">
              <div v-if="exampleGroups.length > 1" class="ex-group">{{ g.label }}</div>
              <label v-for="e in g.list" :key="e.name" class="ex">
                <input type="checkbox" :value="e.name" v-model="picked" />
                <span class="ti"><Icon :name="e.icon" :size="18" /></span>
                <span><b>{{ e.title }}</b> <code>&lt;{{ e.name }}&gt;</code><span v-if="newNames.has(e.name)" class="new">{{ t('ui.dialogNewBadge') }}</span><br /><span class="hint">{{ e.description }}</span></span>
              </label>
            </template>
          </div>
          <p v-if="examples.length > 1" class="hint"><a href="#" @click.prevent="picked = examples.map((e) => e.name)">{{ t('ui.dialogSelectAll') }}</a></p>
        </template>
        <template v-if="d.kind === 'newType' && typeKind === 'updates'">
          <div class="examples">
            <template v-if="unchanged.length">
              <div class="ex-group">{{ t('ui.dialogUpdatesUnchanged') }}</div>
              <label v-for="s in unchanged" :key="s.file" class="ex">
                <input type="checkbox" :value="s.file" v-model="pickedUpdates" />
                <span class="ti"><Icon :name="typeDef(s.localName ?? s.name)?.icon ?? 'diamond'" :size="18" /></span>
                <span><b>{{ typeDef(s.localName ?? s.name)?.title ?? s.name }}</b> <code>&lt;{{ s.localName ?? s.name }}&gt;</code>
                  <span class="ver">{{ s.base }} → {{ s.latest }}</span><br />
                  <span v-if="!updateChecks[s.file!]" class="hint">{{ t('ui.dialogUpdatesChecking') }}</span>
                  <span v-else-if="updateChecks[s.file!].error" class="hint bad">{{ updateChecks[s.file!].error }}</span>
                  <span v-else-if="updateChecks[s.file!].broken" class="hint bad">{{ t('ui.dialogUpdatesBreaks', { n: updateChecks[s.file!].broken, total: updateChecks[s.file!].total }) }}</span>
                  <span v-else class="hint">{{ t('ui.dialogUpdatesSafe', { n: updateChecks[s.file!].total }) }}</span>
                </span>
              </label>
            </template>
            <template v-if="changed.length">
              <div class="ex-group">{{ t('ui.dialogUpdatesChanged') }}</div>
              <div v-for="s in changed" :key="s.file" class="ex">
                <span class="ti"><Icon :name="typeDef(s.localName ?? s.name)?.icon ?? 'diamond'" :size="18" /></span>
                <span class="grow"><b>{{ typeDef(s.localName ?? s.name)?.title ?? s.name }}</b> <code>&lt;{{ s.localName ?? s.name }}&gt;</code>
                  <span class="ver">{{ s.base }} → {{ s.latest }}</span><br /><span class="hint">{{ t('ui.dialogUpdatesChangedHint') }}</span></span>
                <button type="button" class="btn small" @click="compareType(s)">{{ t('ui.dialogUpdatesCompare') }}</button>
              </div>
            </template>
            <template v-if="retired.length">
              <div class="ex-group">{{ t('ui.dialogUpdatesRetired') }}</div>
              <div v-for="s in retired" :key="s.file" class="ex">
                <span class="ti"><Icon name="warn" :size="18" /></span>
                <span class="grow"><code>&lt;{{ s.localName ?? s.name }}&gt;</code><br />
                  <span class="hint">{{ s.replacedBy ? t('ui.dialogUpdatesRetiredBy', { successor: s.replacedBy }) : t('ui.dialogUpdatesRetiredHint') }}</span></span>
                <button type="button" class="btn small" @click="compareType(s)">{{ t('common.open') }}</button>
              </div>
            </template>
          </div>
        </template>
        <p v-if="d.kind === 'newType' && typeKind !== 'example' && typeKind !== 'updates'" class="hint">{{ t('ui.dialogTypeNameHint') }}</p>
        <p v-else-if="d.kind !== 'rename' && d.kind !== 'newType'" class="hint">{{ t('ui.dialogLocation') }} <code>{{ ((d.dir as string) ?? target) || t('ui.dialogRoot') }}/</code></p>
        <p v-else-if="node?.dir && node?.file" class="hint">{{ t('ui.dialogRenameFolderBefore') }} <code>{{ node.dir }}/</code> {{ t('ui.dialogRenameFolderAfter') }}</p>
        <label v-if="!(d.kind === 'newType' && (typeKind === 'example' || typeKind === 'updates'))" class="field"><span>{{ t('ui.dialogName') }}</span><input ref="input" v-model="name" /></label>
        <p v-if="d.kind === 'newType' && typeKind !== 'example' && typeKind !== 'updates' && typeSlug" class="hint">{{ t('ui.dialogTypeTag') }} <code>&lt;{{ typeSlug }}&gt;</code> · {{ t('ui.dialogTypeFile') }} <code>{{ specPath(typeSlug, typeDir) }}</code></p>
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
          <button v-else-if="d.kind === 'newType' && typeKind === 'updates'" type="submit" class="btn primary" :disabled="busy || !pickedUpdates.length">{{ t('ui.dialogUpdateCount', { n: pickedUpdates.length }) }}</button>
          <button v-else type="submit" class="btn primary" :disabled="busy || !name.trim()">{{ d.kind === 'rename' ? t('common.rename') : t('ui.dialogCreate') }}</button>
        </div>
      </template>
    </form>
  </div>
  </Transition>
</template>

<style scoped>
.many { margin: 0 0 8px; padding-left: 20px; max-height: 30vh; overflow: auto; overflow-wrap: anywhere; }
.backdrop { position: fixed; inset: 0; background: var(--ui-scrim); display: flex; align-items: flex-start; justify-content: center; padding-top: 12vh; z-index: 100; animation: sd-fade var(--ui-dur-flow) var(--ui-ease-flow); }
.dialog { background: var(--ui-raised); border-radius: var(--ui-r-l); padding: 20px 22px; width: min(560px, 92vw); box-shadow: var(--ui-shadow-2); max-height: 76vh; overflow: auto; animation: sd-grow var(--ui-dur-flow) var(--ui-ease-flow); }
h3 { margin: 0 0 12px; font-size: 16px; font-weight: 700; }
.text { margin: 0 0 14px; }
.actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 18px; flex-wrap: wrap; }
.types { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.type { position: relative; display: flex; gap: 10px; align-items: flex-start; background: var(--ui-surface); border-radius: var(--ui-r-l); padding: 10px 10px 10px 14px; cursor: pointer; font-size: 14px;
  transition: background var(--ui-fast); }
.type:hover { background: var(--ui-hover); }
/* Chosen: a well with a bar before it; no accent area, no colored frame */
.type.on { background: var(--ui-well); }
.type.on::before { content: ''; position: absolute; left: 2px; top: 50%; width: 4px; height: 16px; margin-top: -8px; border-radius: 2px; background: var(--ui-accent); }
.type.on .ti { background: var(--ui-raised); }
.type input { display: none; }
/* Icon tiles: a well with the icon in the text color */
.ti { width: 32px; height: 32px; border-radius: var(--ui-r-m); background: var(--ui-well); color: var(--ui-text); display: grid; place-items: center; flex: none; }
.type.wide { grid-column: 1 / -1; }
.examples { display: flex; flex-direction: column; gap: 2px; max-height: 280px; overflow: auto; margin: 8px 0; background: var(--ui-surface); border-radius: var(--ui-r-l); padding: 4px; }
.ex-group { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--ui-muted); padding: 8px 6px 2px; }
.ex-group:first-child { padding-top: 2px; }
.ex { display: flex; gap: 8px; align-items: flex-start; padding: 6px; border-radius: var(--ui-r-m); cursor: pointer; font-size: 14px; }
.ex:hover { background: var(--ui-hover); }
.ex input { width: auto; margin-top: 3px; }
.ex code { font-size: 12px; color: var(--ui-muted); }
.danger-bg { background: var(--ui-danger); }
.new { font-size: 12px; font-weight: 600; color: color-mix(in srgb, var(--ui-accent) 85%, var(--ui-text)); background: color-mix(in srgb, var(--ui-accent) 12%, transparent); border-radius: var(--ui-r-s); padding: 0 6px; margin-left: 6px; }
.ver { font-size: 12px; color: var(--ui-muted); margin-left: 6px; }
.ex .grow { flex: 1; }
.ex .btn { align-self: center; }
.bad { color: var(--ui-danger); }
.warn-text { color: var(--ui-warn); }
code { font-size: 12px; }
</style>
