<script setup lang="ts">
import Icon from '../ui/Icon.vue';
// Shared graph editor for all graph plugins (C4, classes, flow).
import { onMounted, ref, computed, watch, nextTick } from 'vue';
import { usePluginEntry } from './usePluginEntry';
import { usePointerDrag } from '../composables/usePointerDrag';
import { useEventListener } from '../composables/useEventListener';
import { arrowSelect } from './arrowSelect';
import { uniqueName } from '../core/uniqueName';
import { graphPlugins } from '../plugins';
import { parseGraph, nodePart, isRef, isTeam, teamsOf } from '../plugins/graph/model';
import { drawGraph } from '../plugins/graph/draw';
import type { Selection } from '../plugins/graph/drawTypes';
import * as G from '../plugins/graph/edit';
import { isStepOnly } from '../plugins/graph/steps';
import { mount, docSheet, dedentMap, applyFileCss } from '../core/render';
import { getCached, state } from '../core/store';
import { rawFor } from '../core/linkCheck';
import { ext } from '../core/paths';
import { pushFragment, type Entry } from '../ui/nav';
import SourcePane from './SourcePane.vue';
import JumpHint from './JumpHint.vue';
import CmdButton from '../ui/CmdButton.vue';
import Kbd from '../ui/Kbd.vue';
import { useCommands, openPicker, showNotice } from '../core/commands';
import { boxesOf } from '../core/spatial';
import { arrange, type Arrange } from '../core/snap';
import { takePendingNode } from './searchMarks';
import { t, translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';

const props = defineProps<{ entry: Entry }>();
const p = usePluginEntry(props.entry);
const pluginVersion = ref(0);
const startDrag = usePointerDrag();
const bumpPlugins = () => { pluginVersion.value++; };
useEventListener(window, 'sd-plugins-changed', bumpPlugins);
const gdef = computed(() => { void pluginVersion.value; return graphPlugins.get(p.def.value.name)!; });
const dialect = computed(() => gdef.value.dialect);
const model = computed(() => parseGraph(p.raw.value, dialect.value));

const canvas = ref<HTMLElement | null>(null);
const sel = ref<Selection>(null);          // edge or group
const nodesSel = ref<string[]>([]);        // selected nodes (one or more)
function selectNodes(ids: string[]) { sel.value = null; nodesSel.value = ids; }
let sr: ShadowRoot | null = null;

// Panel fields (local, so typing stays smooth)
const fName = ref('');
const fDesc = ref('');
const fMembers = ref('');
const fLabel = ref('');
const fFreeTags = ref('');
const fTeam = ref('');       // names without the @, comma-separated
const fTeamPage = ref('');
const fLink = ref('');

const selNode = computed(() => (nodesSel.value.length === 1 ? model.value.nodes.get(nodesSel.value[0]) ?? null : null));
const selEdge = computed(() => (sel.value?.kind === 'edge' ? model.value.edges.find((e) => e.line === (sel.value as { line: number }).line) ?? null : null));
const selGroup = computed(() => (sel.value?.kind === 'group' ? model.value.groups.get(sel.value.id) ?? null : null));
const selPart = computed(() => (selNode.value ? nodePart(model.value, selNode.value.id) : undefined));

/** The one team named at the selected element or group: its page can be set. */
const selTeam = computed(() => {
  const teams = (selNode.value ?? selGroup.value)?.tags.filter(isTeam) ?? [];
  return teams.length === 1 ? teams[0] : undefined;
});
/** Team the selected element or group has from the group around it, shown while it names none itself. */
const groupTeam = computed(() => {
  const x = selNode.value ?? (selGroup.value && { tags: [], group: selGroup.value.parent });
  return x ? teamsOf(model.value, { tags: [], group: x.group }).map((team) => team.slice(1)).join(', ') : '';
});
const knownTeams = computed(() => [...new Set([...model.value.teams.keys(), ...[...model.value.nodes.values(), ...model.value.groups.values()].flatMap((x) => x.tags.filter(isTeam))])].map((team) => team.slice(1)));
/** Pages and visuals as link targets, as they are written in this file. */
const pages = computed(() => state.files.filter((f) => f.type === 'file' && ['.md', '.viz'].includes(ext(f.path)) && f.path !== p.ref.file).map((f) => rawFor(p.ref.file, f.path)));

watch([sel, nodesSel], () => {
  const n = selNode.value, e = selEdge.value, g = selGroup.value;
  fName.value = n?.label ?? g?.id ?? '';
  fDesc.value = n?.desc ?? '';
  fMembers.value = n?.members.join('\n') ?? '';
  fLabel.value = e?.label ?? '';
  const known = new Set(gdef.value.tagOptions.map((o) => o.tag));
  fFreeTags.value = (n?.tags ?? e?.tags ?? []).filter((tag) => !known.has(tag) && !(n && isTeam(tag))).join(', ');
  fTeam.value = (n ?? g)?.tags.filter(isTeam).map((team) => team.slice(1)).join(', ') ?? '';
  fTeamPage.value = model.value.teams.get(selTeam.value ?? '')?.link ?? '';
  fLink.value = (n ?? g)?.link ?? '';
}, { immediate: true });

// If the element no longer exists after a change → clear the selection
watch(model, (m) => {
  if (nodesSel.value.some((id) => !m.nodes.has(id))) nodesSel.value = nodesSel.value.filter((id) => m.nodes.has(id));
  if (sel.value?.kind === 'edge' && !m.edges.some((e) => e.line === (sel.value as { line: number }).line)) sel.value = null;
});

async function redraw() {
  if (!sr) return;
  const file = p.ref.file;
  applyFileCss(sr, getCached(file) ?? '');
  const innerStart = p.el.value?.innerStart ?? -1;
  await drawGraph(sr, model.value, gdef.value.style(p.attrMap.value), {
    positions: p.positions.value,
    renderPart: (c, html, off) => {
      const d = dedentMap(html);
      mount(c, d.text, { file, base: innerStart + off, map: (x) => innerStart + off + d.map(x), depth: 1, editable: false });
    },
    interaction: {
      selected: sel.value,
      selectedNodes: nodesSel.value,
      onSelect: (s) => {
        if (s?.kind === 'node') selectNodes([s.id]);
        else { sel.value = s; nodesSel.value = []; }
      },
      onSelectNodes: (ids, additive) => {
        if (!additive) return selectNodes(ids);
        const cur = new Set(nodesSel.value);
        if (ids.length === 1 && cur.has(ids[0])) cur.delete(ids[0]);
        else ids.forEach((i) => cur.add(i));
        selectNodes([...cur]);
      },
      onMove,
      onLane: (moves) => p.setRaw(Object.entries(moves).reduce((r, [id, lane]) => G.moveToGroup(r, dialect.value, id, lane), p.raw.value)),
      onConnect: connectNodes,
      onAddAt: (pos, group, from) => addNode({ pos, group, from }),
      onReconnect: (line, end, id) => p.setRaw(G.setEdge(p.raw.value, dialect.value, line, { [end]: id })),
      onEditNode: (id) => { selectNodes([id]); editName(); },
      onEditEdge: (line) => { nodesSel.value = []; sel.value = { kind: 'edge', line }; editName(); },
    },
  }).catch((e) => console.error(e));
  updateMap();
}

function onMove(moves: Record<string, { x: number; y: number }>) {
  p.savePositions({ ...(p.positions.value ?? {}), ...moves });
}

watch([model, () => p.positions.value, sel, nodesSel, () => p.attrMap.value.direction, gdef], () => {
  if (sr) { const sheet = new CSSStyleSheet(); sheet.replaceSync((gdef.value.css ?? '') + ':host{display:block;padding:12px;}'); sr.adoptedStyleSheets = [docSheet, sheet]; }
  redraw();
});

onMounted(() => {
  const host = document.createElement('div');
  canvas.value!.appendChild(host);
  sr = host.attachShadow({ mode: 'open' });
  // Natural width of the diagram (not of the canvas), so zoom and scroll area fit it
  host.style.width = 'max-content';
  host.style.transformOrigin = '0 0';
  zoomHost = host;
  const ro = new ResizeObserver(applyZoom);
  ro.observe(host);
  ro.observe(canvas.value!);
  applyZoom();
  const sheet = new CSSStyleSheet();
  sheet.replaceSync((gdef.value.css ?? '') + ':host{display:block;padding:12px;}');
  sr.adoptedStyleSheets = [docSheet, sheet];
  // Search hit: select the element that was found
  if (props.entry.kind === 'plugin') {
    const hit = takePendingNode(props.entry.ref.file, props.entry.ref.start);
    const m = model.value;
    if (hit?.kind === 'node' && m.nodes.has(hit.id)) selectNodes([hit.id]);
    else if (hit?.kind === 'group' && m.groups.has(hit.id)) { nodesSel.value = []; sel.value = { kind: 'group', id: hit.id }; }
    else if (hit?.kind === 'edge' && m.edges.some((e) => e.line === hit.line)) { nodesSel.value = []; sel.value = { kind: 'edge', line: hit.line }; }
  }
  redraw();
});

// ---------------------------------------------------------------------------------------------
// Zoom and pan. The diagram keeps its layout size and is only scaled (transform); draw.ts divides pointer
// coordinates by that scale. The zoom of each diagram lasts for the session of the tab.

const zoomKey = `sd-graph-zoom:${p.ref.file}#${p.layoutKey.value}`;
const zoom = ref(Number(sessionStorage.getItem(zoomKey)) || 1);
let zoomHost: HTMLElement | null = null;

function applyZoom() {
  const h = zoomHost, z = zoom.value;
  if (!h) return;
  h.style.transform = z === 1 ? '' : `scale(${z})`;
  // transform does not change the layout size: give back (or add) the difference, so the scroll area fits
  h.style.marginRight = `${h.offsetWidth * (z - 1)}px`;
  h.style.marginBottom = `${h.offsetHeight * (z - 1)}px`;
  updateMap();
}

/** Sets the zoom; the point under `at` (screen coordinates, default: the middle of the canvas) stays in place. */
function setZoom(z: number, at?: { clientX: number; clientY: number }) {
  const c = canvas.value!, r = c.getBoundingClientRect(), old = zoom.value;
  const ax = at ? at.clientX - r.left : c.clientWidth / 2, ay = at ? at.clientY - r.top : c.clientHeight / 2;
  zoom.value = Math.min(3, Math.max(0.2, z));
  applyZoom();
  c.scrollLeft = (c.scrollLeft + ax) * zoom.value / old - ax;
  c.scrollTop = (c.scrollTop + ay) * zoom.value / old - ay;
  sessionStorage.setItem(zoomKey, String(zoom.value));
}

/** The whole diagram in view, at most at natural size. */
function zoomFit() {
  const c = canvas.value!, h = zoomHost!;
  setZoom(Math.min(c.clientWidth / h.offsetWidth, c.clientHeight / h.offsetHeight, 1));
  c.scrollTo(0, 0);
}

// Ctrl + wheel, and the pinch on a trackpad (arrives as wheel with ctrlKey)
function onWheel(e: WheelEvent) {
  if (!e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  setZoom(zoom.value * Math.exp(-e.deltaY / 500), e);
}

// Pan: drag with the middle button, or with the left one while Space is held (command graph.pan)
let spaceDown = false;
const panning = ref(false);
const spaceUp = (e: KeyboardEvent) => { if (e.code === 'Space') spaceDown = false; };
useEventListener(window, 'keyup', spaceUp);

function onPanStart(e: PointerEvent) {
  if (e.button !== 1 && !(e.button === 0 && spaceDown)) return;
  e.preventDefault();
  e.stopPropagation();
  const c = canvas.value!;
  let x = e.clientX, y = e.clientY;
  panning.value = true;
  const stop = () => { panning.value = false; };
  startDrag(e, c, {
    move: (m) => { c.scrollLeft -= m.clientX - x; c.scrollTop -= m.clientY - y; x = m.clientX; y = m.clientY; },
    end: stop,
    cancel: stop,
  });
}

/**
 * The canvas around the drawing (below a short diagram, beside a narrow one) is empty area of the drawing too: a press
 * there starts the selection rectangle, a double-click adds an element. The event is handed on to the drawing.
 */
function onFreeCanvas(e: MouseEvent) {
  // the first entry of the path: events from inside the drawing arrive with the host as target
  const t = e.composedPath()[0];
  if (!e.isTrusted || e.defaultPrevented || (t !== canvas.value && t !== zoomHost)) return;
  sr?.querySelector('.sd-graph')?.dispatchEvent(new (e.constructor as typeof MouseEvent)(e.type, e));
}

// Two fingers on the canvas zoom and move the view (one finger scrolls, as everywhere). The touch events are not
// passive, so the browser does not zoom the whole page.
let pinch: { d: number; z: number; x: number; y: number } | null = null;
function onPinch(e: TouchEvent) {
  if (e.touches.length !== 2) { pinch = null; return; }
  e.preventDefault();
  const [a, b] = [e.touches[0], e.touches[1]];
  const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x = (a.clientX + b.clientX) / 2, y = (a.clientY + b.clientY) / 2;
  if (!pinch) { pinch = { d, z: zoom.value, x, y }; return; }
  const c = canvas.value!;
  c.scrollLeft -= x - pinch.x;
  c.scrollTop -= y - pinch.y;
  setZoom(pinch.z * d / pinch.d, { clientX: x, clientY: y });
  pinch.x = x;
  pinch.y = y;
}

// Overview map: once the (zoomed) diagram is larger than the canvas, a small map in the corner shows the boxes of the
// elements and the visible part as a frame. A click or drag on the map moves the view there.
const MAP_SIZE = 160;
type Box = { x: number; y: number; w: number; h: number };
const map = ref<{ k: number; w: number; h: number; boxes: Box[]; view: Box } | null>(null);

function updateMap() {
  const c = canvas.value;
  if (!c || !sr || (c.scrollWidth <= c.clientWidth && c.scrollHeight <= c.clientHeight)) { map.value = null; return; }
  // positions in the scroll area of the canvas
  const b = c.getBoundingClientRect(), ox = c.scrollLeft - b.left, oy = c.scrollTop - b.top;
  map.value = {
    k: MAP_SIZE / Math.max(c.scrollWidth, c.scrollHeight), w: c.scrollWidth, h: c.scrollHeight,
    boxes: [...sr.querySelectorAll('.sd-node[data-id]')].map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + ox, y: r.top + oy, w: r.width, h: r.height };
    }),
    view: { x: c.scrollLeft, y: c.scrollTop, w: c.clientWidth, h: c.clientHeight },
  };
}

