<script setup lang="ts">
// File tree. A single tab stop by keyboard (WAI-ARIA "tree", roving tabindex): inside arrows, Enter,
// F2, Del … (commands tree.* in core/commandDefs.ts). Typing letters jumps to the matching entry.
import { computed, nextTick, onBeforeUnmount, provide, reactive, ref, watch } from 'vue';
import { state, hasFile, referencedSet } from '../core/store';
import { buildTree, ownerPage, type TreeNode } from '../core/tree';
import { nav, openFile } from './nav';
import TreeItem from './TreeItem.vue';
import SelectionBar from './SelectionBar.vue';
import { dirname, pageOfDir } from '../core/paths';
import { START_FILE, isStart } from '../core/start';
import { useCommands, findCommand, startsSequence, openPicker, tip } from '../core/commands';
import Icon from './Icon.vue';
import { registerFocuser, focusRegion, focusWanted } from './regions';
import { moveNode, moveNodes, moveProblem, flatten, findNode, nodePath, reorderNode } from './treeActions';
import { backlinksOf } from '../core/backlinks';
import { TREE_KEY, type RowApi, takeRevealKey } from './treeContext';
import { getPref, setPref } from '../core/prefs';
import { t } from '../core/i18n';
import { vGlideBar } from './motion';
import CmdButton from './CmdButton.vue';
import { selection, selectable, toggleSelected, selectTo, clearSelection, selectedNodes, pruneSelection } from './treeSelection';
import { host } from './host';
import { readOnly } from '../core/lock';
import { missingShipped, addShipped } from '../core/shipped';

const tree = computed(() => { void state.files; void state.version; return buildTree(); });
// Pages on top, tool entries (diagram types) set apart at the bottom
const pages = computed(() => tree.value.filter((n) => !n.special));
// Read only, an empty section has nothing to offer: its "+" is gone, too
const tools = computed(() => tree.value.filter((n) => n.special && (readOnly.value === null || n.children.length)));
const referenced = computed(() => { void state.version; void state.files; return referencedSet(); });
const currentFile = computed(() => nav.stack[0] && 'file' in nav.stack[0] ? nav.stack[0].file : '');

// Page elements: closed until opened by double click or counter; closed again when the page changes.
const currentPage = computed(() => { void state.files; return ownerPage(currentFile.value); });
const toggledElements = reactive(new Set<string>());
watch(currentFile, (f, before) => {
  if (ownerPage(f) !== ownerPage(before ?? '')) toggledElements.clear();
  // If an element is open (e.g. via a link), its group must be open, otherwise the selection is not visible
  const page = ownerPage(f);
  if (page && page !== f) toggledElements.add(page);
}, { immediate: true });

const expanded = reactive(new Set<string>(getPref<string[]>('project', 'tree.expanded', [])));
watch(expanded, () => setPref('project', 'tree.expanded', [...expanded]), { deep: true });

// Expand the ancestors of the current file
watch(currentFile, (f) => {
  if (!f) return;
  let d = dirname(f);
  while (d) {
    expanded.add(pageOfDir(d, hasFile) ?? d + '.md');
    expanded.add(d + '.viz');
    expanded.add(d + '/');
    d = dirname(d);
  }
}, { immediate: true });

function newRoot(kind: 'newPage' | 'newFolder' | 'newType') {
  nav.dialog = { kind, node: null };
}

async function dropRoot(e: DragEvent) {
  const data = e.dataTransfer?.getData('application/x-sd-node');
  if (!data) return;
  await dropOn(JSON.parse(data) as TreeNode, null);
}

/** Dragging one of the selected entries moves all of them. */
async function dropOn(dragged: TreeNode, target: TreeNode | null): Promise<boolean> {
  if (!selection.has(dragged.key)) return moveNode(dragged, target);
  const ok = await moveNodes(selectedNodes(tree.value), target);
  if (ok) clearSelection();
  return ok;
}

// ---------------------------------------------------------------------------------------------
// Keyboard

const START = '__start';
const el = ref<HTMLElement | null>(null);
const focusKey = ref('');
const cutKey = ref('');
let cutNode: TreeNode | null = null;
/** After deleting: neighbour that gets the focus */
let pendingKey = '';
const rows = new Map<string, RowApi>();

