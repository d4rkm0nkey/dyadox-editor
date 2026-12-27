<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import type { TreeNode } from '../core/tree';
import { nav, openFile, pageNameOf } from './nav';
import { createFile, hasFile } from '../core/store';
import { isAttachment } from '../core/media';
import { stem } from '../core/paths';
import { askPrint, targetOf } from './print';
import { TREE_KEY, type RowApi } from './treeContext';
import { shortcut } from '../core/commands';
import Icon from './Icon.vue';
import StatusDot from './StatusDot.vue';
import Kbd from './Kbd.vue';
import { usagesOf } from '../core/usageIndex';
import { specFileName, COMPONENTS_DIR } from '../core/typePaths';
import { state } from '../core/store';
import { isTemplateFile } from '../core/templates';
import { typeStatuses } from '../core/components';
import { isUpdate } from '../core/catalog';
import { t } from '../core/i18n';
import { leaveInert } from './motion';
import { selection, selectable } from './treeSelection';
import { host } from './host';
import { readOnly } from '../core/lock';

const props = defineProps<{ node: TreeNode; depth: number; expanded: Set<string>; current: string; referenced: Set<string>; currentPage: string; toggledElements: Set<string> }>();
const ctx = inject(TREE_KEY)!;

// Page elements slide out only on request: double click on the page, click on the counter or ".".
// Open/closed is controlled by the tree (FileTree.vue) via toggledElements.
const elements = computed(() => props.node.elements ?? []);
const showElements = computed(() => elements.value.length > 0 && props.toggledElements.has(props.node.key));
/** View without an embedding, or attachment in the page folder that nothing links to */
const isUnused = (n: TreeNode) => !!n.file && (n.kind === 'viz' || (n.kind === 'file' && isAttachment(n.file, hasFile))) && !props.referenced.has(n.file);
const unreferencedCount = computed(() => elements.value.filter(isUnused).length);
function toggleElements() {
  if (props.toggledElements.has(props.node.key)) props.toggledElements.delete(props.node.key);
  else props.toggledElements.add(props.node.key);
}

/** Diagram type: how often it occurs in the documentation */
const usageCount = computed(() => {
  if (props.node.special !== 'type' || !props.node.file) return null;
  void state.version;
  return usagesOf(specFileName(props.node.file)).length;
});
const usageTitle = computed(() => usageCount.value === 0 ? t('ui.treeUsageNone')
  : t('ui.treeUsages', { n: usageCount.value ?? 0 }));

/** Folder of the diagram types: updates and new types from the catalog (docs/28-diagrammtypen-aktualisieren.md) */
const catalogCounts = computed(() => {
  if (props.node.special !== 'types' || props.node.dir !== COMPONENTS_DIR) return null;
  const all = typeStatuses();
  return { updates: all.filter(isUpdate).length, fresh: all.filter((s) => s.state === 'new').length };
});
const catalogLabel = computed(() => {
  const c = catalogCounts.value;
  if (!c || (!c.updates && !c.fresh)) return '';
  return c.updates ? t('ui.treeTypeUpdates', { n: c.updates }) : t('ui.treeTypeNew', { n: c.fresh });
});
function openCatalog() {
  nav.dialog = { kind: 'newType', node: props.node, tab: catalogCounts.value?.updates ? 'updates' : undefined };
}
/** A single type: update available or no longer maintained */
const typeState = computed(() => {
  if (props.node.special !== 'type' || !props.node.file) return null;
  return typeStatuses().find((s) => s.file === props.node.file)?.state ?? null;
});

const open = computed(() => props.expanded.has(props.node.key));
const hasChildren = computed(() => props.node.children.length > 0);
/** Sections with a "+" instead of a menu: new template, new diagram type. */
const addKind = computed(() => (readOnly.value !== null ? null : props.node.special === 'templates' ? 'newPage' : props.node.special === 'types' ? 'newType' : null));
const selected = computed(() => !!props.node.file && props.node.file === props.current);
const unreferenced = computed(() => isUnused(props.node));
/** Pages show their title, the file name is in the tooltip; sorting and renaming stay with the file name */
const page = computed(() => props.node.kind === 'page' && props.node.file && !props.node.special ? pageNameOf(props.node.file) : null);
const menu = ref(false);
const menuPos = ref({ x: 0, y: 0 });
const menuEl = ref<HTMLElement | null>(null);
const rowEl = ref<HTMLElement | null>(null);
const dropHover = ref(false);