/** Centers the view on the point of the map under the pointer. */
function mapTo(e: PointerEvent) {
  const c = canvas.value!, m = e.currentTarget as SVGSVGElement, r = m.getBoundingClientRect(), k = map.value!.k;
  if (e.type === 'pointerdown') m.setPointerCapture(e.pointerId);
  else if (!(e.buttons & 1)) return;
  c.scrollLeft = (e.clientX - r.left) / k - c.clientWidth / 2;
  c.scrollTop = (e.clientY - r.top) / k - c.clientHeight / 2;
}

// ---------------------------------------------------------------------------------------------
// Actions

/** Name for a new element: `base`, numbered if an element or group has it already. */
function newNodeName(base: string) {
  return uniqueName(base, (n) => model.value.nodes.has(n) || model.value.groups.has(n));
}

/**
 * New element; if one is selected, the new one is connected to it. Afterwards the cursor is in the name.
 * `at`: double-click on the canvas or a handle dropped there (connected to `from`), pinned there.
 */
function addNode(at?: { pos: { x: number; y: number }; group: string | undefined; from?: string }) {
  const id = newNodeName(translate(docLang(), 'diagramEditor.docNewElement'));
  const from = at?.from ?? selNode.value?.id;
  const group = at ? at.group : selGroup.value?.id ?? selNode.value?.group;
  let raw = G.addNode(p.raw.value, dialect.value, id, group);
  if (from) raw = G.addEdge(raw, dialect.value, from, id, gdef.value.defaultArrow, gdef.value.newEdgeLabel(model.value, from));
  p.setRaw(raw);
  if (at) p.savePositions({ ...(p.positions.value ?? {}), [id]: at.pos });
  nextTick(() => { selectNodes([id]); editName(); });
}