provide(TREE_KEY, {
  focusKey,
  cutKey,
  setFocus: (k: string) => { focusKey.value = k; fileAtLastFocus = currentFile.value; },
  register: (k: string, api: RowApi) => { rows.set(k, api); },
  unregister: (k: string, api: RowApi) => { if (rows.get(k) === api) rows.delete(k); },
  select,
  dropOn,
  hostAction: (id: string, n: TreeNode) => { host.treeActions.find((a) => a.id === id)?.run([{ name: n.name, file: n.file, dir: n.dir }]); },
});

function select(n: TreeNode, range: boolean) {
  if (!selectable(n) || readOnly.value !== null) return;
  if (range) selectTo(n.key, rowEls().map((r) => r.dataset.key!).filter((k) => selectable(rows.get(k)?.node)));
  else toggleSelected(n.key);
}
function extend(d: number) {
  const from = current()?.node;
  if (selectable(from) && !selection.has(from.key)) select(from, false);
  const list = rowEls();
  const next = rows.get(list[list.findIndex((r) => r.dataset.key === currentKey()) + d]?.dataset.key ?? '')?.node;
  if (!selectable(next)) return;
  select(next, true);
  void focusRow(next.key);
}
watch(tree, (now) => pruneSelection(now));
watch(readOnly, (reason) => { if (reason !== null) clearSelection(); });
onBeforeUnmount(clearSelection);
/** The focus goes back to a row when the selection ends in its bar (SelectionBar.vue), which then disappears. */
watch(() => selection.size, async (n) => {
  if (n) return;
  await nextTick();
  if (!document.activeElement || document.activeElement === document.body) focusTree();
});

function rowEls(): HTMLElement[] {
  return [...(el.value?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])].filter((r) => r.getClientRects().length > 0);
}
function rowEl(key: string): HTMLElement | undefined {
  return rowEls().find((r) => r.dataset.key === key);
}
function currentKey(): string {
  const a = document.activeElement as HTMLElement | null;
  return a?.closest<HTMLElement>('[role="treeitem"]')?.dataset.key ?? focusKey.value;
}
function current(): RowApi | undefined {
  return rows.get(currentKey());
}

async function focusRow(key: string | undefined): Promise<boolean> {
  if (!key) return false;
  focusKey.value = key;
  await nextTick();
  const r = rowEl(key);
  if (!r) return false;
  r.focus();
  r.scrollIntoView({ block: 'nearest' });
  return true;
}

/** Page that was open when the tree was last entered */
let fileAtLastFocus = '';

/**
 * Where the focus in the tree belongs: the noted entry (e.g. neighbour after deleting), otherwise the page opened
 * in the meantime (like "Reveal in Explorer"), otherwise the last focused entry, otherwise the first.
 */
function treeTarget(list: HTMLElement[]): string | undefined {
  const has = (k: string) => !!k && list.some((r) => r.dataset.key === k);
  const openKey = isStart(currentFile.value) ? START : currentFile.value;
  const opened = currentFile.value !== fileAtLastFocus ? openKey : '';
  return [pendingKey, opened, focusKey.value, openKey].find(has) ?? list[0]?.dataset.key;
}

function focusTree(): boolean {
  const reveal = takeRevealKey();
  if (reveal) { pendingKey = reveal; expanded.add(reveal); }
  const list = rowEls();
  const want = treeTarget(list);
  if (!want) return false;
  // As long as a focus request is pending, keep the target: the tree may rebuild once more
  if (!focusWanted('tree')) pendingKey = '';
  if (want === (isStart(currentFile.value) ? START : currentFile.value)) fileAtLastFocus = currentFile.value;
  void focusRow(want);
  return true;
}
const offFocuser = registerFocuser('tree', focusTree);
onBeforeUnmount(offFocuser);

// There must always be exactly one tab stop, even if the focused entry disappears
watch([tree, currentFile], async () => {
  await nextTick();
  const list = rowEls();
  if (!list.some((r) => r.dataset.key === focusKey.value)) {
    focusKey.value = list.find((r) => r.dataset.key === currentFile.value)?.dataset.key ?? list[0]?.dataset.key ?? '';
  }
  // Focus belongs in the tree (after rename/delete): move it to the right target as soon as it exists
  if (focusWanted('tree')) {
    const active = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[role="treeitem"]')?.dataset.key;
    if (active !== treeTarget(list)) focusTree();
  } else pendingKey = '';
}, { immediate: true });

function step(d: number) {
  const list = rowEls();
  const i = list.findIndex((r) => r.dataset.key === currentKey());
  const next = list[Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) + d))];
  if (next) void focusRow(next.dataset.key);
}