const icon = computed(() => {
  if (props.node.icon) return props.node.icon;
  switch (props.node.kind) {
    case 'page': return 'file-text';
    case 'folder': return 'folder';
    case 'viz': return 'chart';
    default: return /\.(svg|png|jpe?g|gif|webp)$/i.test(props.node.name) ? 'image' : 'paperclip';
  }
});

function toggle() {
  if (open.value) props.expanded.delete(props.node.key);
  else props.expanded.add(props.node.key);
}

/** Read only: no entry that changes something. What is left of the menu is printing. */
const writable = computed(() => readOnly.value === null);
const hasMenu = computed(() => writable.value || canHaveChildren.value);

const canSelect = computed(() => selectable(props.node) && readOnly.value === null);
const checking = computed(() => selection.size > 0 && canSelect.value);

function click(e?: MouseEvent) {
  if (canSelect.value && (selection.size || e?.ctrlKey || e?.metaKey || e?.shiftKey)) {
    ctx.select(props.node, !!e?.shiftKey);
    return;
  }
  if (props.node.file) openFile(props.node.file);
  else toggle();
}

function action(kind: string) {
  closeMenu(false);
  if (kind === 'toPage') return toPage();
  nav.dialog = { kind, node: props.node };
  if (!open.value && (kind === 'newPage' || kind === 'newViz' || kind === 'newFolder')) props.expanded.add(props.node.key);
}

/** As PDF / print: page (with the choice "with subpages") or whole folder */
function printNode() {
  closeMenu(false);
  askPrint(targetOf(props.node));
}

async function toPage() {
  const d = props.node.dir!;
  const p = d + '.md';
  await createFile(p, `# ${stem(d + '.md')}\n\n`);
  openFile(p);
}

function dragStart(e: DragEvent) {
  e.dataTransfer!.setData('application/x-sd-node', JSON.stringify({ ...props.node, children: [] }));
  e.dataTransfer!.effectAllowed = 'move';
}

async function drop(e: DragEvent) {
  dropHover.value = false;
  const data = e.dataTransfer?.getData('application/x-sd-node');
  if (!data) return;
  const n = JSON.parse(data) as TreeNode;
  if (n.key === props.node.key) return;
  if (await ctx.dropOn(n, props.node)) props.expanded.add(props.node.key);
}

/** Are there page templates (templates/)? Then offer "New page from template …". */
const hasTemplates = computed(() => state.files.some((f) => f.type === 'file' && isTemplateFile(f.path)));
const canHaveChildren = computed(() => !props.node.special && (props.node.kind === 'page' || props.node.kind === 'folder'));

