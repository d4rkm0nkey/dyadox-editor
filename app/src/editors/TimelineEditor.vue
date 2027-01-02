<script setup lang="ts">
import Icon from '../ui/Icon.vue';
// Timeline editor: move bars and change their length, drag them into other areas,
// add by dragging over a period or by double-click. Every change only touches the affected lines in the text.
import { onMounted, onBeforeUnmount, ref, computed, watch } from 'vue';
import { usePluginEntry } from './usePluginEntry';
import { usePointerDrag } from '../composables/usePointerDrag';
import { arrowSelect } from './arrowSelect';
import { uniqueName } from '../core/uniqueName';
import { renderTimeline, type TlLayout } from '../plugins/timeline/timeline';
import * as T from '../plugins/timeline/model';
import { docSheet, applyFileCss } from '../core/render';
import { getCached } from '../core/store';
import type { Entry } from '../ui/nav';
import SourcePane from './SourcePane.vue';
import JumpHint from './JumpHint.vue';
import CmdButton from '../ui/CmdButton.vue';
import { useCommands } from '../core/commands';
import { boxesOf } from '../core/spatial';
import { t, translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';

const props = defineProps<{ entry: Entry }>();
const p = usePluginEntry(props.entry);
const startDrag = usePointerDrag();
const attrs = computed(() => p.attrMap.value);
const baseYear = computed(() => T.defaultBaseYear(attrs.value));
const model = computed(() => T.parseTimeline(p.raw.value, baseYear.value));
const gantt = computed(() => p.def.value.behavior === 'gantt');
/** The axis is divided into weeks or days: everything snaps to days, and new entries are days long instead of months. */
const daily = ref(false);

const canvas = ref<HTMLElement | null>(null);
const nameInput = ref<HTMLInputElement | null>(null);
let sr: ShadowRoot | null = null;
let L: TlLayout | null = null;
let ro: ResizeObserver | null = null;

const sel = ref<number | null>(null);
const selLane = ref<number | null>(null);
const item = computed(() => (sel.value !== null ? model.value.items[sel.value] ?? null : null));

// Panel fields (local, so typing stays smooth)
const fName = ref('');
const fDetails = ref('');
const fTags = ref('');
const fLane = ref('');
watch(item, (it) => {
  fName.value = it?.name ?? '';
  fDetails.value = it?.details.join('\n') ?? '';
  fTags.value = it?.tags.filter((tag) => !isStatus(tag)).join(', ') ?? '';
}, { immediate: true });
watch(selLane, (l) => { fLane.value = l !== null && l >= 0 ? model.value.lanes[l]?.name ?? '' : ''; });

/** Status chips in canonical form (`done`); written into the block in its spelling (T.spellStatus). */
const statuses = computed<string[]>(() => [...T.STATUS_CHOICES]);
/** Is `tag` one of the status chips, in any spelling (`fertig`, `done`)? */
const isStatus = (tag: string) => statuses.value.includes(T.timelineStatus(tag) ?? '');

/** The panel shows months (choice list) or days (date fields). Entries with exact days always with days. */
const panelDays = ref(false);
const itemIsDays = computed(() => !!item.value && !(T.isMonthEdge(item.value.start) && T.isMonthEdge(item.value.end)));
watch(() => sel.value, () => { panelDays.value = itemIsDays.value || daily.value; });
watch(itemIsDays, (v) => { if (v) panelDays.value = true; });

function setUnit(days: boolean) {
  const it = item.value;
  if (!it) return;
  panelDays.value = days;
  // back to months: round to whole months
  if (!days && itemIsDays.value) setRange(Math.floor(it.start + 1e-6), Math.max(Math.ceil(it.end - 1e-6), Math.floor(it.start + 1e-6) + 1));
}

function setDate(which: 'start' | 'end', v: string) {
  const it = item.value;
  const pos = T.fromIso(v);
  if (!it || pos === null) return;
  if (it.kind === 'milestone') { setRange(pos, T.nextDay(pos)); return; }
  if (which === 'start') setRange(pos, Math.max(it.end, T.nextDay(pos)));
  else setRange(Math.min(it.start, pos), T.nextDay(pos));
}

const monthOptions = computed(() => {
  const { first, last } = T.visibleRange(model.value, attrs.value);
  const out: { v: number; label: string }[] = [];
  for (let m = first - 12; m <= last + 12; m++) out.push({ v: m, label: `${T.monthName(m)} ${T.yearOf(m)}` });
  return out;
});

function render() {
  if (!sr || !canvas.value) return;
  // the width of the drawing's host: the canvas without its padding, on a phone at least its minimum width (see the styles)
  const width = Math.max(480, (sr.host as HTMLElement).clientWidth);
  applyFileCss(sr, getCached(p.ref.file) ?? '');
  const box = document.createElement('div');
  sr.replaceChildren(...[...sr.children].filter((c) => c.tagName === 'STYLE'), box);
  L = renderTimeline(box, p.raw.value, attrs.value, { width, selected: sel.value, editable: true, gantt: gantt.value });
  daily.value = L.daily;
  box.querySelectorAll<HTMLElement>('.lane').forEach((el) => {
    if (selLane.value !== null && +el.dataset.lane! === selLane.value) el.classList.add('drop');
  });
}

function commit(next: string, find?: (m: T.TlModel) => number) {
  p.setRaw(next);
  if (find) {
    const m = T.parseTimeline(next, baseYear.value);
    const i = find(m);
    sel.value = i >= 0 ? i : null;
  }
}

const sameAs = (it: T.TlItem) => (m: T.TlModel) => m.items.findIndex((x) => x.name === it.name && x.kind === it.kind);

// ---------------------------------------------------------------------------------------------
// Dragging

function laneAt(x: number, y: number): number | null {
  const el = (sr as unknown as { elementFromPoint(x: number, y: number): Element | null }).elementFromPoint(x, y);
  const lane = el?.closest('.lane') as HTMLElement | null;
  return lane ? +lane.dataset.lane! : null;
}

let lastEmpty = { t: 0, x: 0, y: 0 };
function onPointerDown(ev: PointerEvent) {
  if (!L || ev.button !== 0) return;
  const target = ev.target as HTMLElement;
  const ln = target.closest('.ln') as HTMLElement | null;
  if (ln) {
    const lane = ln.closest('.lane') as HTMLElement;
    const i = +lane.dataset.lane!;
    if (i >= 0) { sel.value = null; selLane.value = i; render(); }
    return;
  }
  const hit = target.closest('[data-i]') as HTMLElement | null;
  if (!hit) {
    // Double-click on an empty area adds an entry (detected by hand: pointerdown has no detail, and redrawing on the first click
    // replaces the target of the dblclick event)
    const track = target.closest('.track') as HTMLElement | null;
    const now = Date.now();
    const twice = now - lastEmpty.t < 450 && Math.hypot(ev.clientX - lastEmpty.x, ev.clientY - lastEmpty.y) < 6;
    lastEmpty = { t: twice ? 0 : now, x: ev.clientX, y: ev.clientY };
    const lane = track ? +(track.closest('.lane') as HTMLElement).dataset.lane! : null;
    if (lane !== null && twice) {
      // in the row "All" (above the lanes) a milestone, elsewhere a bar
      const at = timeAt(track!, ev.clientX);
      const m = daily.value ? T.fromDays(Math.floor(T.dayNumber(at))) : Math.floor(at);
      if (lane === -1 && model.value.lanes.length) addMilestone(lane, m); else addBar(lane, m);
      return;
    }
    if (sel.value !== null || selLane.value !== null) { sel.value = null; selLane.value = null; render(); }
    // A finger on an empty track scrolls; drawing a bar needs a mouse (on touch: double tap)
    if (lane !== null && ev.pointerType !== 'touch') { ev.preventDefault(); drawBar(ev, lane); }
    return;
  }
  ev.preventDefault();
  const idx = +hit.dataset.i!;
  const it = model.value.items[idx];
  const mode: 'move' | 'start' | 'end' = target.classList.contains('hd') ? (target.classList.contains('l') ? 'start' : 'end') : 'move';
  const lay = L;
  const shape = sr!.querySelector<HTMLElement>(`.bar[data-i="${idx}"], .ms[data-i="${idx}"]`)!;
  const outLbl = sr!.querySelector<HTMLElement>(`.lbl.out[data-i="${idx}"]`);
  const wrap = sr!.querySelector<HTMLElement>('.tl')!;
  const sx = ev.clientX, sy = ev.clientY;
  let s = it.start, e = it.end, lane = it.lane, moved = false;
  const pct = (x: number) => `${(x / lay.trackW) * 100}%`;
  const info = document.createElement('div');
  info.className = 'drag-info';
  const durDays = T.toDays(it.end) - T.toDays(it.start);
  const wrapBox = wrap.getBoundingClientRect();

  // Without Shift everything snaps to months, with Shift or on an axis with weeks or days to days
  const snap = (dx: number, days: boolean) => {
    /** `p` moved by the way of the pointer */
    const by = (p: number) => lay.at(lay.x(p) + dx);
    const center = lay.at((lay.x(it.start) + lay.x(it.end)) / 2 + dx);
    if (it.kind === 'milestone') {
      // the day or month the center now lies in
      if (days) { const { m: mo, d } = T.dateAt(center); s = mo + (d - 1) / T.daysIn(mo); }
      else s = Math.floor(center);
      e = days ? T.nextDay(s) : s + 1;
      return;
    }
    if (mode === 'move') {
      if (days) { s = T.snapDay(by(it.start)); e = T.fromDays(T.toDays(s) + durDays); }
      else { const d = Math.round(by(it.start) - it.start); s = T.snapDay(it.start + d); e = T.snapDay(it.end + d); }
    } else if (mode === 'start') {
      s = days ? T.snapDay(by(it.start)) : Math.round(by(it.start));
      const minGap = days ? T.fromDays(T.toDays(e) - 1) : Math.ceil(e - 1e-6) - 1;
      s = Math.min(s, minGap);
    } else {
      e = days ? T.snapDay(by(it.end)) : Math.round(by(it.end));
      e = Math.max(e, days ? T.nextDay(s) : Math.floor(s + 1e-6) + 1);
    }
  };

  const move = (m: PointerEvent) => {
    if (!moved && Math.hypot(m.clientX - sx, m.clientY - sy) < 4) return;
    if (!moved) { moved = true; wrap.classList.add('dragging'); wrap.appendChild(info); if (outLbl) outLbl.style.visibility = 'hidden'; }
    s = it.start; e = it.end;
    const days = lay.daily || m.shiftKey;
    snap(m.clientX - sx, days);
    const x0 = lay.x(s), x1 = lay.x(e);
    if (it.kind === 'milestone') shape.style.left = pct((x0 + x1) / 2);
    else { shape.style.left = pct(x0); shape.style.width = pct(x1 - x0); }
    info.innerHTML = `<b>${T.describeRange(s, e)}</b><span>${days ? t('diagramEditor.timelineSnapDays') : t('diagramEditor.timelineSnapMonths')}</span>`;
    info.style.left = `${Math.min(m.clientX - wrapBox.left + 14, wrap.clientWidth - 230)}px`;
    info.style.top = `${m.clientY - wrapBox.top - 46}px`;
    if (mode === 'move') {
      const l = laneAt(m.clientX, m.clientY);
      if (l !== null) lane = l;
      wrap.querySelectorAll<HTMLElement>('.lane').forEach((x) => x.classList.toggle('drop', +x.dataset.lane! === lane && lane !== it.lane));
    }
  };
  const end = () => {
    toCanvas();
    wrap.classList.remove('dragging');
    info.remove();
    if (!moved) { sel.value = idx; selLane.value = null; render(); return; }
    let raw = p.raw.value;
    if (Math.abs(s - it.start) > 1e-6 || Math.abs(e - it.end) > 1e-6) raw = T.updateItem(raw, model.value, idx, { start: s, end: e });
    if (lane !== it.lane) raw = T.moveToLane(raw, T.parseTimeline(raw, baseYear.value), idx, lane);
    if (raw === p.raw.value) { render(); return; }
    commit(raw, sameAs(it));
  };
  // Cancelled: the drawing goes back to the saved state
  const cancel = () => { wrap.classList.remove('dragging'); info.remove(); render(); };
  startDrag(ev, null, { move, end, cancel });
}

/** Position in time under `x` in a lane's track. */
function timeAt(track: HTMLElement, x: number) {
  const r = track.getBoundingClientRect();
  return L!.at(((x - r.left) / r.width) * L!.trackW);
}

/** Drag on an empty track: adds a bar over the dragged range (whole months, with Shift or on an axis with weeks or days whole days). */
function drawBar(ev: PointerEvent, lane: number) {
  // looked up on every move: deselecting on pointerdown redraws the canvas once more
  const track = () => sr?.querySelector<HTMLElement>(`.lane[data-lane="${lane}"] .track`) ?? null;
  const a = timeAt(track()!, ev.clientX);
  const pct = (x: number) => `${(x / L!.trackW) * 100}%`;
  const ghost = document.createElement('div');
  ghost.className = 'bar t-planned';
  ghost.style.top = '8px';
  let s = 0, e = 0, moved = false;
  const move = (m: PointerEvent) => {
    const tr = track();
    if (!tr || (!moved && Math.abs(m.clientX - ev.clientX) < 4)) return;
    moved = true;
    const b = timeAt(tr, m.clientX);
    const lo = Math.min(a, b), hi = Math.max(a, b);
    if (L!.daily) { s = T.fromDays(Math.floor(T.dayNumber(lo))); e = T.fromDays(Math.ceil(T.dayNumber(hi))); }
    else if (m.shiftKey) { s = T.snapDay(lo); e = Math.max(T.snapDay(hi), T.nextDay(s)); }
    else { s = Math.floor(lo); e = Math.ceil(hi); }
    ghost.style.left = pct(L!.x(s));
    ghost.style.width = pct(L!.x(e) - L!.x(s));
    ghost.textContent = T.describeRange(s, e);
    tr.appendChild(ghost);
  };
  startDrag(ev, null, {
    move,
    end: () => { toCanvas(); ghost.remove(); if (moved) addBar(lane, s, e); },
    cancel: () => ghost.remove(),
  });
}

function closeSheet() { sel.value = null; selLane.value = null; render(); }

function onDblClick(ev: MouseEvent) {
  // Double-click on an entry: edit its name
  if ((ev.target as HTMLElement).closest?.('[data-i]') || item.value) focusName();
}

// ---------------------------------------------------------------------------------------------
// Actions

/**
 * Focus to the canvas, so keys like Ctrl+Z or the arrows reach the editor: after Enter in a panel field (leaving it saves it,
 * change event) and after a click or drag (preventDefault on pointerdown keeps the focus where it was).
 */
const toCanvas = () => canvas.value?.focus({ preventScroll: true });

/** Focuses the name field as soon as the panel shows the new entry. */
function focusName() { setTimeout(() => { nameInput.value?.focus(); nameInput.value?.select(); }, 60); }

/** Name for a new entry: `base`, numbered if an entry has it already. */
function newItemName(base: string) {
  const names = new Set(model.value.items.map((x) => x.name));
  return uniqueName(base, (n) => names.has(n));
}

function defaultLane() {
  if (selLane.value !== null) return selLane.value;
  if (item.value) return item.value.lane;
  return model.value.lanes.length ? 0 : -1;
}

/** Where a new entry starts without a place given: today if it is in the picture, otherwise at its start. */
function defaultStart() {
  const now = daily.value ? T.today() : Math.floor(T.today() + 1e-6);
  if (!L) return now;
  return daily.value && now >= L.end ? L.start : Math.max(L.start, now);
}
/** End of a new bar: a month, on an axis with weeks or days five days. */
const defaultEnd = (s: number) => (daily.value ? T.fromDays(T.toDays(s) + 5) : s + 1);

function addBar(lane = defaultLane(), start?: number, end?: number) {
  const s = start ?? defaultStart();
  const name = newItemName(translate(docLang(), gantt.value ? 'diagramEditor.docNewTask' : 'diagramEditor.docNewBar'));
  const { raw } = T.addItem(p.raw.value, model.value, lane, { kind: 'bar', name, tags: [T.spellStatus(model.value, 'planned')], start: s, end: end ?? defaultEnd(s) });
  commit(raw, (m) => m.items.findIndex((x) => x.name === name));
  selLane.value = null;
  focusName();
}

function addMilestone(lane = defaultLane(), start?: number) {
  const s = start ?? defaultStart();
  const name = newItemName(translate(docLang(), 'diagramEditor.docMilestone'));
  const { raw } = T.addItem(p.raw.value, model.value, lane, { kind: 'milestone', name, start: s, end: daily.value ? T.nextDay(s) : s + 1 });
  commit(raw, (m) => m.items.findIndex((x) => x.name === name));
  selLane.value = null;
  focusName();
}

function addLane() {
  const names = new Set(model.value.lanes.map((l) => l.name));
  const base = translate(docLang(), 'diagramEditor.docNewLane');
  const name = uniqueName(base, (n) => names.has(n));
  const raw = T.addLane(p.raw.value, model.value, name);
  p.setRaw(raw);
  sel.value = null;
  selLane.value = T.parseTimeline(raw, baseYear.value).lanes.findIndex((l) => l.name === name);
}

function saveName() {
  const it = item.value;
  const v = fName.value.trim().replace(/:/g, ' –');
  if (!it || !v || v === it.name) return;
  commit(T.updateItem(p.raw.value, model.value, sel.value!, { name: v }), (m) => m.items.findIndex((x) => x.line === it.line));
}

function setRange(start: number, end: number) {
  const it = item.value;
  if (!it) return;
  commit(T.updateItem(p.raw.value, model.value, sel.value!, { start, end }), sameAs(it));
}

function toggleStatus(st: string) {
  const it = item.value;
  if (!it) return;
  const on = it.tags.some((tag) => T.timelineStatus(tag) === st);
  const rest = it.tags.filter((tag) => !isStatus(tag));
  commit(T.updateItem(p.raw.value, model.value, sel.value!, { tags: on ? rest : [T.spellStatus(model.value, st), ...rest] }), sameAs(it));
}

function saveTags() {
  const it = item.value;
  if (!it) return;
  const status = it.tags.filter(isStatus);
  const free = fTags.value.split(',').map((x) => x.trim()).filter(Boolean);
  const tags = [...status, ...free];
  if (tags.join('|') === it.tags.join('|')) return;
  commit(T.updateItem(p.raw.value, model.value, sel.value!, { tags }), sameAs(it));
}

function saveDetails() {
  const it = item.value;
  if (!it) return;
  const next = fDetails.value.split('\n').map((x) => x.trim()).filter(Boolean);
  if (next.join('\n') === it.details.join('\n')) return;
  commit(T.setDetails(p.raw.value, model.value, sel.value!, next), sameAs(it));
}

function setLane(v: string) {
  const it = item.value;
  if (!it) return;
  commit(T.moveToLane(p.raw.value, model.value, sel.value!, +v), sameAs(it));
}

function deleteSel() {
  if (sel.value === null) return;
  p.setRaw(T.removeItem(p.raw.value, model.value, sel.value));
  sel.value = null;
}

function saveLaneName() {
  const l = selLane.value;
  const v = fLane.value.trim().replace(/=/g, '');
  if (l === null || l < 0 || !v || v === model.value.lanes[l].name) return;
  p.setRaw(T.renameLane(p.raw.value, model.value, l, v));
}

function deleteLane() {
  if (selLane.value === null || selLane.value < 0) return;
  p.setRaw(T.removeLane(p.raw.value, model.value, selLane.value));
  selLane.value = null;
}

/**
 * Moves the selected initiative: one month, with Shift one day; on an axis with weeks or days one day, with Shift a week.
 * `endOnly` only changes the end (one month, for entries with exact days one day).
 */
function shiftSel(d: -1 | 1, ev: unknown, endOnly: boolean) {
  const it = item.value;
  if (!it) return;
  const shiftKey = !!(ev as KeyboardEvent | undefined)?.shiftKey;
  const days = daily.value || (endOnly ? itemIsDays.value : shiftKey);
  const n = daily.value && shiftKey && !endOnly ? 7 * d : d;
  const shift = (x: number) => (days ? T.fromDays(T.toDays(x) + n) : T.snapDay(x + n));
  if (endOnly) {
    if (it.kind !== 'bar') return;
    const e = shift(it.end);
    if (e > it.start + 1e-6) setRange(it.start, e);
  } else setRange(shift(it.start), shift(it.end));
}

// ---------------------------------------------------------------------------------------------
// Keyboard (definitions and shortcuts: core/commandDefs.ts)

const hasItem = () => !!item.value;

const selectDir = arrowSelect({
  boxes: () => (sr ? boxesOf(sr, '.bar[data-i], .ms[data-i]', (el) => el.dataset.i!) : []),
  from: () => (sel.value !== null ? String(sel.value) : undefined),
  select: (id) => { selLane.value = null; sel.value = +id; },
  element: (id) => sr?.querySelector(`.bar[data-i="${id}"], .ms[data-i="${id}"]`),
});

// --- Selection ↔ source ------------------------------------------------------------------------
const source = ref<InstanceType<typeof SourcePane> | null>(null);
const selLines = computed(() => {
  if (item.value) return Array.from({ length: item.value.last - item.value.line + 1 }, (_, i) => item.value!.line + i);
  if (selLane.value !== null && selLane.value >= 0) return [model.value.lanes[selLane.value]?.line ?? -1];
  return [];
});
function onSourceCursor(line: number) {
  const i = model.value.items.findIndex((x) => line >= x.line && line <= x.last);
  if (i >= 0) { if (sel.value !== i) { selLane.value = null; sel.value = i; } return; }
  const l = model.value.lanes.findIndex((x) => x.line === line);
  if (l >= 0 && selLane.value !== l) { sel.value = null; selLane.value = l; render(); }
}

useCommands({
  'timeline.addBar': () => addBar(),
  'timeline.addMilestone': () => addMilestone(),
  'timeline.addLane': () => addLane(),
  'timeline.rename': { run: focusName, enabled: hasItem },
  'timeline.deselect': { run: () => { sel.value = null; selLane.value = null; render(); }, enabled: () => hasItem() || selLane.value !== null },
  'timeline.delete': { run: () => deleteSel(), enabled: hasItem },
  'timeline.selectLeft': () => selectDir('left'),
  'timeline.selectRight': () => selectDir('right'),
  'timeline.selectUp': () => selectDir('up'),
  'timeline.selectDown': () => selectDir('down'),
  'timeline.moveLeft': { run: (e) => shiftSel(-1, e, false), enabled: hasItem },
  'timeline.moveRight': { run: (e) => shiftSel(1, e, false), enabled: hasItem },
  'timeline.endLater': { run: (e) => shiftSel(1, e, true), enabled: () => item.value?.kind === 'bar' },
  'timeline.endEarlier': { run: (e) => shiftSel(-1, e, true), enabled: () => item.value?.kind === 'bar' },
  'timeline.toSource': () => source.value?.toggle(selLines.value[0] ?? 0),
});

watch(() => [p.version.value, sel.value], render);
onMounted(() => {
  const host = document.createElement('div');
  canvas.value!.appendChild(host);
  sr = host.attachShadow({ mode: 'open' });
  const own = new CSSStyleSheet();
  own.replaceSync(p.def.value.css ?? '');
  sr.adoptedStyleSheets = [docSheet, own];
  sr.addEventListener('pointerdown', onPointerDown as EventListener);
  sr.addEventListener('dblclick', onDblClick as EventListener);
  render();
  let w = canvas.value!.clientWidth;
  ro = new ResizeObserver(() => { const nw = canvas.value?.clientWidth ?? w; if (Math.abs(nw - w) > 16) { w = nw; render(); } });
  ro.observe(canvas.value!);
});
onBeforeUnmount(() => { ro?.disconnect(); });

/** Splits a translated text at its placeholders: 'Press {key} …' → ['Press ', '{key}', ' …']. */
const segs = (text: string) => text.split(/(\{\w+\})/).filter(Boolean);
</script>

<template>
  <div class="te sd-ed" :class="{ 'has-sel': !!item || (selLane !== null && selLane >= 0) }" data-scope="editor.timeline">
    <div class="toolbar">
      <CmdButton cmd="timeline.addBar" class="btn primary"><Icon name="plus" :size="15" />{{ t(gantt ? 'diagramEditor.ganttTask' : 'diagramEditor.timelineAddBar') }}</CmdButton>
      <CmdButton cmd="timeline.addMilestone" class="btn"><Icon name="diamond" :size="15" />{{ t('diagramEditor.timelineAddMilestone') }}</CmdButton>
      <CmdButton cmd="timeline.addLane" class="btn"><Icon name="plus" :size="15" />{{ t('diagramEditor.timelineAddLane') }}</CmdButton>
      <span class="hint"><template v-for="(s, i) in segs(t(daily ? 'diagramEditor.timelineHintDays' : 'diagramEditor.timelineHint'))" :key="i"><kbd v-if="s === '{shift}'">{{ t('diagramEditor.keyShift') }}</kbd><template v-else>{{ s }}</template></template></span>
      <span class="spacer" />
      <label class="att">{{ t('diagramEditor.timelineYear') }} <input type="number" :value="attrs.year ?? ''" :placeholder="String(baseYear)" @change="p.setAttr('year', ($event.target as HTMLInputElement).value)" /></label>
      <label class="att">{{ t('diagramEditor.timelineFrom') }} <input :value="attrs.from ?? ''" placeholder="auto" @change="p.setAttr('from', ($event.target as HTMLInputElement).value)" /></label>
      <label class="att">{{ t('diagramEditor.timelineTo') }} <input :value="attrs.to ?? ''" placeholder="auto" @change="p.setAttr('to', ($event.target as HTMLInputElement).value)" /></label>
    </div>
    <div class="body">
      <div ref="canvas" class="canvas" tabindex="-1" data-focus-default />
      <JumpHint :canvas="canvas" selector=".sel" cmd="timeline.toSource" />
      <aside class="panel sheet" data-region="panel" data-scope="panel" :aria-label="t('diagramEditor.panelProperties')">
        <button v-if="item || (selLane !== null && selLane >= 0)" class="icon-btn sheet-close" :title="t('common.close')" @click="closeSheet"><Icon name="x" :size="16" /></button>
        <template v-if="item">
          <div class="panel-title">{{ item.kind === 'milestone' ? t('diagramEditor.timelineMilestone') : t(gantt ? 'diagramEditor.ganttTask' : 'diagramEditor.timelineBar') }}</div>
          <label class="field"><span>{{ t('diagramEditor.fieldName') }}</span><input ref="nameInput" v-model="fName" @change="saveName" @keydown.enter="toCanvas" /></label>
          <div class="field"><span class="lbl">{{ t('diagramEditor.timelineUnit') }}</span>
            <div class="chips">
              <button class="chip" :class="{ on: !panelDays }" :title="t('diagramEditor.timelineRoundMonths')" @click="setUnit(false)">{{ t('diagramEditor.timelineMonths') }}</button>
              <button class="chip" :class="{ on: panelDays }" @click="setUnit(true)">{{ t('diagramEditor.timelineDays') }}</button>
            </div>
          </div>
          <template v-if="!panelDays">
            <div class="field two" v-if="item.kind === 'bar'">
              <label><span>{{ t('diagramEditor.timelineFrom') }}</span>
                <select :value="Math.round(item.start)" @change="setRange(+($event.target as HTMLSelectElement).value, item.end)">
                  <option v-for="o in monthOptions" :key="o.v" :value="o.v">{{ o.label }}</option>
                </select>
              </label>
              <label><span>{{ t('diagramEditor.timelineTo') }}</span>
                <select :value="Math.round(item.end) - 1" @change="setRange(item.start, +($event.target as HTMLSelectElement).value + 1)">
                  <option v-for="o in monthOptions" :key="o.v" :value="o.v" :disabled="o.v < Math.round(item.start)">{{ o.label }}</option>
                </select>
              </label>
            </div>
            <label v-else class="field"><span>{{ t('diagramEditor.timelineMonth') }}</span>
              <select :value="Math.round(item.start)" @change="setRange(+($event.target as HTMLSelectElement).value, +($event.target as HTMLSelectElement).value + 1)">
                <option v-for="o in monthOptions" :key="o.v" :value="o.v">{{ o.label }}</option>
              </select>
            </label>
          </template>
          <template v-else>
            <div class="field two" v-if="item.kind === 'bar'">
              <label><span>{{ t('diagramEditor.timelineFrom') }}</span><input type="date" :value="T.isoOf(item.start)" @change="setDate('start', ($event.target as HTMLInputElement).value)" /></label>
              <label><span>{{ t('diagramEditor.timelineToInclusive') }}</span><input type="date" :value="T.isoOf(T.lastDay(item.end))" @change="setDate('end', ($event.target as HTMLInputElement).value)" /></label>
            </div>
            <label v-else class="field"><span>{{ t('diagramEditor.timelineDay') }}</span><input type="date" :value="T.isoOf(item.start)" @change="setDate('start', ($event.target as HTMLInputElement).value)" /></label>
          </template>
          <div class="field"><span class="lbl">{{ t('diagramEditor.timelineStatus') }}</span>
            <div class="chips">
              <button v-for="st in statuses" :key="st" class="chip" :class="['st-' + st, { on: item.tags.some((tag) => T.timelineStatus(tag) === st) }]" @click="toggleStatus(st)">{{ T.spellStatus(model, st) }}</button>
            </div>
          </div>
          <label class="field"><span>{{ t('diagramEditor.timelineLane') }}</span>
            <select :value="item.lane" @change="setLane(($event.target as HTMLSelectElement).value)">
              <option :value="-1">{{ model.lanes.length ? t('diagramEditor.timelineAllLanes') : t('diagramEditor.timelineNoLane') }}</option>
              <option v-for="(l, i) in model.lanes" :key="i" :value="i">{{ l.name }}</option>
            </select>
          </label>
          <label class="field"><span>{{ t('diagramEditor.timelineDetails') }}</span>
            <textarea v-model="fDetails" rows="5" @change="saveDetails" />
          </label>
          <label class="field"><span>{{ t('diagramEditor.timelineMoreTags') }}</span><input v-model="fTags" @change="saveTags" @keydown.enter="toCanvas" /></label>
          <p class="hint">{{ t(daily ? 'diagramEditor.timelineKeysHintDays' : 'diagramEditor.timelineKeysHint') }}</p>
          <div class="row end"><button class="btn danger" @click="deleteSel">{{ t('common.delete') }}</button></div>
        </template>
        <template v-else-if="selLane !== null && selLane >= 0">
          <div class="panel-title">{{ t('diagramEditor.timelineLane') }}</div>
          <label class="field"><span>{{ t('diagramEditor.fieldName') }}</span><input v-model="fLane" @change="saveLaneName" @keydown.enter="toCanvas" /></label>
          <p class="hint">{{ t('diagramEditor.timelineLaneHint', { n: model.items.filter((x) => x.lane === selLane).length }) }}</p>
          <div class="row end">
            <button class="btn" @click="addBar(selLane!)"><Icon name="plus" :size="15" />{{ t(gantt ? 'diagramEditor.ganttAddTaskHere' : 'diagramEditor.timelineAddBarHere') }}</button>
            <button class="btn danger" @click="deleteLane">{{ t('diagramEditor.timelineDeleteLane') }}</button>
          </div>
        </template>
        <template v-else>
          <div class="panel-title">{{ p.def.value.title }}</div>
          <p class="hint">{{ t('diagramEditor.timelineHelp') }}</p>
          <p class="hint">{{ t(gantt ? 'diagramEditor.ganttCounts' : 'diagramEditor.timelineCounts', { bars: model.items.filter((x) => x.kind === 'bar').length, milestones: model.items.filter((x) => x.kind === 'milestone').length, lanes: model.lanes.length }) }}</p>
          <div v-if="model.errors.length" class="hint err">{{ model.errors.map((e) => e.message).join('\n') }}</div>
        </template>
      </aside>
    </div>
    <SourcePane ref="source" to-source="timeline.toSource" :value="p.raw.value" :checks="p.checks.value" lang="text" :plugin="p.def.value.alias" :highlight="selLines" @change="p.setRaw" @cursor="onSourceCursor" />
  </div>
</template>

<style scoped>
.te { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.att { display: flex; gap: 5px; align-items: center; font-size: 13px; color: var(--ui-muted); }
.att input { width: 82px; }
.body { flex: 1; display: grid; grid-template-columns: 1fr 300px; min-height: 0; }
.canvas { overflow: auto; background: var(--doc-bg); padding: 24px; }
/* On a phone the months would be too narrow to hit: the timeline keeps a width and scrolls */
@container sd-ed (max-width: 640px) { .canvas { padding: 12px; } .canvas > :deep(div) { min-width: 640px; } }
.panel { padding: 12px 14px; overflow: auto; background: var(--ui-side); }
.lbl { display: block; font-size: 12px; color: var(--ui-muted); margin-bottom: 4px; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.two label { min-width: 0; }
.two input { width: 100%; min-width: 0; box-sizing: border-box; }
.two label span { display: block; font-size: 12px; color: var(--ui-muted); margin-bottom: 3px; }
/* Choices: calm wells; the chosen one in the text color, weight 600, with the bar 3 px below (room for it in the row gap) */
.chips { display: flex; flex-wrap: wrap; gap: 10px 4px; padding-bottom: 6px; }
.chip { position: relative; border: 0; background: var(--ui-well); color: var(--ui-muted); border-radius: var(--ui-r-m); padding: 3px 10px; font-size: 13px; cursor: pointer; }
.chip:hover { color: var(--ui-text); }
.chip.on { color: var(--ui-text); font-weight: 600; }
.chip.on::after { content: ''; position: absolute; left: 50%; bottom: -7px; width: 16px; height: 4px; margin-left: -8px; border-radius: 2px; background: var(--ui-accent); }
.chip.on.st-risk { color: color-mix(in srgb, var(--ui-danger) 75%, var(--ui-text)); }
.chip.on.st-done { color: color-mix(in srgb, var(--ui-success) 75%, var(--ui-text)); }
.row { display: flex; gap: 6px; flex-wrap: wrap; }
.row.end { justify-content: flex-end; margin-top: 12px; }
.err { color: var(--doc-danger); white-space: pre-wrap; }
</style>