function parentKey(key: string): string | undefined {
  const r = rowEl(key);
  const item = r?.closest('.item')?.parentElement?.closest<HTMLElement>('.item');
  return item?.querySelector<HTMLElement>(':scope > [role="treeitem"]')?.dataset.key;
}

function expand() {
  const api = current();
  if (!api) return;
  if (api.hasChildren() && !api.isOpen()) { api.toggle(); return; }
  if (api.hasChildren()) step(1);
  else if (api.hasElements() && !api.elementsShown()) api.toggleElements();
}

function collapse() {
  const api = current();
  if (api?.hasChildren() && api.isOpen()) { api.toggle(); return; }
  if (api?.hasElements() && api.elementsShown()) { api.toggleElements(); return; }
  void focusRow(parentKey(currentKey()));
}

async function open(stay: boolean) {
  const k = currentKey();
  // "Start" is not a tree row (no entry in rows) but stands for README.md
  const api = rows.get(k);
  const file = k === START ? (hasFile(START_FILE) ? START_FILE : undefined) : api?.node.file;
  if (!file) { api?.toggle(); return; }
  // The page already open (e.g. after Esc from the text): do not reload, cursor and scroll position stay
  if (!stay && nav.stack.length === 1 && nav.stack[0].kind === 'page' && nav.stack[0].file === file && focusRegion('editor')) return;
  // Release the focus so that the editor takes it when opening; with "preview" it stays here
  if (!stay) (document.activeElement as HTMLElement | null)?.blur();
  await openFile(file);
  if (stay) return;
  await nextTick();
  await nextTick();
  const a = document.activeElement;
  if (!a || a === document.body) focusRegion('editor');
}

const canChildren = (n?: TreeNode) => !!n && !n.special && (n.kind === 'page' || n.kind === 'folder');
const canEdit = (n?: TreeNode) => !!n && !n.special && n.key !== START;
const node = () => current()?.node;

function neighbourKey(key: string): string | undefined {
  const list = rowEls();
  const i = list.findIndex((r) => r.dataset.key === key);
  // next entry that is not inside the deleted one, otherwise the one before
  const inside = rowEl(key)?.closest('.item');
  const after = list.slice(i + 1).find((r) => !inside?.contains(r));
  return (after ?? list[i - 1])?.dataset.key;
}

function moveTargets(nodes: TreeNode[]) {
  const move = async (target: TreeNode | null) => { if (await moveNodes(nodes, target)) clearSelection(); };
  const items = flatten(tree.value)
    .filter((m) => (m.kind === 'page' || m.kind === 'folder') && !m.special && !nodes.some((n) => moveProblem(n, m)))
    .map((m) => ({ key: m.key, label: m.name, detail: nodePath(m), icon: m.kind === 'page' ? 'file-text' : 'folder', run: () => move(m) }));
  return [{ key: '__root', label: t('ui.treeTopLevel'), detail: '/', icon: '⌂', run: () => move(null) }, ...items];
}

async function reorder(delta: -1 | 1) {
  const n = node();
  if (!n) return;
  // The row moves in the DOM; afterwards focus the same entry again
  if (await reorderNode(tree.value, n, delta)) {
    await nextTick();
    void focusRow(n.key);
  }
}

function pickMoveTarget(n: TreeNode) {
  openPicker(t('ui.treeMoveTo', { name: n.name }), moveTargets([n]));
}

function moveSelected() {
  const nodes = selectedNodes(tree.value);
  if (nodes.length) openPicker(t('ui.treeMoveManyTo', { n: nodes.length }), moveTargets(nodes));
}
function deleteSelected() {
  const nodes = selectedNodes(tree.value);
  if (nodes.length) nav.dialog = { kind: 'deleteMany', nodes };
}
function runOnSelected(id: string) {
  host.treeActions.find((a) => a.id === id)?.run(selectedNodes(tree.value).map(({ name, file, dir }) => ({ name, file, dir })));
}
const selectedCount = computed(() => (selection.size ? selectedNodes(tree.value).length : 0));

// Docs opened without `dyadox init`: offer the shipped types and templates (written only on request)
const shipped = computed(() => missingShipped());
const shippedText = computed(() => {
  const m = shipped.value;
  return m.types && m.templates ? t('ui.shippedNone') : m.types ? t('ui.shippedNoTypes') : t('ui.shippedNoTemplates');
});
// Stays visible (and disabled) until all files are written: the folders appear with the first file
const addingShipped = ref(false);
async function runAddShipped() {
  if (addingShipped.value) return;
  addingShipped.value = true;
  try {
    const files = await addShipped();
    state.notice = t('ui.shippedAdded', { n: files.length });
  } catch (e) {
    state.error = (e as Error).message;
  } finally {
    addingShipped.value = false;
  }
}