// --- Keyboard: menu ----------------------------------------------------------------------------
/** Floats above the page (outside the scrolling tree): at the pointer, or below the row when opened by keyboard or "…"; flips at the window edge. */
async function openMenu(at?: MouseEvent) {
  if (!hasMenu.value) return;
  const r = rowEl.value!.getBoundingClientRect();
  const x = at ? at.clientX : r.left + 4 + props.depth * 16;
  menuPos.value = { x, y: at ? at.clientY : r.bottom + 2 };
  menu.value = true;
  await nextTick();
  const el = menuEl.value!;
  const { width, height } = el.getBoundingClientRect();
  if (x + width > innerWidth - 4) menuPos.value.x = Math.max(4, (at ? x : innerWidth - 4) - width);
  if (menuPos.value.y + height > innerHeight - 4) menuPos.value.y = Math.max(4, (at ? at.clientY : r.top - 2) - height);
  el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
}
// A fixed menu would stay behind when the tree scrolls (the tree's keys still apply in it: data-scope)
watch(menu, (on) => on ? addEventListener('scroll', onScroll, true) : removeEventListener('scroll', onScroll, true));
function onScroll(e: Event) { if (!menuEl.value?.contains(e.target as Node)) menu.value = false; }
onBeforeUnmount(() => removeEventListener('scroll', onScroll, true));
function closeMenu(refocus: boolean) {
  menu.value = false;
  if (refocus) rowEl.value?.focus();
}
function onMenuKey(e: KeyboardEvent) {
  const btns = [...(menuEl.value?.querySelectorAll<HTMLElement>('button') ?? [])];
  const i = btns.indexOf(document.activeElement as HTMLElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    e.stopPropagation();
    const d = e.key === 'ArrowDown' ? 1 : -1;
    btns[(i + d + btns.length) % btns.length]?.focus();
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    e.stopPropagation();
    (e.key === 'Home' ? btns[0] : btns[btns.length - 1])?.focus();
  } else if (e.key === 'Escape' || e.key === 'Tab') {
    e.preventDefault();
    e.stopPropagation();
    closeMenu(true);
  }
}
function onMenuFocusOut(e: FocusEvent) {
  if (!menuEl.value?.contains(e.relatedTarget as Node)) menu.value = false;
}

// --- Keyboard: register with the tree ----------------------------------------------------------
const api: RowApi = {
  get node() { return props.node; },
  isOpen: () => open.value,
  hasChildren: () => hasChildren.value,
  toggle,
  hasElements: () => elements.value.length > 0,
  elementsShown: () => showElements.value,
  toggleElements,
  action,
  openMenu,
};
watch(() => props.node.key, (k, old) => {
  if (old) ctx.unregister(old, api);
  ctx.register(k, api);
}, { immediate: true });
onBeforeUnmount(() => ctx.unregister(props.node.key, api));

const elementsTitle = computed(() => t(showElements.value ? 'ui.treeElementsHide' : 'ui.treeElementsShow', { n: elements.value.length, key: shortcut('tree.elements') })
  + (unreferencedCount.value ? ` – ${t('ui.treeElementsUnused', { n: unreferencedCount.value })}` : ''));
</script>