const copySel = () => G.copyLines(p.raw.value, dialect.value, nodesSel.value);

/**
 * Pastes shorthand into the selected group or the one of the selection and selects what was added. An element pasted as a
 * copy of one shown here stands offset next to it.
 */
function paste(text: string) {
  const gs = new Set(nodesSel.value.map((id) => model.value.nodes.get(id)?.group));
  const r = G.pasteLines(p.raw.value, dialect.value, text, selGroup.value?.id ?? (gs.size === 1 ? [...gs][0] : undefined));
  if (!r.ids.size) return;
  const pos: Record<string, { x: number; y: number }> = {};
  for (const [from, id] of r.ids) { const at = shownPos(from); if (at) pos[id] = { x: at.x + 24, y: at.y + 24 }; }
  p.setRaw(r.raw);
  if (Object.keys(pos).length) p.savePositions({ ...(p.positions.value ?? {}), ...pos });
  nextTick(() => selectNodes([...r.ids.values()]));
}

function renameSel() {
  const n = fName.value.trim();
  const old = selNode.value?.id ?? selGroup.value?.id;
  if (!old || !n || n === old) return;
  // Element with an ID: only the displayed name changes
  if (selNode.value && isRef(old)) {
    if (n !== selNode.value.label) p.setRaw(G.setLabel(p.raw.value, dialect.value, old, n));
    return;
  }
  if (model.value.nodes.has(n) || model.value.groups.has(n)) {
    state.error = t(model.value.groups.has(n) ? 'diagramEditor.graphNameTakenGroup' : 'diagramEditor.graphNameTaken', { name: n });
    fName.value = old;
    return;
  }
  p.setRaw(G.renameNode(p.raw.value, dialect.value, old, n));
  const pos = p.positions.value;
  if (pos?.[old]) { const { [old]: v, ...rest } = pos; p.savePositions({ ...rest, [n]: v }); }
  if (selGroup.value) sel.value = { kind: 'group', id: n };
  else selectNodes([n]);
}

