<script setup lang="ts">
import { iconEl } from '../ui/iconDom';
import Icon from '../ui/Icon.vue';
import { OTHER, groupOf, groupLabel, comparePlugins } from '../ui/pluginGroups';
// Board editor: move elements freely, resize them, add them from the palette.
import { onMounted, ref, watch, computed } from 'vue';
import { usePluginEntry } from './usePluginEntry';
import { usePointerDrag } from '../composables/usePointerDrag';
import { arrowSelect } from './arrowSelect';
import { renderBoardItems, boardItems, BOARD_DEFAULT_W } from '../plugins/basic';
import { mount, docSheet, dedentMap, applyFileCss } from '../core/render';
import { getCached } from '../core/store';
import { allPlugins, pluginFor } from '../core/registry';
import { readOpenTag, buildOpenTag } from '../core/scan';
import { pushPlugin, pushFragment, type Entry } from '../ui/nav';
import type { Positions } from '../core/store';
import SourcePane from './SourcePane.vue';
import JumpHint from './JumpHint.vue';
import { useCommands } from '../core/commands';
import { snapToNeighbours } from '../core/snap';
import { t, translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';

const props = defineProps<{ entry: Entry }>();
const p = usePluginEntry(props.entry);
const startDrag = usePointerDrag();
const canvas = ref<HTMLElement | null>(null);
let sr: ShadowRoot | null = null;
let boardEl: HTMLElement | null = null;
const selected = ref<Set<string>>(new Set());
let itemEls: { key: string; el: HTMLElement }[] = [];
function markSelection() { itemEls.forEach((x) => x.el.classList.toggle('sel', selected.value.has(x.key))); }
const filter = ref('');
/** Phone: the palette is a sheet from below, opened by the button in the toolbar */
const adding = ref(false);
/** Palette grouped by category like the diagram picker, filtered by name; groups without a match disappear. */
const palette = computed(() => {
  const f = filter.value.trim().toLowerCase();
  const entries = [
    ...[...allPlugins()].filter((x) => x.editor !== 'board').sort(comparePlugins)
      .map((d) => ({ key: d.name, icon: d.icon, title: d.title, group: groupOf(d), template: () => d.template })),
    { key: 'html', icon: 'code', title: t('diagramEditor.boardHtmlBlock'), group: OTHER, template: htmlBlock },
  ].filter((x) => x.title.toLowerCase().includes(f));
  const groups = new Map<string, typeof entries>();
  for (const e of entries) groups.set(e.group, [...(groups.get(e.group) ?? []), e]);
  return [...groups].map(([g, list]) => ({ key: g, label: groupLabel(g), list }));
});

function innerStart() { return p.el.value?.innerStart ?? 0; }

function render() {
  if (!sr) return;
  const board = document.createElement('div');
  board.className = 'board';
  sr.replaceChildren(board);
  applyFileCss(sr, getCached(p.ref.file) ?? '');
  boardEl = board;
  const file = p.ref.file;
  const base = innerStart();
  const { items, els, relayout } = renderBoardItems(board, p.raw.value, p.positions.value, (c, text, off) => {
    const d = dedentMap(text);
    mount(c, d.text, { file, base: base + off, map: (x) => base + off + d.map(x), depth: 1, editable: false });
  }, Number(p.attrMap.value.height) || 400);

  itemEls = items.map((it, i) => ({ key: it.key, el: els[i] }));
  // Selection frame on an empty area
  board.addEventListener('pointerdown', (ev) => {
    if (ev.target !== board) return;
    // A finger on an empty area scrolls; a tap clears the selection
    if (ev.pointerType === 'touch') {
      startDrag(ev, null, { end: () => { selected.value = new Set(); markSelection(); } });
      return;
    }
    ev.preventDefault();
    const br = board.getBoundingClientRect();
    const sx = ev.clientX - br.left, sy = ev.clientY - br.top;
    const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    const band = document.createElement('div');
    band.className = 'rubber';
    let active = false;
    const move = (e: PointerEvent) => {
      const x = e.clientX - br.left, y = e.clientY - br.top;
      if (!active && Math.hypot(x - sx, y - sy) < 4) return;
      if (!active) { active = true; board.appendChild(band); }
      Object.assign(band.style, { left: `${Math.min(sx, x)}px`, top: `${Math.min(sy, y)}px`, width: `${Math.abs(x - sx)}px`, height: `${Math.abs(y - sy)}px` });
    };
    const end = (e: PointerEvent) => {
      band.remove();
      const next = new Set(additive ? selected.value : []);
      if (active) {
        const x = e.clientX - br.left, y = e.clientY - br.top;
        const x1 = Math.min(sx, x), y1 = Math.min(sy, y), x2 = Math.max(sx, x), y2 = Math.max(sy, y);
        for (const { key, el } of itemEls) {
          if (el.offsetLeft < x2 && el.offsetLeft + el.offsetWidth > x1 && el.offsetTop < y2 && el.offsetTop + el.offsetHeight > y1) next.add(key);
        }
      }
      selected.value = next;
      markSelection();
    };
    startDrag(ev, board, { move, end, cancel: () => band.remove() });
  });

  items.forEach((it, i) => {
    const el = els[i];
    el.classList.toggle('sel', selected.value.has(it.key));
    const def = pluginFor(it.tag);
    const bar = document.createElement('div');
    bar.className = 'bi-bar';
    const grip = document.createElement('span');
    grip.className = 'bi-grip';
    grip.textContent = '⠿';
    // As text: title and ID come from the docs and could contain HTML
    const name = document.createElement('span');
    name.className = 'bi-name';
    name.textContent = `${def ? def.title : `<${it.tag}>`}${it.id ? ` · ${it.id}` : ''}`;
    bar.append(grip, name);
    const edit = document.createElement('button');
    edit.append(iconEl('pencil', 14));
    edit.title = t('diagramEditor.boardEditTitle');
    edit.onclick = (e) => { e.stopPropagation(); openItem(i); };
    const del = document.createElement('button');
    del.append(iconEl('x', 14));
    del.title = t('diagramEditor.remove');
    del.onclick = (e) => { e.stopPropagation(); removeItem(i); };
    bar.append(edit, del);
    const rs = document.createElement('div');
    rs.className = 'bi-resize';
    el.append(bar, rs);
    el.addEventListener('dblclick', () => openItem(i));
    el.addEventListener('pointerdown', (ev) => {
      if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
        const next = new Set(selected.value);
        if (next.has(it.key)) next.delete(it.key); else next.add(it.key);
        selected.value = next;
      } else if (!selected.value.has(it.key)) {
        selected.value = new Set([it.key]);
      }
      markSelection();
    }, true);
    drag(bar, el, 'move', relayout);
    drag(rs, el, 'resize', relayout);
  });
}