<template>
  <div class="item">
    <div
      ref="rowEl"
      class="row"
      role="treeitem"
      :data-key="node.key"
      :data-name="node.name"
      :tabindex="ctx.focusKey.value === node.key ? 0 : -1"
      :aria-level="depth + 1"
      :aria-expanded="hasChildren ? open : undefined"
      :aria-selected="selected"
      :aria-checked="checking ? selection.has(node.key) : undefined"
      :class="{ sel: selected, dim: unreferenced, drop: dropHover, cut: ctx.cutKey.value === node.key }"
      :style="{ paddingLeft: `${8 + depth * 16}px`, '--bar-x': `${2 + depth * 16}px` }"
      :draggable="writable"
      @focus="ctx.setFocus(node.key)"
      @dragstart="dragStart"
      @dragover.prevent="canHaveChildren && (dropHover = true)"
      @dragleave="dropHover = false"
      @drop.prevent.stop="drop"
      @click="click"
      @dblclick="!checking && elements.length && toggleElements()"
      @contextmenu.prevent="openMenu($event)"
    >
      <span class="chev sd-travel" :class="{ open, hidden: !hasChildren }" @click.stop="toggle"><Icon name="chevron-right" :size="13" /></span>
      <span v-if="checking" class="ic check" :class="{ on: selection.has(node.key) }"><Icon v-if="selection.has(node.key)" name="check" :size="12" /></span>
      <span v-else class="ic"><Icon :name="icon" /></span>
      <StatusDot v-if="page?.status" :status="page.status" />
      <span class="name" :title="page ? node.file!.split('/').pop() : unreferenced && node.kind === 'file' ? t('ui.treeAttachmentUnused') : undefined">{{ page?.label ?? node.name }}</span>
      <span v-if="unreferenced && node.kind === 'viz'" class="tag" :title="t('ui.treeVizUnusedTitle')">{{ t('ui.treeVizUnused') }}</span>
      <span v-if="node.warn" class="warn" :title="node.warn"><Icon name="warn" :size="14" /></span>
      <button v-if="catalogLabel && writable" class="tag upd" tabindex="-1" :title="t('ui.treeTypeUpdatesTitle')" @click.stop="openCatalog">{{ catalogLabel }}</button>
      <span v-if="typeState === 'outdated' || typeState === 'diverged'" class="tag upd" :title="t('ui.treeTypeOutdatedTitle')">{{ t('ui.treeTypeOutdated') }}</span>
      <span v-else-if="typeState === 'retired'" class="tag" :title="t('ui.treeTypeRetiredTitle')">{{ t('ui.treeTypeRetired') }}</span>
      <button v-if="elements.length" class="els-count" tabindex="-1" :class="{ on: showElements, dot: unreferencedCount > 0 }"
        :title="elementsTitle" @click.stop="toggleElements"><Icon name="chart" :size="12" />{{ elements.length }}</button>
      <button v-if="usageCount !== null" class="els-count" :class="{ zero: usageCount === 0 }" tabindex="-1" :title="usageTitle" @click.stop="click()">{{ usageCount }}</button>
      <!-- Sections templates / diagram types (and type categories): "+" is their only action, so no "…" menu -->
      <button v-if="addKind" class="more add" :class="{ empty: !hasChildren }" tabindex="-1" :title="addKind === 'newPage' ? t('ui.dialogNewTemplate') : t('ui.dialogNewType')" @click.stop="action(addKind)"><Icon name="plus" :size="15" /></button>
      <button v-else-if="hasMenu" class="more" tabindex="-1" :title="t('ui.treeActions', { key: shortcut('tree.menu') })" @click.stop="menu ? closeMenu(false) : openMenu()"><Icon name="more" :size="15" /></button>
    </div>
    <Teleport to="body">
    <Transition name="sd-out" @before-leave="leaveInert">
    <div v-if="menu" ref="menuEl" class="menu" role="menu" data-scope="tree" :style="{ left: `${menuPos.x}px`, top: `${menuPos.y}px` }"
      @mouseleave="menu = false" @keydown="onMenuKey" @focusout="onMenuFocusOut">
      <template v-if="node.special === 'templates'">
        <button role="menuitem" @click="action('newPage')"><span><Icon name="file-plus" />{{ t('ui.dialogNewTemplate') }}</span></button>
      </template>
      <template v-else-if="node.special === 'types'">
        <button role="menuitem" @click="action('newType')"><span><Icon name="blocks" />{{ t('ui.dialogNewType') }}</span></button>
      </template>
      <template v-else-if="node.special === 'type'">
        <button role="menuitem" class="danger" @click="action('delete')"><span><Icon name="trash" />{{ t('common.delete') }}</span> <Kbd cmd="tree.delete" /></button>
      </template>
      <template v-else-if="canHaveChildren && writable">
        <button role="menuitem" @click="action('newPage')"><span><Icon name="file-plus" />{{ node.kind === 'page' ? t('ui.treeNewSubpage') : t('ui.dialogNewPage') }}</span> <Kbd cmd="tree.newPage" /></button>
        <button role="menuitem" @click="action('newViz')"><span><Icon name="chart" />{{ t('ui.dialogNewViz') }}</span> <Kbd cmd="tree.newViz" /></button>
        <button v-if="hasTemplates" role="menuitem" @click="action('fromTemplate')"><span><Icon name="file-plus" />{{ t('ui.treeFromTemplate') }}</span></button>
        <button role="menuitem" @click="action('newFolder')"><span><Icon name="folder-plus" />{{ t('ui.dialogNewFolder') }}</span> <Kbd cmd="tree.newFolder" /></button>
        <button v-if="node.kind === 'folder'" role="menuitem" @click="action('toPage')"><span><Icon name="file-text" />{{ t('ui.treeToPage') }}</span></button>
        <hr />
      </template>
      <template v-if="!node.special">
        <button v-if="canSelect" role="menuitem" @click="closeMenu(true); ctx.select(node, false)"><span><Icon name="list-checks" />{{ t('ui.treeSelect') }}</span> <Kbd cmd="tree.select" /></button>
        <template v-if="canSelect">
          <button v-for="a in host.treeActions" :key="a.id" role="menuitem" @click="closeMenu(false); ctx.hostAction(a.id, node)"><span><Icon :name="a.icon ?? 'arrow-up-right'" />{{ a.title }}</span></button>
        </template>
        <button v-if="canHaveChildren" role="menuitem" @click="printNode"><span><Icon name="printer" />{{ t('ui.treeAsPdf') }}</span></button>
        <button v-if="writable" role="menuitem" @click="action('rename')"><span><Icon name="rename" />{{ t('common.rename') }}</span> <Kbd cmd="tree.rename" /></button>
        <button v-if="writable" role="menuitem" class="danger" @click="action('delete')"><span><Icon name="trash" />{{ t('common.delete') }}</span> <Kbd cmd="tree.delete" /></button>
      </template>
    </div>
    </Transition>
    </Teleport>
    <div v-if="showElements" class="els" role="group">
      <div class="els-inner" :style="{ marginLeft: `${22 + depth * 16}px` }">
        <TreeItem v-for="c in elements" :key="c.key" :node="c" :depth="0" :expanded="expanded" :current="current" :referenced="referenced" :current-page="currentPage" :toggled-elements="toggledElements" />
      </div>
    </div>
    <div v-if="open && hasChildren" class="kids" role="group">
      <TreeItem v-for="c in node.children" :key="c.key" :node="c" :depth="depth + 1" :expanded="expanded" :current="current" :referenced="referenced" :current-page="currentPage" :toggled-elements="toggledElements" />
    </div>
  </div>