function saveDesc() {
  if (!selNode.value || fDesc.value === selNode.value.desc) return;
  p.setRaw(G.setNode(p.raw.value, dialect.value, selNode.value.id, { desc: fDesc.value.trim() }));
}

function saveMembers() {
  if (!selNode.value) return;
  p.setRaw(G.setMembers(p.raw.value, dialect.value, selNode.value.id, fMembers.value.split('\n')));
}

function toggleTag(tag: string) {
  const n = selNode.value;
  if (!n) return;
  const tags = n.tags.includes(tag) ? n.tags.filter((x) => x !== tag) : [...n.tags, tag];
  p.setRaw(G.setNode(p.raw.value, dialect.value, n.id, { tags }));
}

function saveFreeTags() {
  const known = new Set(gdef.value.tagOptions.map((o) => o.tag));
  const free = fFreeTags.value.split(',').map((x) => x.trim()).filter(Boolean);
  if (selNode.value) {
    const tags = [...selNode.value.tags.filter((x) => known.has(x) || isTeam(x)), ...free];
    if (tags.join() !== selNode.value.tags.join()) p.setRaw(G.setNode(p.raw.value, dialect.value, selNode.value.id, { tags }));
  } else if (selEdge.value) {
    if (free.join() !== selEdge.value.tags.join()) p.setRaw(G.setEdge(p.raw.value, dialect.value, selEdge.value.line, { tags: free }));
  }
}

function saveTeam() {
  const x = selNode.value ?? selGroup.value;
  if (!x) return;
  const teams = fTeam.value.split(',').map((s) => s.trim().replace(/^@\s*/, '').replace(/[[\]]/g, '')).filter(Boolean);
  fTeam.value = teams.join(', ');
  const tags = [...x.tags.filter((tag) => !isTeam(tag)), ...teams.map((team) => `@${team}`)];
  if (tags.join() !== x.tags.join()) setSel({ tags });
  fTeamPage.value = model.value.teams.get(selTeam.value ?? '')?.link ?? '';
}