function drag(handle: HTMLElement, el: HTMLElement, mode: 'move' | 'resize', _relayout: () => void) {
  handle.addEventListener('pointerdown', (ev) => {
    if ((ev.target as HTMLElement).tagName === 'BUTTON') return;
    if (mode === 'move' && (ev.shiftKey || ev.ctrlKey || ev.metaKey)) return; // only select
    ev.preventDefault();
    ev.stopPropagation();
    const sx = ev.clientX, sy = ev.clientY;
    const key = el.dataset.key!;
    // Moving moves all selected elements if this one is among them
    const group = mode === 'move' && selected.value.has(key) ? itemEls.filter((x) => selected.value.has(x.key)).map((x) => x.el) : [el];
    const starts = group.map((g) => ({ g, x: g.offsetLeft, y: g.offsetTop }));
    const ow = el.offsetWidth, oh = el.offsetHeight;
    // Bounding box of the moved elements and the boxes of the others, for the alignment guides
    const x0 = Math.min(...starts.map((s) => s.x)), y0 = Math.min(...starts.map((s) => s.y));
    const gw = Math.max(...group.map((g) => g.offsetLeft + g.offsetWidth)) - x0, gh = Math.max(...group.map((g) => g.offsetTop + g.offsetHeight)) - y0;
    const others = itemEls.filter((x) => !group.includes(x.el)).map(({ el: o }) => ({ x: o.offsetLeft, y: o.offsetTop, w: o.offsetWidth, h: o.offsetHeight }));
    const guides = [document.createElement('div'), document.createElement('div')];
    guides[0].className = 'guide gx'; guides[1].className = 'guide gy';
    let moved = false;
    const snap = (v: number) => Math.round(v / 8) * 8;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      if (mode === 'move') {
        // An edge or centre near a neighbour's snaps to it and shows a guide; otherwise the 8 px grid applies
        const n = snapToNeighbours({ x: x0 + dx, y: y0 + dy, w: gw, h: gh }, others);
        const ddx = Math.max(-x0, n.x === undefined ? snap(dx) : dx + n.dx), ddy = Math.max(-y0, n.y === undefined ? snap(dy) : dy + n.dy);
        for (const st of starts) { st.g.classList.add('dragging'); st.g.style.left = `${st.x + ddx}px`; st.g.style.top = `${st.y + ddy}px`; }
        if (n.x === undefined) guides[0].remove(); else { guides[0].style.left = `${n.x}px`; boardEl?.append(guides[0]); }
        if (n.y === undefined) guides[1].remove(); else { guides[1].style.top = `${n.y}px`; boardEl?.append(guides[1]); }
      } else {
        el.classList.add('dragging');
        el.style.width = `${Math.max(80, snap(ow + dx))}px`; el.style.height = `${Math.max(40, snap(oh + dy))}px`;
      }
    };
    const finish = () => {
      group.forEach((g) => g.classList.remove('dragging'));
      el.classList.remove('dragging');
      guides.forEach((g) => g.remove());
    };
    startDrag(ev, handle, {
      move,
      end: () => { finish(); if (moved) saveAll(mode === 'resize' ? el : null); },
      // Cancelled: the tiles go back to their saved places and sizes
      cancel: () => { finish(); if (moved) render(); },
    });
  });
  void _relayout;
}