useCommands({
  'docs.addShipped': { run: runAddShipped, enabled: () => !addingShipped.value && (shipped.value.types || shipped.value.templates) },
  'tree.up': () => step(-1),
  'tree.down': () => step(1),
  'tree.first': () => step(-1e6),
  'tree.last': () => step(1e6),
  'tree.expand': expand,
  'tree.collapse': collapse,
  'tree.open': () => open(false),
  // While selecting, Space checks the entry like a click
  'tree.preview': () => { const n = node(); if (selection.size && selectable(n)) select(n, false); else void open(true); },
  'tree.select': { run: () => select(node()!, false), enabled: () => selectable(node()) },
  'tree.selectUp': () => extend(-1),
  'tree.selectDown': () => extend(1),
  'tree.toggle': { run: () => current()?.toggle(), enabled: () => !!current()?.hasChildren() },
  'tree.elements': { run: () => current()?.toggleElements(), enabled: () => !!current()?.hasElements() },
  'tree.rename': { run: () => current()?.action('rename'), enabled: () => canEdit(node()) },
  'tree.delete': {
    run: () => {
      if (selection.size) { deleteSelected(); return; }
      pendingKey = neighbourKey(currentKey()) ?? '';
      current()?.action('delete');
    },
    enabled: () => selection.size > 0 || canEdit(node()) || node()?.special === 'type',
  },
  'tree.newPage': { run: () => current()?.action('newPage'), enabled: () => canChildren(node()) || node()?.special === 'templates' },
  'tree.newViz': { run: () => current()?.action('newViz'), enabled: () => canChildren(node()) },
  'tree.fromTemplate': { run: () => { nav.dialog = { kind: 'fromTemplate', node: node() }; }, enabled: () => canChildren(node()) },
  'tree.newFolder': { run: () => current()?.action('newFolder'), enabled: () => canChildren(node()) },
  'tree.cut': {
    run: () => {
      cutNode = node() ?? null;
      cutKey.value = cutNode?.key ?? '';
      if (cutNode) state.notice = t('ui.treeCut', { name: cutNode.name });
    },
    enabled: () => canEdit(node()),
  },
  'tree.paste': {
    run: async () => {
      const n = cutNode, target = node();
      if (!n || !target) return;
      if (await moveNode(n, target)) {
        expanded.add(target.key);
        state.notice = '';
        pendingKey = target.key;
        cutNode = null;
        cutKey.value = '';
        await nextTick();
        focusTree();
      }
    },
    enabled: () => !!cutNode && !!node() && !moveProblem(cutNode, node()!),
  },
  'tree.moveTo': { run: () => { if (selection.size) moveSelected(); else pickMoveTarget(node()!); }, enabled: () => selection.size > 0 || canEdit(node()) },
  'tree.moveUp': { run: () => reorder(-1), enabled: () => canEdit(node()) },
  'tree.moveDown': { run: () => reorder(1), enabled: () => canEdit(node()) },
  'tree.menu': () => current()?.openMenu(),

  // The same actions for the open page, from anywhere
  // Without an open page (e.g. an empty repo) it creates a page at the top level
  'page.newSub': { run: () => { nav.dialog = { kind: 'newPage', node: pageNode() ?? null }; }, enabled: () => (currentFile.value ? canChildren(pageNode()) : true) },
  'page.newViz': { run: () => { nav.dialog = { kind: 'newViz', node: pageNode() }; }, enabled: () => canChildren(pageNode()) },
  'page.fromTemplate': () => { nav.dialog = { kind: 'fromTemplate', node: pageNode() }; },
  'page.backlinks': { run: () => pickBacklinks(), enabled: () => !!currentFile.value },
  'page.rename': { run: () => { nav.dialog = { kind: 'rename', node: pageNode() }; }, enabled: () => canEdit(pageNode()) },
  'page.delete': { run: () => { nav.dialog = { kind: 'delete', node: pageNode() }; }, enabled: () => canEdit(pageNode()) },
  'page.moveTo': { run: () => pickMoveTarget(pageNode()!), enabled: () => canEdit(pageNode()) },
  // With a path (e.g. "Show in folder" on an attachment card): show this entry, expand the page elements for it
  'page.reveal': { run: (arg) => revealEntry(typeof arg === 'string' ? arg : ''), enabled: () => !!pageNode() },
});