/** A link target as typed: characters that would end the Markdown link are encoded. */
const linkTarget = (s: string) => s.trim().replace(/[\s()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);

function saveTeamPage() {
  fTeamPage.value = linkTarget(fTeamPage.value);
  if (selTeam.value && fTeamPage.value !== (model.value.teams.get(selTeam.value)?.link ?? '')) p.setRaw(G.setTeamPage(p.raw.value, dialect.value, selTeam.value, fTeamPage.value));
}

function saveLink() {
  fLink.value = linkTarget(fLink.value);
  if (fLink.value !== ((selNode.value ?? selGroup.value)?.link ?? '')) setSel({ link: fLink.value });
}

/** Changes tags or link of the selected element or group. */
function setSel(change: { tags?: string[]; link?: string }) {
  if (selNode.value) p.setRaw(G.setNode(p.raw.value, dialect.value, selNode.value.id, change));
  else if (selGroup.value) p.setRaw(G.setGroup(p.raw.value, dialect.value, selGroup.value.id, change));
}

function deleteSel() {
  if (nodesSel.value.length) {
    let raw = p.raw.value;
    const pos = { ...(p.positions.value ?? {}) };
    let posChanged = false;
    for (const id of nodesSel.value) {
      raw = G.deleteNode(raw, dialect.value, id);
      if (pos[id]) { delete pos[id]; posChanged = true; }
    }
    p.setRaw(raw);
    if (posChanged) p.savePositions(pos);
    nodesSel.value = [];
  } else if (selEdge.value) {
    p.setRaw(G.deleteEdge(p.raw.value, selEdge.value.line));
  }
  sel.value = null;
}

/** Position of a drawn element as it is saved (shown shifted by the margin, saved without), and its size. */
function shownPos(id: string) {
  const el = sr?.querySelector<HTMLElement>(`.sd-node[data-id="${CSS.escape(id)}"]`);
  const g = el?.closest<HTMLElement>('.sd-graph');
  return el ? { x: el.offsetLeft - Number(g?.dataset.normX ?? 0), y: el.offsetTop - Number(g?.dataset.normY ?? 0), w: el.offsetWidth, h: el.offsetHeight } : undefined;
}

/** Moves the selected nodes by keyboard (pins them). */
function nudge(dx: number, dy: number) {
  const moves: Record<string, { x: number; y: number }> = {};
  for (const id of nodesSel.value) {
    const at = shownPos(id);
    if (at) moves[id] = { x: at.x + dx, y: at.y + dy };
  }
  if (Object.keys(moves).length) onMove(moves);
}

/** Aligns or distributes the selected nodes (pins them, one undo step). */
function arrangeSel(how: Arrange) {
  const moves = arrange(nodesSel.value.flatMap((id) => { const b = shownPos(id); return b ? [{ id, ...b }] : []; }), how);
  if (Object.keys(moves).length) onMove(moves);
}
const arrangeBy = (how: Arrange, min = 2) => ({ run: () => arrangeSel(how), enabled: () => nodesSel.value.length >= min });

function unpinSelected() {
  const pos = { ...(p.positions.value ?? {}) };
  nodesSel.value.forEach((id) => delete pos[id]);
  p.savePositions(pos);
}

// ---------------------------------------------------------------------------------------------
// Keyboard (definitions and shortcuts: core/commandDefs.ts)

const hasSel = () => nodesSel.value.length > 0;
/** Anything selected: on a narrow screen the properties then come up from below. */
const anySel = () => hasSel() || !!sel.value;

/** Starting point for arrow keys: the last selected element, for a connection its start. */
let edgeAnchor: string | undefined;
function anchor(): string | undefined {
  return nodesSel.value[nodesSel.value.length - 1] ?? selEdge.value?.from ?? edgeAnchor;
}

const selectDir = arrowSelect({
  boxes: () => (sr ? boxesOf(sr, '.sd-node[data-id]', (el) => el.dataset.id!) : []),
  from: anchor,
  select: (id, extend) => selectNodes(extend ? [...nodesSel.value.filter((x) => x !== id), id] : [id]),
  element: (id) => sr?.querySelector(`.sd-node[data-id="${CSS.escape(id)}"]`),
});

const nudgeBy = (dx: number, dy: number) => ({
  run: (e?: unknown) => { const f = (e as KeyboardEvent | undefined)?.shiftKey ? 4 : 1; nudge(dx * f, dy * f); },
  enabled: hasSel,
});

/** Edit the name (element/group) or label (connection) in the panel. */
const nameInput = ref<HTMLInputElement | null>(null);
const labelInput = ref<HTMLInputElement | null>(null);
async function editName() {
  await nextTick();
  const el = selEdge.value ? labelInput.value : nameInput.value;
  el?.focus();
  // only a suggested step ("3"): keep it and write the activity behind it
  if (el && selEdge.value && gdef.value.style({}).numbered && isStepOnly(fLabel.value)) {
    fLabel.value = `${fLabel.value.trim()} `;
    await nextTick();
    el.setSelectionRange(el.value.length, el.value.length);
  } else el?.select();
}

function connect() {
  const from = selNode.value;
  if (!from) return;
  const items = [...model.value.nodes.values()]
    .filter((n) => n.id !== from.id)
    .map((n) => ({
      key: n.id, label: n.label, detail: [n.group, ...n.tags].filter(Boolean).join(' · '), icon: '→',
      run: () => connectNodes(from.id, n.id),
    }));
  openPicker(t('diagramEditor.graphConnectTo', { label: from.label }), items);
}

/** New connection; afterwards the cursor is in its label. */
async function connectNodes(from: string, to: string) {
  p.setRaw(G.addEdge(p.raw.value, dialect.value, from, to, gdef.value.defaultArrow, gdef.value.newEdgeLabel(model.value, from)));
  await nextTick();
  const e = [...model.value.edges].reverse().find((x) => x.from === from && x.to === to);
  if (e) { nodesSel.value = []; sel.value = { kind: 'edge', line: e.line }; editName(); }
}

function nextEdge(e?: unknown) {
  const a = nodesSel.value.length === 1 ? nodesSel.value[0] : edgeAnchor;
  const list = model.value.edges.filter((x) => !a || x.from === a || x.to === a);
  if (!list.length) return;
  const cur = list.findIndex((x) => x.line === selEdge.value?.line);
  const d = (e as KeyboardEvent | undefined)?.shiftKey ? -1 : 1;
  const next = list[(cur + d + list.length) % list.length];
  edgeAnchor = a;
  nodesSel.value = [];
  sel.value = { kind: 'edge', line: next.line };
}

function toggleArrow() {
  const e = selEdge.value;
  const opts = gdef.value.arrowOptions.map((o) => o.arrow);
  if (!e || opts.length < 2) return;
  setArrow(opts[(opts.indexOf(e.arrow) + 1) % opts.length]);
}

function clearSel() {
  nodesSel.value = [];
  sel.value = null;
  edgeAnchor = undefined;
}

// --- Selection ↔ source ------------------------------------------------------------------------
const source = ref<InstanceType<typeof SourcePane> | null>(null);

/** First line in which an element occurs (declaration or first connection). */
function nodeLine(id: string): number | undefined {
  const n = model.value.nodes.get(id);
  return n?.declLine ?? model.value.edges.find((e) => e.from === id || e.to === id)?.line;
}

const selLines = computed(() => {
  if (selEdge.value) return [selEdge.value.line];
  if (selGroup.value) return [selGroup.value.line];
  return nodesSel.value.flatMap((id) => {
    const n = model.value.nodes.get(id);
    const l = nodeLine(id);
    return [...(l !== undefined ? [l] : []), ...(n?.memberLines ?? [])];
  });
});

function onSourceCursor(line: number, entering = false) {
  const m = model.value;
  const node = [...m.nodes.values()].find((n) => n.declLine === line || n.memberLines.includes(line));
  if (node) { if (nodesSel.value.join() !== node.id) selectNodes([node.id]); return; }
  const edge = m.edges.find((e) => e.line === line);
  // Just entered the source (not a click on the line): the element the line starts with rather than the
  // connection; its end grips would otherwise sit on the element's connect handle
  if (edge && entering && m.nodes.has(edge.from)) { selectNodes([edge.from]); return; }
  if (edge) { if (selEdge.value?.line !== line) { nodesSel.value = []; sel.value = { kind: 'edge', line }; } return; }
  const group = [...m.groups.values()].find((g) => g.line === line);
  if (group) { nodesSel.value = []; sel.value = { kind: 'group', id: group.id }; return; }
  // Inside <part for="X"> … </part>: the element the part belongs to
  const forId = partAt(p.raw.value.split('\n'), line);
  if (forId && m.nodes.has(forId) && nodesSel.value.join() !== forId) selectNodes([forId]);
}

/** Element of the `<part for="…">` block that contains `line`, if any. */
function partAt(lines: string[], line: number): string | undefined {
  for (let i = line; i >= 0; i--) {
    if (i < line && /<\/part>/.test(lines[i])) return undefined;
    const m = /<part\b[^>]*\bfor="([^"]+)"/.exec(lines[i]);
    if (m) return m[1];
  }
  return undefined;
}

function toSource() {
  const l = selLines.value[0] ?? 0;
  source.value?.toggle(l);
}