function nudge(dx: number, dy: number) {
  const els = itemEls.filter((x) => selected.value.has(x.key));
  if (!els.length) return;
  for (const { el } of els) {
    el.style.left = `${Math.max(0, el.offsetLeft + dx)}px`;
    el.style.top = `${Math.max(0, el.offsetTop + dy)}px`;
  }
  saveAll(null);
}

function removeSelected() {
  const items = boardItems(p.raw.value);
  const idx = items.map((it, i) => (selected.value.has(it.key) ? i : -1)).filter((i) => i >= 0).reverse();
  let raw = p.raw.value;
  const pos = { ...(p.positions.value ?? {}) };
  for (const i of idx) {
    const it = items[i];
    let s0 = it.start, e0 = it.end;
    while (s0 > 0 && raw[s0 - 1] === ' ') s0--;
    if (raw[e0] === '\n') e0++;
    raw = raw.slice(0, s0) + raw.slice(e0);
    if (it.id) delete pos[it.id];
  }
  p.setRaw(raw);
  if (p.positions.value) p.savePositions(pos);
  selected.value = new Set();
}

// ---------------------------------------------------------------------------------------------
// Keyboard (definitions and shortcuts: core/commandDefs.ts)

const hasSel = () => selected.value.size > 0;
let anchorKey: string | undefined;

const selectDir = arrowSelect({
  boxes: () => itemEls.map(({ key, el }) => {
    const r = el.getBoundingClientRect();
    return { id: key, x: r.left, y: r.top, w: r.width, h: r.height };
  }),
  from: () => (anchorKey && selected.value.has(anchorKey) ? anchorKey : [...selected.value].pop()),
  select: (id, extend) => {
    selected.value = extend ? new Set([...selected.value, id]) : new Set([id]);
    anchorKey = id;
    markSelection();
  },
  element: (id) => itemEls.find((x) => x.key === id)?.el,
});