</template>

<style scoped>
/* Rows of the sidebar: 32 px, text in the text color, icons muted */
.row { display: flex; align-items: center; gap: 6px; height: 32px; padding-right: 4px; border-radius: var(--ui-r-m); cursor: pointer; user-select: none;
  position: relative; color: var(--ui-text); transition: background var(--ui-fast), color var(--ui-fast); }
.row:hover { background: var(--ui-hover); color: var(--ui-text); }
/* Active entry: the color of the sheet, a bar before it (at its indent), reaching to the sheet (--tree-bleed, App.vue)
   with inward rounded corners above and below where it meets the sheet (::after, only beside the sheet) */
.row.sel { background: var(--ui-sheet); color: var(--ui-text); font-weight: 600; z-index: 1; transition: none;
  margin-right: calc(-1 * var(--tree-bleed, 0px)); padding-right: calc(4px + var(--tree-bleed, 0px)); border-top-right-radius: 0; border-bottom-right-radius: 0; }
.row.sel .ic { color: var(--ui-text); }
.row.sel::before { content: ''; position: absolute; left: var(--bar-x); top: 50%; width: 4px; height: 16px; margin-top: -8px; border-radius: 2px; background: var(--ui-accent); }
/* The tree has one gliding bar (v-glide-bar in FileTree.vue, ui/motion.ts) that stands in for this one */
[data-glide] .row.sel::before { content: none; }
.row.sel::after { content: ''; display: var(--tree-corners, none); position: absolute; right: 0; top: -10px; bottom: -10px; width: 10px; pointer-events: none;
  background: radial-gradient(circle at 0 0, transparent 9.5px, var(--ui-sheet) 10px) top / 10px 10px no-repeat,
    radial-gradient(circle at 0 100%, transparent 9.5px, var(--ui-sheet) 10px) bottom / 10px 10px no-repeat; }