useCommands({
  'graph.addNode': () => addNode(),
  'graph.connect': { run: connect, enabled: () => !!selNode.value },
  'graph.nextEdge': { run: nextEdge, enabled: () => model.value.edges.length > 0 },
  'graph.toggleArrow': { run: toggleArrow, enabled: () => !!selEdge.value },
  'graph.rename': { run: editName, enabled: () => !!selNode.value || !!selEdge.value || !!selGroup.value },
  'graph.selectAll': () => selectNodes([...model.value.nodes.keys()]),
  'graph.copy': { run: () => { navigator.clipboard?.writeText(copySel()).catch(() => showNotice(t('editor.copyNoPermission'))); }, enabled: hasSel },
  'graph.paste': () => { navigator.clipboard?.readText().then(paste, () => showNotice(t('diagramEditor.graphPasteNoPermission'))); },
  'graph.duplicate': { run: () => paste(copySel()), enabled: hasSel },
  'graph.deselect': { run: clearSel, enabled: anySel },
  'graph.delete': { run: () => deleteSel(), enabled: () => hasSel() || !!selEdge.value },
  'graph.selectLeft': (e) => selectDir('left', e),
  'graph.selectRight': (e) => selectDir('right', e),
  'graph.selectUp': (e) => selectDir('up', e),
  'graph.selectDown': (e) => selectDir('down', e),
  'graph.moveLeft': nudgeBy(-8, 0),
  'graph.moveRight': nudgeBy(8, 0),
  'graph.moveUp': nudgeBy(0, -8),
  'graph.moveDown': nudgeBy(0, 8),
  'graph.toSource': toSource,
  'graph.unpinSelected': { run: () => unpinSelected(), enabled: () => nodesSel.value.some((id) => !!p.positions.value?.[id]) },
  'graph.enter': { run: () => editPart(nodesSel.value[0]), enabled: () => nodesSel.value.length === 1 },
  'graph.unpinAll': { run: () => p.savePositions(null), enabled: () => pinnedCount.value > 0 },
  'graph.alignLeft': arrangeBy('left'),
  'graph.alignCenter': arrangeBy('center'),
  'graph.alignRight': arrangeBy('right'),
  'graph.alignTop': arrangeBy('top'),
  'graph.alignMiddle': arrangeBy('middle'),
  'graph.alignBottom': arrangeBy('bottom'),
  'graph.distributeX': arrangeBy('spreadX', 3),
  'graph.distributeY': arrangeBy('spreadY', 3),
  'graph.toggleDirection': () => p.setAttr('direction', direction.value === 'tb' ? 'lr' : 'tb'),
  'graph.zoomFit': zoomFit,
  'graph.zoomActual': () => setZoom(1),
  'graph.pan': () => { spaceDown = true; },
});
function saveLabel() {
  if (!selEdge.value || fLabel.value === selEdge.value.label) return;
  p.setRaw(G.setEdge(p.raw.value, dialect.value, selEdge.value.line, { label: fLabel.value.trim() }));
}

function setArrow(a: string) {
  if (!selEdge.value) return;
  p.setRaw(G.setEdge(p.raw.value, dialect.value, selEdge.value.line, { arrow: a }));
}

async function editPart(id: string) {
  if (!p.requireViz(t('diagramEditor.graphPartReason'))) return;
  let part = nodePart(model.value, id);
  if (!part) {
    p.setRaw(G.setPart(p.raw.value, { forName: id }, `\n    <strong>${id}</strong>\n    <p>${translate(docLang(), 'diagramEditor.docCustomContent')}</p>\n  `));
    await nextTick();
    part = nodePart(model.value, id);
  }
  const e = p.el.value;
  if (!part || !e) return;
  pushFragment(p.ref.file, e.innerStart + part.tag.innerStart, e.innerStart + part.tag.innerEnd, `${id} (HTML)`);
}

function removePart() {
  if (!selNode.value) return;
  p.setRaw(G.removePart(p.raw.value, selNode.value.id));
}

const direction = computed(() => p.attrMap.value.direction ?? gdef.value.attributes?.direction?.default ?? 'tb');
const pinnedCount = computed(() => Object.keys(p.positions.value ?? {}).length);
void getCached;

/** Splits a translated text at its placeholders: 'Press {key} …' → ['Press ', '{key}', ' …']. */
const segs = (text: string) => text.split(/(\{\w+\})/).filter(Boolean);
const membersLabel = t('diagramEditor.graphMembers').split('{example}');
/** Placeholders in the help texts that show a shortcut */
const KBD: Record<string, string> = {
  '{selectAll}': 'graph.selectAll', '{delete}': 'graph.delete', '{addNode}': 'graph.addNode', '{connect}': 'graph.connect',
  '{rename}': 'graph.rename', '{toSource}': 'graph.toSource', '{shortcuts}': 'app.shortcuts', '{key}': 'graph.moveRight',
};
/** Align and distribute buttons for a multiple selection: command → icon */
const ALIGN: Record<string, string> = {
  alignLeft: 'align-left', alignCenter: 'align-center', alignRight: 'align-right', alignTop: 'align-top',
  alignMiddle: 'align-middle', alignBottom: 'align-bottom', distributeX: 'distribute-x', distributeY: 'distribute-y',
};
</script>