/** "Linked from …": pages with a link to the current page to choose from. */
function pickBacklinks() {
  const file = currentFile.value;
  const list = backlinksOf(file);
  if (!list.length) { state.notice = t('ui.treeNoBacklinks'); return; }
  openPicker(t('ui.treeLinkedFrom'), list.map((b, i) => ({
    key: `${b.from}#${i}`, label: b.title, detail: [b.from, b.key ? t('ui.treeBacklinkProperty', { key: b.key }) : b.heading].filter(Boolean).join(' · '), icon: 'file-text',
    run: () => openFile(b.from),
  })));
}

async function revealEntry(path: string) {
  const page = path ? ownerPage(path) : '';
  if (page && page !== path) {
    toggledElements.add(page);
    for (let d = dirname(page); d; d = dirname(d)) { expanded.add(pageOfDir(d, hasFile) ?? d + '.md'); expanded.add(d + '/'); }
    pendingKey = path;
    await nextTick();
  } else pendingKey = pageNode()?.key ?? '';
  focusTree();
}

function pageNode(): TreeNode | undefined {
  return currentFile.value ? findNode(tree.value, currentFile.value) : undefined;
}

// End the selection or cancel cutting with Esc (before "back one level")
function onEsc(e: KeyboardEvent) {
  if (selection.size) {
    e.preventDefault();
    e.stopPropagation();
    clearSelection();
    return;
  }
  if (!cutKey.value) return;
  e.preventDefault();
  cutNode = null;
  cutKey.value = '';
  state.notice = '';
}

// Typing jumps to the next entry that starts like this
let typed = '';
let typedAt = 0;
function onType(e: KeyboardEvent) {
  if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey || e.key === ' ') return;
  if (findCommand(e) || startsSequence(e)) return; // shortcuts like ".", "?" or "G …" take precedence
  const now = Date.now();
  typed = now - typedAt > 700 ? e.key.toLowerCase() : typed + e.key.toLowerCase();
  typedAt = now;
  const list = rowEls();
  const i = list.findIndex((r) => r.dataset.key === currentKey());
  const order = [...list.slice(i + (typed.length === 1 ? 1 : 0)), ...list.slice(0, i + 1)];
  const hit = order.find((r) => (r.dataset.name ?? '').toLowerCase().startsWith(typed));
  if (hit) { e.preventDefault(); void focusRow(hit.dataset.key); }
}
</script>

<template>
  <div ref="el" :aria-multiselectable="selection.size ? true : undefined" v-glide-bar="{ active: ':is(.row, .start).sel', axis: 'y' }" class="tree" role="tree" :aria-label="t('ui.treePages')" data-scope="tree" @dragover.prevent @drop.self.prevent="dropRoot"
    @keydown="onType" @keydown.esc="onEsc">
    <div v-if="hasFile(START_FILE)" class="item" role="none">
      <div class="start" role="treeitem" :data-key="START" :data-name="t('ui.treeStart')" :tabindex="focusKey === START ? 0 : -1"
        :aria-selected="isStart(currentFile)" :class="{ sel: isStart(currentFile) }"
        :title="tip('app.home', t('ui.crumbHome'))"
        @focus="focusKey = START" @click="openFile(START_FILE)">
        <Icon name="home" /> {{ t('ui.treeStart') }}
      </div>
    </div>
    <!-- Heading and mouse shortcuts: the tree is named already, both actions are commands (palette, keys) -->
    <div class="sec" aria-hidden="true" @dragover.prevent @drop.prevent="dropRoot">
      <span>{{ t('ui.treePages') }}</span>
      <span v-if="readOnly === null" class="sec-actions">
        <button class="icon-btn sm" tabindex="-1" :title="t('ui.treeNewRootFolder')" @click="newRoot('newFolder')"><Icon name="folder-plus" :size="15" /></button>
        <button class="icon-btn sm" tabindex="-1" :title="t('ui.treeNewRootPage')" @click="newRoot('newPage')"><Icon name="plus" :size="15" /></button>
      </span>
    </div>
    <TreeItem v-for="n in pages" :key="n.key" :node="n" :depth="0" :expanded="expanded" :current="currentFile" :referenced="referenced" :current-page="currentPage" :toggled-elements="toggledElements" />
    <div v-if="!pages.length" class="empty-tree">
      {{ t('ui.treeEmpty') }} <button v-if="readOnly === null" class="link" @click="newRoot('newPage')">{{ t('ui.treeCreateFirst') }}</button>
    </div>
    <div class="tools" role="none">
      <TreeItem v-for="n in tools" :key="n.key" :node="n" :depth="0" :expanded="expanded" :current="currentFile" :referenced="referenced" :current-page="currentPage" :toggled-elements="toggledElements" />
      <div v-if="readOnly === null && (addingShipped || shipped.types || shipped.templates)" class="shipped">
        <span>{{ shippedText }}</span>
        <CmdButton cmd="docs.addShipped" class="btn" :label="t('ui.shippedAdd')">{{ t('ui.shippedAdd') }}</CmdButton>
      </div>
    </div>
  </div>
  <SelectionBar v-if="selection.size" :count="selectedCount" @move="moveSelected" @delete="deleteSelected" @host="runOnSelected" @end="clearSelection" />