/* Page elements sit in a clipped, indented group: an active one there keeps its place and its bar */
.els-inner .row.sel { margin-right: 0; padding-right: 4px; border-radius: var(--ui-r-m); }
.els-inner .row.sel::after { display: none; }
.row.dim .name { opacity: .55; }
.row.drop { outline: 2px dashed var(--ui-accent); outline-offset: -2px; }
/* The chevron turns efficiently; the children are there at once and only fade in (.kids, .els) */
.chev { width: 14px; display: grid; place-items: center; color: var(--ui-muted); transition: transform var(--ui-fast); flex: none; }
.chev.open { transform: rotate(90deg); }
.chev.hidden { visibility: hidden; }
.ic { display: grid; place-items: center; color: var(--ui-muted); flex: none; }
/* While selecting, a check box takes the place of the icon */
.check { width: 16px; height: 16px; border-radius: var(--ui-r-s); box-shadow: inset 0 0 0 1.5px var(--ui-muted); }
.check.on, .row.sel .check.on { background: var(--ui-accent); box-shadow: none; color: var(--ui-on-accent); }
.name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
/* Status marks are things: 6 px corners, not pills. On a tint the text mixes with the text color, so it stays readable */
.tag { font-size: 12px; color: color-mix(in srgb, var(--ui-warn) 75%, var(--ui-text)); background: color-mix(in srgb, var(--ui-warn) 12%, transparent); border-radius: var(--ui-r-s); padding: 0 6px;
  white-space: nowrap; font-weight: 600; }
.warn { color: var(--ui-warn); display: grid; place-items: center; }
.tag.upd { color: color-mix(in srgb, var(--ui-accent) 85%, var(--ui-text)); background: color-mix(in srgb, var(--ui-accent) 12%, transparent); border: 0; font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
.more { border: 0; background: none; opacity: 0; cursor: pointer; padding: 0; width: 22px; height: 22px; border-radius: var(--ui-r-s); display: grid; place-items: center;
  color: var(--ui-muted); transition: opacity var(--ui-fast), background var(--ui-fast); }
.row:hover .more, .row:focus-visible .more { opacity: 1; }
/* Section still empty: the "+" stays in sight, it is the only way to start */
.more.add.empty { opacity: .6; }
.row:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: -2px; }
.row.cut { opacity: .5; outline: 1px dashed var(--ui-muted); outline-offset: -1px; }
.more:hover { background: var(--ui-border-strong); color: var(--ui-text); }
.els-count { border: 0; background: none; font-size: 12px; color: var(--ui-muted); padding: 0 6px; height: 20px; border-radius: var(--ui-r-s); cursor: pointer;
  display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; position: relative; font-weight: 600; font-variant-numeric: tabular-nums; }
.els-count:hover { background: var(--ui-border-strong); color: var(--ui-text); }
.els-count.zero { opacity: .55; }
.els-count.on { color: var(--ui-text); background: var(--ui-well); }
.els-count.dot::after { content: ''; position: absolute; top: 1px; right: 1px; width: 5px; height: 5px; border-radius: 50%; background: var(--ui-warn); }
/* Page elements: own, slightly smaller and indented group, set apart by space */
.els-inner { overflow: hidden; padding-left: 4px; margin-top: 2px; margin-bottom: 6px; font-size: 14px; }
/* Opened groups are there at once and fade in; nothing slides open */
.els, .kids { animation: sd-fade var(--ui-dur-quick) var(--ui-ease-snap); }
.menu { display: flex; flex-direction: column; background: var(--ui-raised); border-radius: var(--ui-r-l); padding: 4px;
  box-shadow: var(--ui-shadow-2); animation: sd-pop var(--ui-dur-base) var(--ui-ease-snap); transform-origin: top left; position: fixed; z-index: 950; }
.menu button { border: 0; background: none; text-align: left; padding: 6px 8px; border-radius: var(--ui-r-m); cursor: pointer; font-size: 14px;
  display: flex; justify-content: space-between; gap: 16px; align-items: center; white-space: nowrap; }
.menu button > span { display: inline-flex; align-items: center; gap: 8px; }
.menu button .sd-icon { color: var(--ui-muted); }
.menu button:focus-visible { background: var(--ui-well); }
.menu button:hover { background: var(--ui-hover); }
.menu .danger, .menu .danger .sd-icon { color: var(--ui-danger); }
.menu hr { border: 0; border-top: 1px solid var(--ui-border); margin: 4px 0; width: 100%; }
</style>