<template>
  <div class="ge" :class="{ 'has-sel': anySel() }" data-scope="editor.graph">
    <div class="toolbar">
      <CmdButton cmd="graph.addNode" class="btn primary"><Icon name="plus" :size="15" />{{ t('diagramEditor.graphAddNode') }}</CmdButton>
      <span class="hint">{{ t('diagramEditor.graphHintConnect') }}</span>
      <span class="spacer" />
      <label class="dir"><span class="dir-label">{{ t('diagramEditor.graphDirection') }}</span>
        <select :value="direction" @change="p.setAttr('direction', ($event.target as HTMLSelectElement).value)">
          <option value="tb">{{ t('diagramEditor.graphDirTb') }}</option>
          <option value="lr">{{ t('diagramEditor.graphDirLr') }}</option>
        </select>
      </label>
      <CmdButton cmd="graph.zoomFit" class="btn"><Icon name="maximize" :size="15" /></CmdButton>
      <CmdButton cmd="graph.zoomActual" class="btn zoom">{{ Math.round(zoom * 100) }} %</CmdButton>
      <CmdButton cmd="graph.unpinAll" class="btn" :label="t('diagramEditor.graphUnpinAllTitle')"><Icon name="pin-off" :size="15" />{{ t('diagramEditor.graphUnpinAll', { n: pinnedCount }) }}</CmdButton>
    </div>
    <div class="body">
      <div ref="canvas" class="canvas" :class="{ panning }" tabindex="-1" data-focus-default @wheel="onWheel" @touchstart="onPinch" @touchmove="onPinch" @touchend="onPinch" @pointerdown.capture="onPanStart" @pointerdown="onFreeCanvas" @dblclick="onFreeCanvas" @scroll="updateMap" />
      <svg v-if="map" class="minimap" aria-hidden="true" :width="map.w * map.k" :height="map.h * map.k" :viewBox="`0 0 ${map.w} ${map.h}`" @pointerdown="mapTo" @pointermove="mapTo">
        <rect v-for="(n, i) in map.boxes" :key="i" class="box" :x="n.x" :y="n.y" :width="n.w" :height="n.h" />
        <rect class="view" :x="map.view.x" :y="map.view.y" :width="map.view.w" :height="map.view.h" vector-effect="non-scaling-stroke" />
      </svg>
      <JumpHint :canvas="canvas" selector=".sd-node.sd-selected, .sd-group.sd-selected, .sd-edge.sd-selected" cmd="graph.toSource" />
      <aside class="panel" data-region="panel" data-scope="panel" :aria-label="t('diagramEditor.panelProperties')">
        <button v-if="anySel()" class="icon-btn sheet-close" :title="t('common.close')" @click="clearSel"><Icon name="x" :size="16" /></button>
        <datalist id="sd-graph-teams"><option v-for="team in knownTeams" :key="team" :value="team" /></datalist>
        <datalist id="sd-graph-pages"><option v-for="page in pages" :key="page" :value="page" /></datalist>
        <template v-if="selNode">
          <div class="panel-title">{{ t('diagramEditor.graphNode') }}</div>
          <label class="field"><span>{{ t('diagramEditor.fieldName') }}</span><input ref="nameInput" v-model="fName" @change="renameSel" @keydown.enter="renameSel" /></label>
          <label v-if="gdef.nodeFields.includes('desc')" class="field"><span>{{ t('diagramEditor.graphDescription') }}</span><input v-model="fDesc" @change="saveDesc" @keydown.enter="saveDesc" /></label>
          <label v-if="gdef.nodeFields.includes('members')" class="field"><span>{{ membersLabel[0] }}<code>+name: string</code>{{ membersLabel[1] }}</span>
            <textarea v-model="fMembers" rows="6" @change="saveMembers" />
          </label>
          <div class="field"><span class="lbl">{{ t('diagramEditor.graphKind') }}</span>
            <div class="chips">
              <button v-for="o in gdef.tagOptions" :key="o.tag" class="chip" :class="{ on: selNode.tags.includes(o.tag) }" @click="toggleTag(o.tag)">{{ o.label }}</button>
            </div>
          </div>
          <label class="field"><span>{{ t('diagramEditor.graphTeam') }}</span><input v-model="fTeam" list="sd-graph-teams" :placeholder="groupTeam && t('diagramEditor.graphTeamFromGroup', { team: groupTeam })" @change="saveTeam" @keydown.enter="saveTeam" /></label>
          <label v-if="selTeam" class="field"><span>{{ t('diagramEditor.graphTeamPage') }}</span><input v-model="fTeamPage" list="sd-graph-pages" @change="saveTeamPage" @keydown.enter="saveTeamPage" /></label>
          <label class="field"><span>{{ t('diagramEditor.graphDocs') }}</span><input v-model="fLink" list="sd-graph-pages" @change="saveLink" @keydown.enter="saveLink" /></label>
          <label class="field"><span>{{ t('diagramEditor.graphMoreTags') }}</span><input v-model="fFreeTags" @change="saveFreeTags" /></label>
          <div class="field"><span class="lbl">{{ t('diagramEditor.graphCustomHtml') }}</span>
            <div class="row">
              <button class="btn" @click="editPart(selNode.id)"><Icon :name="selPart ? 'pencil' : 'plus'" :size="15" />{{ selPart ? t('diagramEditor.graphEditHtml') : t('diagramEditor.graphAddHtml') }}</button>
              <button v-if="selPart" class="btn" @click="removePart">{{ t('diagramEditor.remove') }}</button>
            </div>
            <div class="hint">{{ t('diagramEditor.graphCustomHtmlHint') }}</div>
          </div>
          <div v-if="isRef(selNode.id)" class="hint"><template v-for="(s, i) in segs(t('diagramEditor.graphRefHint'))" :key="i"><code v-if="s === '{id}'">{{ selNode.id }}</code><template v-else>{{ s }}</template></template></div>
          <div class="row end">
            <CmdButton cmd="graph.duplicate" class="btn">{{ t('diagramEditor.graphDuplicate') }}</CmdButton>
            <CmdButton v-if="p.positions.value?.[selNode.id]" cmd="graph.unpinSelected" class="btn"><Icon name="pin-off" :size="15" />{{ t('diagramEditor.graphUnpin') }}</CmdButton>
            <button class="btn danger" @click="deleteSel">{{ t('common.delete') }}</button>
          </div>
        </template>
        <template v-else-if="nodesSel.length > 1">
          <div class="panel-title">{{ t('diagramEditor.graphSelectedCount', { n: nodesSel.length }) }}</div>
          <p class="hint">{{ nodesSel.map((id) => model.nodes.get(id)?.label ?? id).join(', ') }}</p>
          <p class="hint"><template v-for="(s, i) in segs(t('diagramEditor.graphMultiHint'))" :key="i"><Kbd v-if="KBD[s]" :cmd="KBD[s]" /><template v-else>{{ s }}</template></template></p>
          <div class="row">
            <CmdButton v-for="(icon, a) in ALIGN" :key="a" :cmd="`graph.${a}`" class="btn"><Icon :name="icon" :size="15" /></CmdButton>
          </div>
          <div class="row end">
            <CmdButton cmd="graph.duplicate" class="btn">{{ t('diagramEditor.graphDuplicate') }}</CmdButton>
            <CmdButton cmd="graph.unpinSelected" class="btn"><Icon name="pin-off" :size="15" />{{ t('diagramEditor.graphUnpinSelected') }}</CmdButton>
            <button class="btn danger" @click="deleteSel">{{ t('diagramEditor.graphDeleteAll') }}</button>
          </div>
        </template>
        <template v-else-if="selEdge">
          <div class="panel-title">{{ t('diagramEditor.graphEdge') }}</div>
          <p class="hint">{{ selEdge.from }} → {{ selEdge.to }}</p>
          <label class="field"><span>{{ t('diagramEditor.graphEdgeLabel') }}</span><input ref="labelInput" v-model="fLabel" @change="saveLabel" @keydown.enter="saveLabel" /></label>
          <div class="field"><span class="lbl">{{ t('diagramEditor.graphKind') }}</span>
            <div class="chips">
              <button v-for="a in gdef.arrowOptions" :key="a.arrow" class="chip" :class="{ on: selEdge.arrow === a.arrow }" @click="setArrow(a.arrow)">{{ a.label }}</button>
            </div>
          </div>
          <label class="field"><span>{{ t('diagramEditor.graphTags') }}</span><input v-model="fFreeTags" @change="saveFreeTags" /></label>
          <div class="row end"><button class="btn danger" @click="deleteSel">{{ t('common.delete') }}</button></div>
        </template>
        <template v-else-if="selGroup">
          <div class="panel-title">{{ t('diagramEditor.graphGroup') }}</div>
          <label class="field"><span>{{ t('diagramEditor.fieldName') }}</span><input ref="nameInput" v-model="fName" @change="renameSel" @keydown.enter="renameSel" /></label>
          <label class="field"><span>{{ t('diagramEditor.graphTeam') }}</span><input v-model="fTeam" list="sd-graph-teams" :placeholder="groupTeam && t('diagramEditor.graphTeamFromGroup', { team: groupTeam })" @change="saveTeam" @keydown.enter="saveTeam" /></label>
          <label v-if="selTeam" class="field"><span>{{ t('diagramEditor.graphTeamPage') }}</span><input v-model="fTeamPage" list="sd-graph-pages" @change="saveTeamPage" @keydown.enter="saveTeamPage" /></label>
          <label class="field"><span>{{ t('diagramEditor.graphDocs') }}</span><input v-model="fLink" list="sd-graph-pages" @change="saveLink" @keydown.enter="saveLink" /></label>
          <p class="hint">{{ t('diagramEditor.graphGroupHint') }}</p>
        </template>
        <template v-else>
          <div class="panel-title">{{ p.def.value.title }}</div>
          <p class="hint">{{ t('diagramEditor.graphHelpClick') }}</p>
          <p class="hint">{{ t('diagramEditor.graphHelpDblClick') }}</p>
          <p class="hint"><b>{{ t('diagramEditor.graphHelpMultiTitle') }}</b> <template v-for="(s, i) in segs(t('diagramEditor.graphHelpMulti'))" :key="i"><Kbd v-if="KBD[s]" :cmd="KBD[s]" /><template v-else>{{ s }}</template></template></p>
          <p class="hint"><b>{{ t('diagramEditor.graphHelpKeysTitle') }}</b> <template v-for="(s, i) in segs(t('diagramEditor.graphHelpKeys'))" :key="i"><Kbd v-if="KBD[s]" :cmd="KBD[s]" /><template v-else>{{ s }}</template></template></p>
          <p class="hint" v-if="model.errors.length">{{ t('diagramEditor.graphSourceErrors', { n: model.errors.length }) }}</p>
        </template>
      </aside>
    </div>
    <SourcePane ref="source" to-source="graph.toSource" :value="p.raw.value" :plugin="p.def.value.name" :highlight="selLines" @change="p.setRaw" @cursor="onSourceCursor" />
  </div>