const nudgeBy = (dx: number, dy: number) => ({
  run: (e?: unknown) => { const f = (e as KeyboardEvent | undefined)?.shiftKey ? 4 : 1; nudge(dx * f, dy * f); },
  enabled: hasSel,
});

// --- Selection ↔ source ------------------------------------------------------------------------
const source = ref<InstanceType<typeof SourcePane> | null>(null);
const lineAt = (raw: string, off: number) => raw.slice(0, off).split('\n').length - 1;
const selLines = computed(() => {
  const raw = p.raw.value;
  return boardItems(raw).filter((it) => selected.value.has(it.key)).map((it) => lineAt(raw, it.start));
});
function onSourceCursor(line: number) {
  const raw = p.raw.value;
  const lines = raw.split('\n');
  const off = lines.slice(0, line).reduce((n, l) => n + l.length + 1, 0);
  const it = boardItems(raw).find((x) => x.start <= off + (lines[line]?.length ?? 0) && off <= x.end);
  if (it && !(selected.value.size === 1 && selected.value.has(it.key))) {
    selected.value = new Set([it.key]);
    anchorKey = it.key;
    markSelection();
  }
}

useCommands({
  'board.selectAll': () => { selected.value = new Set(itemEls.map((x) => x.key)); markSelection(); },
  'board.deselect': { run: () => { selected.value = new Set(); markSelection(); }, enabled: hasSel },
  'board.delete': { run: () => removeSelected(), enabled: hasSel },
  'board.selectLeft': (e) => selectDir('left', e),
  'board.selectRight': (e) => selectDir('right', e),
  'board.selectUp': (e) => selectDir('up', e),
  'board.selectDown': (e) => selectDir('down', e),
  'board.moveLeft': nudgeBy(-8, 0),
  'board.moveRight': nudgeBy(8, 0),
  'board.moveUp': nudgeBy(0, -8),
  'board.moveDown': nudgeBy(0, 8),
  'board.enter': {
    run: () => { const k = [...selected.value][0]; openItem(boardItems(p.raw.value).findIndex((it) => it.key === k)); },
    enabled: () => selected.value.size === 1,
  },
  'board.toSource': () => source.value?.toggle(selLines.value[0] ?? 0),
});

/** Pins all elements at their current place (adds missing ids). */
function saveAll(resized: HTMLElement | null) {
  if (!p.canPlace()) { render(); return; }
  const els = Array.from(boardEl?.querySelectorAll<HTMLElement>(':scope > .board-item') ?? []);
  const geo = els.map((el) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el === resized || el.style.height ? el.offsetHeight : undefined }));
  // add missing ids (from the back, so the offsets stay correct)
  let raw = p.raw.value;
  const items = boardItems(raw);
  const used = new Set(items.map((i) => i.id).filter(Boolean));
  let n = 1;
  const ids: string[] = items.map((it) => it.id ?? '');
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i].id) continue;
    while (used.has(`e${n}`)) n++;
    const id = `e${n++}`;
    used.add(id);
    ids[i] = id;
    const open = readOpenTag(raw, items[i].start)!;
    raw = raw.slice(0, items[i].start) + buildOpenTag(open.name, [{ name: 'id', value: id }, ...open.attrs]) + raw.slice(open.end);
  }
  p.setRaw(raw);
  const pos: Positions = {};
  ids.forEach((id, i) => { const g = geo[i]; if (g) pos[id] = { x: g.x, y: g.y, w: g.w, ...(g.h ? { h: g.h } : {}) }; });
  p.savePositions(pos);
}

function openItem(i: number) {
  const it = boardItems(p.raw.value)[i];
  if (!it) return;
  const abs = innerStart() + it.start;
  if (pluginFor(it.tag)) pushPlugin(p.ref.file, abs);
  else pushFragment(p.ref.file, abs, innerStart() + it.end, `${t('diagramEditor.boardHtmlBlock')}${it.id ? ` (${it.id})` : ''}`);
}