</template>

<style scoped>
/* The tree reaches to the right edge of the sidebar (--tree-bleed, App.vue), so the active entry can meet the sheet. Its
   scroll bar sits on the left (rtl container, ltr content): on the right it would stand between entry and sheet.
   Its gutter is always reserved, so the entries do not shift when it appears. */
.tree { flex: 1; overflow: auto; scrollbar-gutter: stable; display: flex; flex-direction: column; direction: rtl;
  margin: 0 calc(-1 * var(--tree-bleed, 0px)) 0 -2px; padding: 0 var(--tree-bleed, 0px) 8px 2px; }
.tree > * { direction: ltr; }
/* Rows: 8 px corners like every control; the active one has the color of the sheet, a bar before it and reaches into
   the sheet with inward rounded corners above and below (::after) */
.start { display: flex; gap: 8px; align-items: center; height: 32px; padding: 0 8px 0 10px; border-radius: var(--ui-r-m); cursor: pointer; color: var(--ui-text);
  position: relative; transition: background var(--ui-fast), color var(--ui-fast); }
.start .sd-icon { color: var(--ui-muted); }
.start:hover { background: var(--ui-hover); color: var(--ui-text); }
.start.sel { background: var(--ui-sheet); color: var(--ui-text); font-weight: 600; z-index: 1; transition: none;
  margin-right: calc(-1 * var(--tree-bleed, 0px)); border-top-right-radius: 0; border-bottom-right-radius: 0; }
.start.sel .sd-icon { color: var(--ui-text); }
.start.sel::before { content: ''; position: absolute; left: 2px; top: 50%; width: 4px; height: 16px; margin-top: -8px; border-radius: 2px; background: var(--ui-accent); }
/* One bar glides to the active entry instead (v-glide-bar, ui/motion.ts) */
.tree[data-glide] .start.sel::before { content: none; }
.start.sel::after { content: ''; display: var(--tree-corners, none); position: absolute; right: 0; top: -10px; bottom: -10px; width: 10px; pointer-events: none;
  background: radial-gradient(circle at 0 0, transparent 9.5px, var(--ui-sheet) 10px) top / 10px 10px no-repeat,
    radial-gradient(circle at 0 100%, transparent 9.5px, var(--ui-sheet) 10px) bottom / 10px 10px no-repeat; }
.start:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: -2px; }
/* Section head: 13 px capitals, a step up from the 12 px elsewhere, as the rows below it are larger */
.sec { display: flex; align-items: center; justify-content: space-between; padding: 14px 4px 4px 8px; font-size: 13px; font-weight: 600;
  text-transform: uppercase; letter-spacing: .06em; color: var(--ui-muted); }
.sec-actions { display: flex; gap: 2px; opacity: .7; transition: opacity var(--ui-fast); }
.sec:hover .sec-actions { opacity: 1; }
.icon-btn.sm { width: 24px; height: 24px; }
/* Tools below the pages: set apart by space, not by a line */
.tools { margin-top: auto; padding-top: 16px; }
.empty-tree { padding: 8px; font-size: 14px; color: var(--ui-muted); }
/* Offer for docs without types and templates, below their sections */
.shipped { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 6px 8px 2px 10px; font-size: 13px; color: var(--ui-muted); }
.link { border: 0; background: none; padding: 0; color: var(--ui-accent); cursor: pointer; }
</style>