</template>

<style scoped>
.ge { display: flex; flex-direction: column; height: 100%; min-height: 0; container: ge / inline-size; }
.dir { display: flex; gap: 6px; align-items: center; font-size: 13px; color: var(--ui-muted); }
.dir select { width: auto; }
.body { flex: 1; display: grid; grid-template-columns: 1fr 300px; min-height: 0; }
.canvas { overflow: auto; user-select: none; touch-action: pan-x pan-y; background: var(--doc-bg); background-image: radial-gradient(var(--ui-border) 1px, transparent 1px); background-size: 16px 16px; }
.canvas.panning { cursor: grabbing; }
/* canvas and overview map share the first cell, the map at its bottom right */
.canvas, .minimap { grid-area: 1 / 1; }
.minimap { position: relative; z-index: 1; align-self: end; justify-self: end; margin: 0 14px 14px 0; background: var(--ui-raised); border-radius: var(--ui-r-m); box-shadow: var(--ui-shadow-2); cursor: pointer; touch-action: none; }
.minimap .box { fill: var(--ui-muted); opacity: 0.45; }
.minimap .view { fill: var(--ui-accent); fill-opacity: 0.12; stroke: var(--ui-accent); stroke-width: 1.5; }
.zoom { min-width: 60px; justify-content: center; font-variant-numeric: tabular-nums; }
.panel { padding: 12px 14px; overflow: auto; background: var(--ui-side); }
.lbl { display: block; font-size: 12px; color: var(--ui-muted); margin-bottom: 4px; }
/* Choices: calm wells; the chosen one in the text color, weight 600, with the bar 3 px below (room for it in the row gap) */
.chips { display: flex; flex-wrap: wrap; gap: 10px 4px; padding-bottom: 6px; }
.chip { position: relative; border: 0; background: var(--ui-well); color: var(--ui-muted); border-radius: var(--ui-r-m); padding: 3px 10px; font-size: 13px; cursor: pointer; }
.chip:hover { color: var(--ui-text); }
.chip.on { color: var(--ui-text); font-weight: 600; }
.chip.on::after { content: ''; position: absolute; left: 50%; bottom: -7px; width: 16px; height: 4px; margin-left: -8px; border-radius: 2px; background: var(--ui-accent); }
.row { display: flex; gap: 6px; flex-wrap: wrap; }
.row.end { justify-content: flex-end; margin-top: 12px; }
code { font-size: 12px; }
.sheet-close { display: none; float: right; margin: -4px -6px 0 0; }
/* Phone: the canvas takes the whole width, the properties come up from below while something is selected */
@container ge (max-width: 640px) {
  .toolbar { flex-wrap: nowrap; overflow-x: auto; padding: 6px 10px; }
  .toolbar .hint, .dir-label, .minimap { display: none; }
  .body { grid-template-columns: minmax(0, 1fr); position: relative; }
  .panel { position: absolute; left: 0; right: 0; bottom: 0; z-index: 3; max-height: 55%; border-radius: var(--ui-r-xl) var(--ui-r-xl) 0 0; box-shadow: var(--ui-shadow-3); }
  .ge:not(.has-sel) .panel { display: none; }
  .sheet-close { display: inline-flex; }
}
</style>