function removeItem(i: number) {
  const raw = p.raw.value;
  const it = boardItems(raw)[i];
  if (!it) return;
  let s = it.start, e = it.end;
  while (s > 0 && raw[s - 1] === ' ') s--;
  if (raw[e] === '\n') e++;
  p.setRaw(raw.slice(0, s) + raw.slice(e));
  if (it.id && p.positions.value?.[it.id]) { const { [it.id]: _, ...rest } = p.positions.value; void _; p.savePositions(rest); }
}

function add(template: string) {
  const raw = p.raw.value;
  const items = boardItems(raw);
  const used = new Set(items.map((i) => i.id));
  let n = 1;
  while (used.has(`e${n}`)) n++;
  const id = `e${n}`;
  const withId = template.replace(/^<([\w-]+)/, `<$1 id="${id}"`);
  const ind = (/\n([ \t]+)\S/.exec(raw)?.[1]) ?? '  ';
  const block = withId.split('\n').map((l) => ind + l).join('\n');
  const trimmed = raw.replace(/\s*$/, '');
  p.setRaw(`${trimmed}\n${block}\n`);
  // place below all others
  const bottom = Math.max(16, ...Array.from(boardEl?.querySelectorAll<HTMLElement>(':scope > .board-item') ?? []).map((el) => el.offsetTop + el.offsetHeight + 16));
  setTimeout(() => {
    const cur = { ...(p.positions.value ?? {}) };
    // Shown shifted by the margin (topmost element at the top); saved without this shift
    const nx = Number(boardEl?.dataset.normX ?? 0), ny = Number(boardEl?.dataset.normY ?? 0);
    if (Object.keys(cur).length) { cur[id] = { x: 16 - nx, y: bottom - ny, w: BOARD_DEFAULT_W }; p.savePositions(cur); }
  }, 50);
  selected.value = new Set([id]);
}

/** Free HTML block for the palette, in the document language because it is written into the documentation. */
function htmlBlock(): string {
  const lang = docLang();
  return `<div class="block">
  <h3>${translate(lang, 'diagramEditor.docHtmlBlockHeading')}</h3>
  <p>${translate(lang, 'diagramEditor.docHtmlBlockText')}</p>
</div>`;
}

watch([() => p.raw.value, () => p.positions.value, () => p.attrMap.value.height], () => render());

onMounted(() => {
  const host = document.createElement('div');
  canvas.value!.appendChild(host);
  sr = host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync((p.def.value.css ?? '') + EDIT_CSS);
  sr.adoptedStyleSheets = [docSheet, sheet];
  render();
});

const EDIT_CSS = `
:host { display: block; padding: 12px; container-type: normal; }
.board { min-width: 900px; user-select: none; background-image: radial-gradient(var(--doc-border) 1px, transparent 1px); background-size: 16px 16px; }
.board-item { outline: 1px dashed transparent; border-radius: var(--doc-radius); }
.board-item:hover, .board-item.sel { outline-color: var(--doc-primary); }
.board-item.dragging { opacity: .85; z-index: 10; box-shadow: 0 10px 30px rgba(0,0,0,.2); }
.bi-bar { position: absolute; left: 0; right: 0; top: -26px; height: 24px; display: none; align-items: center; gap: 4px;
  background: var(--doc-primary-fill); color: var(--doc-primary-ink); border-radius: var(--doc-radius-s); padding: 0 4px 0 6px; font: 12px var(--doc-font); cursor: grab; z-index: 30; }
.board-item:hover .bi-bar, .board-item.sel .bi-bar { display: flex; }
.bi-name { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.bi-bar button { border: 0; background: color-mix(in srgb, var(--doc-primary-ink) 20%, transparent); color: inherit; border-radius: var(--doc-radius-s); cursor: pointer; font-size: 12px; padding: 0 6px; height: 18px; }
.bi-resize { position: absolute; right: -6px; bottom: -6px; width: 14px; height: 14px; border-radius: var(--doc-radius-s); background: var(--doc-primary); cursor: nwse-resize; display: none; z-index: 30; }
.board-item:hover .bi-resize, .board-item.sel .bi-resize { display: block; }
/* A finger drags the bar and the corner instead of scrolling; both are large enough for it */
.bi-bar, .bi-resize { touch-action: none; }
@media (pointer: coarse) {
  .bi-bar { top: -38px; height: 36px; }
  .bi-bar button { height: 28px; padding: 0 10px; }
  .bi-resize { width: 24px; height: 24px; right: -12px; bottom: -12px; }
}
.block { background: var(--doc-bg); border: 1px solid var(--doc-border); border-radius: var(--doc-radius); padding: 12px 16px; height: 100%; box-sizing: border-box; }
.block > :first-child { margin-top: 0; }
.guide { position: absolute; z-index: 40; pointer-events: none; background: var(--doc-primary); }
.guide.gx { top: 0; bottom: 0; width: 1px; }
.guide.gy { left: 0; right: 0; height: 1px; }
.rubber { position: absolute; border: 1.5px solid var(--doc-primary); background: color-mix(in srgb, var(--doc-primary) 10%, transparent); border-radius: 6px; z-index: 40; pointer-events: none; }
`;
</script>

<template>
  <div class="be sd-ed" :class="{ 'has-sel': adding }" data-scope="editor.board">
    <div class="toolbar">
      <button class="btn primary narrow-only" :aria-expanded="adding" @click="adding = !adding"><Icon name="plus" :size="15" />{{ t('diagramEditor.boardAdd') }}</button>
      <span class="hint">{{ t('diagramEditor.boardHint') }}</span>
    </div>
    <div class="work body">
      <nav class="palette sheet" :aria-label="t('diagramEditor.boardAdd')">
        <button class="icon-btn sheet-close" :title="t('common.close')" @click="adding = false"><Icon name="x" :size="16" /></button>
        <input v-model="filter" type="search" :placeholder="t('diagramEditor.boardSearch')" :aria-label="t('diagramEditor.boardSearch')" />
        <template v-for="g in palette" :key="g.key">
          <div class="group">{{ g.label }}</div>
          <button v-for="e in g.list" :key="e.key" class="item" @click="add(e.template()); adding = false"><Icon :name="e.icon" />{{ e.title }}</button>
        </template>
        <p v-if="!palette.length" class="hint">{{ t('ui.paletteNothingFound') }}</p>
      </nav>
      <div ref="canvas" class="canvas" tabindex="-1" data-focus-default />
      <JumpHint :canvas="canvas" selector=".board-item.sel" cmd="board.toSource" />
    </div>
    <SourcePane ref="source" to-source="board.toSource" :value="p.raw.value" :checks="p.checks.value" lang="html" :highlight="selLines" @change="p.setRaw" @cursor="onSourceCursor" />
  </div>
</template>

<style scoped>
.be { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.work { flex: 1; display: flex; min-height: 0; }
.canvas { flex: 1; overflow: auto; padding-top: 24px; background: var(--doc-bg); }
.palette { width: 200px; flex: none; overflow: auto; padding: 8px; background: var(--ui-side); display: flex; flex-direction: column; gap: 1px; }
.palette input { width: 100%; box-sizing: border-box; margin-bottom: 4px; }
.group { padding: 10px 8px 4px; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--ui-muted); }
.item { display: flex; gap: 8px; align-items: center; padding: 5px 8px; border: 0; border-radius: var(--ui-r-m); background: none; color: inherit; font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.item:hover, .item:focus-visible { background: var(--ui-hover); }
.item .sd-icon { flex: none; color: var(--ui-muted); }
/* Phone: the palette is a sheet across the whole width, with entries large enough for a finger */
@container sd-ed (max-width: 640px) { .palette { width: auto; } .palette .item { padding: 10px 8px; } }
</style>
