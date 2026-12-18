// Timeline (roadmap, release plan, project plan): items as bars over months, milestones,
// lanes as bands. Available through a description with "extends: timeline" in components/.
// It is edited in the timeline editor (TimelineEditor.vue): dragging changes exactly one line.
import { registerPlugin, type PluginDef } from '../../core/registry';
import { parseColor, readableOn, contrastRatio } from '../../core/contrast';
import { t, translate, type MessageKey, type Params } from '../../core/i18n';
import { docLang } from '../../core/i18n/docLang';
import { canonicalKeyword, spellKeyword } from '../../core/i18n/keywords';
import { ARROW_MARKERS } from '../graph/look';
import { parseTimeline, visibleRange, defaultBaseYear, describeRange, monthName, yearOf, timelineStatus, STATUS_CHOICES, type TlModel, type TlItem } from './model';

/** Text inside the diagram: in the document language, like the rest of the page. */
const dt = (key: MessageKey, params?: Params) => translate(docLang(), key, params);

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const slug = (t: string) => t.toLowerCase().replace(/\s+/g, '-');

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, size: number, weight = 400): number {
  if (!measureCtx && typeof document !== 'undefined') measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * size * 0.56;
  measureCtx.font = `${weight} ${size}px Barlow, system-ui, -apple-system, "Segoe UI", sans-serif`;
  return measureCtx.measureText(text).width;
}

/** Status tags with their own look (canonical forms). Other tags only show in the tooltip. */
const STATUS_ICON: Record<string, string> = { done: '✓', risk: '!', critical: '!', blocked: '!' };
/** Status choices of the editor in canonical form; write them with spellStatus() from ./model. */
export const STATUS_DEFAULTS: string[] = [...STATUS_CHOICES];
/** Icon of the first status tag with an icon, or ''. */
const statusIcon = (tags: string[]) => tags.map((x) => STATUS_ICON[timelineStatus(x) ?? '']).find(Boolean) ?? '';
/**
 * CSS classes of the tags: `t-<tag>` as written (documented for own CSS, also for German aliases) and
 * `t-<canonical>` for status tags (built-in CSS, e.g. `.t-in-progress`).
 */
function tagClasses(tags: string[]): string {
  const out = new Set<string>();
  for (const x of tags) { out.add(`t-${slug(x)}`); const c = timelineStatus(x); if (c) out.add(`t-${c}`); }
  return [...out].join(' ');
}

export interface TlLayout {
  model: TlModel;
  first: number;
  months: number;
  labelW: number;
  trackW: number;
  monthPx: number;
}

const ROW = 30;
const BAR_H = 24;
const PAD = 8;

interface Placed { it: TlItem; idx: number; row: number; x: number; w: number; labelOut: '' | 'right' | 'left' }

/** Distributes items over rows so that bars and their labels do not overlap. */
function pack(items: { it: TlItem; idx: number }[], L: TlLayout): Placed[] {
  const rows: number[][][] = [];
  const out: Placed[] = [];
  for (const { it, idx } of items) {
    const ms = it.kind === 'milestone';
    const x = ms ? ((it.start + it.end) / 2 - L.first) * L.monthPx : (it.start - L.first) * L.monthPx;
    const w = ms ? 0 : Math.max(3, (it.end - it.start) * L.monthPx);
    const icon = statusIcon(it.tags) ? 18 : 0;
    const tw = textWidth(it.name, 12.5, 600) + 18 + icon;
    let labelOut: Placed['labelOut'] = '';
    let a = x, b = x + w;
    if (ms) { a = x - 14; b = x + 20 + tw; if (b > L.trackW) { labelOut = 'left'; a = x - 20 - tw; b = x + 14; } else labelOut = 'right'; }
    else if (tw > w - 2) {
      if (x + w + tw <= L.trackW) { labelOut = 'right'; b = x + w + tw; } else { labelOut = 'left'; a = x - tw; }
    }
    let row = rows.findIndex((r) => r.every(([s, e]) => b + 6 <= s || a >= e + 6));
    if (row < 0) { row = rows.length; rows.push([]); }
    rows[row].push([a, b]);
    out.push({ it, idx, row, x, w, labelOut });
  }
  return out;
}

export function layoutFor(model: TlModel, attrs: Record<string, string>, width: number): TlLayout {
  const { first, last } = visibleRange(model, attrs);
  const months = last - first + 1;
  const labelW = width < 640 ? 92 : 148;
  const trackW = Math.max(200, width - labelW);
  return { model, first, months, labelW, trackW, monthPx: trackW / months };
}

/** Filled arrowhead of the graphs, and a copy in the danger color for dependencies that start too early. */
const ARROW = ARROW_MARKERS.split('\n')[0];
const DEP_MARKERS = ARROW + ARROW.replace('id="m-arrow"', 'id="m-arrow-late"').replace('sd-mk-head', 'sd-mk-late');

/**
 * Dependencies "A -> B" as right-angled lines from the end of A to the start of B, below the bars.
 * x in percent like the bars, y from the drawn lanes (so only when `wrap` is in the page).
 */
function drawDeps(wrap: HTMLElement, model: TlModel, placed: Placed[], L: TlLayout) {
  if (!model.deps.length || !wrap.isConnected) return;
  const pos = (idx: number) => {
    const p = placed[idx];
    const lane = wrap.querySelector<HTMLElement>(`.lane[data-lane="${p.it.lane}"]`)!;
    return { a: (p.x / L.trackW) * 100, b: ((p.x + p.w) / L.trackW) * 100, y: lane.offsetTop + PAD + p.row * ROW };
  };
  const seg = (x1: number, y1: number, x2: number, y2: number, arrow = '') => `<line x1="${x1}%" y1="${y1}" x2="${x2}%" y2="${y2}"${arrow}/>`;
  const lines = model.deps.map((d) => {
    const s = pos(d.from), e = pos(d.to);
    const arrow = ` marker-end="url(#${d.late ? 'm-arrow-late' : 'm-arrow'})"`;
    let path: string;
    if (e.a > s.b) {
      // gap: out of the end of A, across in the middle, into the start of B
      const mid = (s.b + e.a) / 2, ys = s.y + BAR_H / 2, ye = e.y + BAR_H / 2;
      path = seg(s.b, ys, mid, ys) + seg(mid, ys, mid, ye) + seg(mid, ye, e.a, ye, arrow);
    } else {
      // B starts at or before the end of A: straight down (or up) from the end of A onto B
      const down = e.y >= s.y;
      path = seg(s.b, down ? s.y + BAR_H : s.y, s.b, down ? e.y : e.y + BAR_H, arrow);
    }
    const title = d.late ? `<title>${esc(dt('views.timelineLate', { from: model.items[d.from].name, to: model.items[d.to].name }))}</title>` : '';
    return `<g class="dep${d.late ? ' late' : ''}">${title}${path}</g>`;
  });
  wrap.querySelector('.over')!.insertAdjacentHTML('beforeend', `<svg class="deps"><defs>${DEP_MARKERS}</defs>${lines.join('')}</svg>`);
}

function todayIndex(attrs: Record<string, string>, baseYear: number, now = new Date()): number | null {
  const v = attrs.today;
  if (v && canonicalKeyword('yesNo', v) === 'no') return null;
  if (v) {
    const m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(v);
    if (m) return +m[1] * 12 + +m[2] - 1 + (m[3] ? (+m[3] - 1) / 30 : 0.5);
    void baseYear;
    return null;
  }
  return now.getFullYear() * 12 + now.getMonth() + (now.getDate() - 1) / 30;
}

function tipHtml(it: TlItem): string {
  const tags = it.tags.length ? `<div class="tt-tags">${it.tags.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : '';
  const det = it.details.length ? `<ul>${it.details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : '';
  return `<b>${esc(it.name)}</b><div class="tt-when">${it.kind === 'milestone' ? '◆ ' : ''}${describeRange(it.start, it.end)}</div>${tags}${det}`;
}

export interface RenderOpts { width: number; selected?: number | null; editable?: boolean }

/** Draws the timeline into `host`. Returns the layout (for the editor). */
/**
 * Text on full bars: white or dark, whichever is readable on the lane's color.
 * The colors come from the theme, a fixed text color does not fit all of them.
 */
function readableBars(wrap: HTMLElement) {
  if (!wrap.isConnected) return;
  for (const bar of wrap.querySelectorAll<HTMLElement>('.bar')) {
    const bg = parseColor(getComputedStyle(bar).backgroundColor);
    if (!bg || bg[3] <= 0.9) continue;
    const text = readableOn(bg);
    // Medium tones (e.g. blue) reach 4.5 : 1 with neither white nor dark text: then darken the bar
    if (contrastRatio(text === '#fff' ? [255, 255, 255] : [22, 24, 29], bg) < 4.5) {
      bar.style.setProperty('--bar-text', '#fff');
      bar.style.background = 'color-mix(in srgb, var(--lane) 78%, #000)';
    } else bar.style.setProperty('--bar-text', text);
  }
}

export function renderTimeline(host: HTMLElement | ShadowRoot, raw: string, attrs: Record<string, string>, opts: RenderOpts): TlLayout {
  const model = parseTimeline(raw, defaultBaseYear(attrs));
  const L = layoutFor(model, attrs, opts.width);
  const wrap = document.createElement('div');
  wrap.className = 'tl' + (opts.editable ? ' editable' : '');
  wrap.style.setProperty('--tl-label', `${L.labelW}px`);
  // The built page does not redraw (--sd-static-min, server/build.ts): it stretches with the percentages but
  // keeps a minimum width, narrower it scrolls instead of letting labels and rows overlap
  wrap.style.minWidth = `min(${opts.width}px, var(--sd-static-min, 0px))`;
  const pct = (m: number) => `${((m - L.first) / L.months) * 100}%`;

  // Header: years and months or quarters
  const years: string[] = [];
  // Where the header texts are (row, from, to in px), so that the today mark can avoid them
  const taken: [number, number, number][] = [];
  for (let m = L.first; m < L.first + L.months;) {
    const y = yearOf(m);
    const end = Math.min(L.first + L.months, (y + 1) * 12);
    const x = (m - L.first) * L.monthPx;
    taken.push([0, x, x + textWidth(String(y), 12.5, 700) + 8]);
    years.push(`<div class="yr" style="left:${pct(m)};width:${((end - m) / L.months) * 100}%">${y}</div>`);
    m = end;
  }
  // Division of the axis: attribute scale, else months if they have room, then quarters, then only years
  const scale = canonicalKeyword('timelineScale', attrs.scale ?? '') ?? (L.monthPx >= 34 ? 'month' : L.monthPx >= 8 ? 'quarter' : 'year');
  const quarters = scale !== 'month';
  const cells: string[] = [];
  const cell = (m: number, end: number, cls: string, text: string) => {
    cells.push(`<div class="mo${cls}" style="left:${pct(m)};width:${((end - m) / L.months) * 100}%">${text}</div>`);
    const c = ((m + end) / 2 - L.first) * L.monthPx, half = textWidth(text, 11.5) / 2 + 3;
    taken.push([1, c - half, c + half]);
  };
  for (let m = L.first; m < L.first + L.months && scale !== 'year'; m++) {
    if (quarters) {
      if (m % 3 !== 0 && m !== L.first) continue;
      cell(m, Math.min(L.first + L.months, m - (m % 3) + 3), ' q', `Q${Math.floor((m % 12) / 3) + 1}`);
    } else cell(m, m + 1, m % 12 === 0 ? ' jan' : '', monthName(m));
  }
  const grid: string[] = [];
  for (let m = L.first + 1; m < L.first + L.months; m++) {
    if ((quarters && m % 3 !== 0) || (scale === 'year' && m % 12 !== 0)) continue;
    grid.push(`<div class="gl${m % 12 === 0 ? ' yl' : m % 3 === 0 ? ' ql' : ''}" style="left:${pct(m)}"></div>`);
  }

  const sel = opts.selected ?? null;
  const placed: Placed[] = [];
  const barHtml = (p: Placed) => {
    const it = p.it;
    const st = tagClasses(it.tags);
    const status = statusIcon(it.tags);
    const icon = status ? `<span class="ic">${status}</span>` : '';
    const top = PAD + p.row * ROW;
    const cls = `${st}${sel === p.idx ? ' sel' : ''}`;
    if (it.kind === 'milestone') {
      return `<div class="ms ${cls}" data-i="${p.idx}" style="left:${(p.x / L.trackW) * 100}%;top:${top}px">`
        + `<span class="dia"></span><span class="lbl ${p.labelOut}">${esc(it.name)}</span></div>`;
    }
    const out = p.labelOut ? `<span class="lbl out ${p.labelOut} ${st}">${icon}${esc(it.name)}</span>` : '';
    return `<div class="bar ${cls}" data-i="${p.idx}" style="left:${(p.x / L.trackW) * 100}%;width:${(p.w / L.trackW) * 100}%;top:${top}px">`
      + (p.labelOut ? '' : `<span class="lbl">${icon}${esc(it.name)}</span>`)
      + (opts.editable ? '<span class="hd l"></span><span class="hd r"></span>' : '') + `</div>${out}`;
  };
  const outLabelPos = (html: string, p: Placed) => {
    if (!p.labelOut || p.it.kind === 'milestone') return html;
    const top = PAD + p.row * ROW;
    const style = p.labelOut === 'right'
      ? `left:${((p.x + p.w + 6) / L.trackW) * 100}%;top:${top}px`
      : `right:${((L.trackW - p.x + 6) / L.trackW) * 100}%;top:${top}px`;
    return html.replace('<span class="lbl out', `<span data-i="${p.idx}" style="${style}" class="lbl out`);
  };

  const band = (name: string, laneIdx: number, cls: string) => {
    const list = model.items.map((it, idx) => ({ it, idx })).filter((x) => x.it.lane === laneIdx);
    const ms = pack(list.filter((x) => x.it.kind === 'milestone'), L);
    const msRows = ms.length ? Math.max(...ms.map((p) => p.row)) + 1 : 0;
    const bars = pack(list.filter((x) => x.it.kind === 'bar'), L).map((p) => ({ ...p, row: p.row + msRows }));
    const rows = Math.max(1, msRows + (bars.length ? Math.max(...bars.map((p) => p.row - msRows)) + 1 : 0));
    const h = PAD * 2 + rows * ROW - (ROW - BAR_H);
    for (const p of [...ms, ...bars]) placed[p.idx] = p;
    const body = [...ms, ...bars].map((p) => outLabelPos(barHtml(p), p)).join('');
    return `<div class="lane ${cls}" data-lane="${laneIdx}"><div class="ln"><span>${esc(name)}</span></div>`
      + `<div class="track" style="height:${h}px">${body}</div></div>`;
  };

  const lanes: string[] = [];
  const global = model.items.filter((x) => x.lane === -1);
  if (global.length || !model.lanes.length) lanes.push(band(model.lanes.length ? dt('views.timelineAllLanes') : '', -1, 'lane-all'));
  model.lanes.forEach((l, i) => lanes.push(band(l.name, i, `s${(i % 4) + 1}`)));

  // Milestones before the first lane apply to all: vertical line across all bands
  const vlines = model.lanes.length
    ? global.filter((x) => x.kind === 'milestone').map((it) => `<div class="vl" style="left:${pct((it.start + it.end) / 2)}"></div>`).join('')
    : '';
  const ti = todayIndex(attrs, model.baseYear);
  let today = '';
  if (ti !== null && ti >= L.first && ti <= L.first + L.months) {
    // The mark goes into the year row right of the line, otherwise to the first free place: left of it, in the
    // month row, behind the year number the line runs through; never past the right edge
    const label = dt('views.timelineToday');
    const x = (ti - L.first) * L.monthPx, w = textWidth(label, 10.5, 700) + 6;
    const free = ([row, a]: number[]) => x + a + w <= L.trackW && !taken.some(([r, s, e]) => r === row && x + a < e && x + a + w > s);
    const behindYear = taken.filter(([r, s, e]) => !r && s <= x && x < e).map(([, , e]) => [0, e - x]);
    const [row, a] = [[0, 3], [0, -w - 3], [1, 3], [1, -w - 3], ...behindYear].find(free) ?? [0, -w - 3];
    today = `<div class="today" style="left:${pct(ti)}"><span style="left:${a}px;top:${row ? 22 : 2}px">${esc(label)}</span></div>`;
  }

  const errors = model.errors.length ? `<div class="sd-err">${model.errors.map((e) => esc(e.message)).join('<br>')}</div>` : '';
  const empty = !model.items.length && !model.lanes.length
    ? `<div class="empty">${esc(t('views.timelineEmpty'))}</div>` : '';

  wrap.innerHTML = `<div class="head"><div class="ln"></div><div class="scale"><div class="yrs">${years.join('')}</div><div class="mos">${cells.join('')}</div></div></div>`
    + `<div class="lanes">${lanes.join('')}<div class="over"><div class="grid">${grid.join('')}</div>${vlines}${today}</div></div>${errors}${empty}`;

  const tip = document.createElement('div');
  tip.className = 'sd-tip';
  tip.hidden = true;
  wrap.appendChild(tip);
  wrap.addEventListener('pointermove', (ev) => {
    const el = (ev.target as HTMLElement).closest?.('[data-i]') as HTMLElement | null;
    if (!el || wrap.classList.contains('dragging')) { tip.hidden = true; return; }
    tip.innerHTML = tipHtml(model.items[+el.dataset.i!]);
    tip.hidden = false;
    const r = wrap.getBoundingClientRect();
    const x = ev.clientX - r.left + 14;
    tip.style.left = `${Math.max(4, Math.min(x, wrap.clientWidth - tip.offsetWidth - 4))}px`;
    // no room below (the frame clips) → show above the pointer
    const y = ev.clientY - r.top;
    tip.style.top = `${y + 16 + tip.offsetHeight > wrap.clientHeight ? Math.max(0, y - tip.offsetHeight - 10) : y + 16}px`;
  });
  wrap.addEventListener('pointerleave', () => { tip.hidden = true; });

  host.replaceChildren(wrap);
  readableBars(wrap);
  drawDeps(wrap, model, placed, L);
  return L;
}

export const TIMELINE_CSS = `
:host { display: block; }
.tl { position: relative; font-family: var(--doc-font); color: var(--doc-text); font-size: 12.5px; user-select: none; }
.head { display: grid; grid-template-columns: var(--tl-label) 1fr; border-bottom: 1px solid var(--doc-border); }
.scale { position: relative; height: 40px; }
.yrs, .mos { position: absolute; left: 0; right: 0; height: 20px; }
.yrs { top: 0; } .mos { top: 20px; }
.yr { position: absolute; top: 0; height: 20px; font-weight: 700; padding-left: 4px; box-sizing: border-box; border-left: 1px solid var(--doc-border); color: var(--doc-text); }
.mo { position: absolute; top: 0; height: 20px; text-align: center; color: var(--doc-muted); font-size: 11.5px; line-height: 20px; overflow: hidden; }
.lanes { position: relative; }
.lane { display: grid; grid-template-columns: var(--tl-label) 1fr; border-bottom: 1px solid var(--doc-border); --lane: var(--doc-primary); }
.lane.s1 { --lane: var(--doc-series-1, var(--doc-primary)); }
.lane.s2 { --lane: var(--doc-series-2, var(--doc-system)); }
.lane.s3 { --lane: var(--doc-series-3, var(--doc-success)); }
.lane.s4 { --lane: var(--doc-series-4, var(--doc-warning)); }
.lane.lane-all { --lane: var(--doc-text); }
.ln { padding: 10px 10px 8px 2px; font-weight: 650; display: flex; gap: 8px; align-items: flex-start; min-width: 0; }
.lane .ln::before { content: ''; flex: none; width: 4px; align-self: stretch; border-radius: 2px; background: var(--lane); }
.lane-all .ln::before { display: none; }
.ln span { overflow-wrap: anywhere; }
.track { position: relative; z-index: 1; }
.over { position: absolute; top: 0; bottom: 0; left: var(--tl-label); right: 0; pointer-events: none; }
.grid { position: absolute; inset: 0; }
.gl { position: absolute; top: 0; bottom: 0; border-left: 1px solid color-mix(in srgb, var(--doc-border) 55%, transparent); }
.gl.ql { border-left-color: var(--doc-border); }
.gl.yl { border-left: 1.5px solid var(--doc-muted); }
.vl { position: absolute; top: 0; bottom: 0; border-left: 1.5px dashed var(--doc-text); opacity: .45; }
.deps { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.dep line { stroke: var(--doc-muted); stroke-width: 1.5; stroke-linecap: square; }
.dep.late line { stroke: var(--doc-danger); pointer-events: stroke; }
.sd-mk-head { fill: var(--doc-muted); } .sd-mk-late { fill: var(--doc-danger); }
.today { position: absolute; top: -40px; bottom: 0; border-left: 2px solid color-mix(in srgb, var(--doc-danger) 80%, transparent); z-index: 0; }
.today span { position: absolute; white-space: nowrap; font-size: 10.5px; line-height: 16px; font-weight: 700; color: var(--doc-danger); background: var(--doc-bg); padding: 0 3px; border-radius: 3px; }

.bar { position: absolute; height: ${BAR_H}px; box-sizing: border-box; border-radius: var(--doc-radius-s); padding: 0 8px; display: flex; align-items: center;
  background: var(--lane); color: var(--bar-text, #fff); border: 1.5px solid color-mix(in srgb, var(--lane) 70%, #000); overflow: hidden; }
.bar .lbl, .lbl.out { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; line-height: ${BAR_H}px; }
.lbl.out { position: absolute; height: ${BAR_H}px; color: var(--doc-text); }
.ic { display: inline-block; margin-right: 5px; font-weight: 800; }
/* Status (canonical classes, see tagClasses) */
.bar.t-planned, .bar.t-idea, .bar.t-open { background: color-mix(in srgb, var(--lane) 14%, var(--doc-bg)); color: var(--doc-text); border-style: dashed; border-color: var(--lane); }
.bar.t-done { background: color-mix(in srgb, var(--lane) 45%, var(--doc-bg)); border-color: transparent; color: var(--doc-text); }
.bar.t-risk, .bar.t-critical, .bar.t-blocked { box-shadow: 0 0 0 2px var(--doc-danger); }
/* On full bars the red frame shows the risk; the icon itself stays readable in the text color */
.lbl.out.t-risk .ic, .lbl.out.t-critical .ic, .lbl.out.t-blocked .ic,
.bar.t-planned.t-risk .ic, .bar.t-done.t-risk .ic { color: var(--doc-danger); }
.lbl.out.t-done .ic { color: var(--doc-success); }

.ms { position: absolute; height: ${BAR_H}px; display: flex; align-items: center; }
.dia { position: absolute; left: -8px; width: 14px; height: 14px; transform: rotate(45deg); background: var(--lane); border: 1.5px solid var(--doc-bg); box-shadow: 0 0 0 1px var(--lane); }
.ms.t-done .dia { background: var(--doc-bg); }
.ms .lbl { position: absolute; left: 20px; white-space: nowrap; font-weight: 650; line-height: ${BAR_H}px;
  -webkit-text-stroke: 4px var(--doc-bg); paint-order: stroke fill; }
.ms .lbl.left { left: auto; right: 20px; }

.editable .bar, .editable .ms { cursor: grab; }
.editable .hd { position: absolute; top: 0; bottom: 0; width: 7px; cursor: ew-resize; }
.editable .hd.l { left: 0; } .editable .hd.r { right: 0; }
.editable .track { cursor: copy; }
/* A finger drags entries and their ends instead of scrolling; the ends are wide enough for it */
.editable :is(.bar, .ms, .hd) { touch-action: none; }
@media (pointer: coarse) { .editable .hd { width: 16px; } }
.sel.bar, .sel .dia { outline: 2.5px solid var(--doc-text); outline-offset: 2px; }
.dragging, .dragging * { cursor: grabbing !important; }
.drag-info { position: absolute; z-index: 40; pointer-events: none; background: var(--doc-text); color: var(--doc-bg); border-radius: var(--doc-radius-s);
  padding: 5px 9px; font-size: 12px; line-height: 1.35; white-space: nowrap; box-shadow: 0 4px 14px rgba(0,0,0,.2); }
.drag-info b { display: block; font-weight: 650; } .drag-info span { opacity: .75; font-size: 11px; }
.dragging .sd-tip { display: none; }
.lane.drop { background: color-mix(in srgb, var(--doc-primary) 7%, transparent); }

.empty, .sd-err { padding: 10px 2px; color: var(--doc-muted); }
.sd-err { color: var(--doc-danger); font: 12px var(--doc-font-mono); }
.sd-tip { position: absolute; z-index: 30; pointer-events: none; background: var(--doc-text); color: var(--doc-bg);
  font: 12px/1.45 var(--doc-font); padding: 7px 10px; border-radius: var(--doc-radius-s); max-width: 320px; box-shadow: 0 4px 14px rgba(0,0,0,.2); }
.sd-tip b { font-weight: 650; }
.sd-tip .tt-when { opacity: .8; }
.sd-tip .tt-tags span { display: inline-block; margin: 3px 4px 0 0; padding: 0 6px; border-radius: 999px; border: 1px solid currentColor; font-size: 11px; opacity: .85; }
.sd-tip ul { margin: 4px 0 0; padding-left: 16px; }
@media print { .today, .sd-tip { display: none; } }
`;

const timelinePlugin: PluginDef = {
  name: 'sd-timeline',
  alias: 'timeline',
  get title() { return t('views.timelineTitle'); },
  icon: 'timeline',
  get description() { return t('views.timelineDescription'); },
  get useWhen() { return t('views.timelineUseWhen'); },
  get syntax() {
    return [
      { code: t('views.timelineSyntaxLane'), text: t('views.timelineSyntaxLaneText') },
      { code: t('views.timelineSyntaxBar'), text: t('views.timelineSyntaxBarText') },
      { code: t('views.timelineSyntaxStatus'), text: t('views.timelineSyntaxStatusText') },
      { code: t('views.timelineSyntaxDetail'), text: t('views.timelineSyntaxDetailText') },
      { code: t('views.timelineSyntaxMilestone'), text: t('views.timelineSyntaxMilestoneText') },
      { code: t('views.timelineSyntaxDependency'), text: t('views.timelineSyntaxDependencyText') },
      { code: 'year="2026"', text: t('views.timelineSyntaxYearText') },
      { code: 'from="2026-01" to="2027-06"', text: t('views.timelineSyntaxFromToText') },
      { code: t('views.timelineSyntaxToday'), text: t('views.timelineSyntaxTodayText') },
      { code: 'scale="quarter"', text: t('views.timelineSyntaxScaleText') },
    ];
  },
  editor: 'timeline',
  textContent: true,
  validate: (raw, attrs) => {
    const m = parseTimeline(raw, defaultBaseYear(attrs));
    return [...m.errors.map((e) => ({ line: e.line, message: e.text })), ...m.warnings.map((w) => ({ line: w.line, message: w.text, severity: 'warning' as const }))];
  },
  get attributes() {
    return {
      year: { label: t('views.timelineAttrYear'), type: 'number' as const, help: t('views.timelineAttrYearHelp') },
      from: { label: t('views.timelineAttrFrom'), type: 'text' as const, help: t('views.timelineAttrFromHelp') },
      to: { label: t('views.timelineAttrTo'), type: 'text' as const, help: t('views.timelineAttrToHelp') },
      today: { label: t('views.timelineAttrToday'), type: 'text' as const, help: t('views.timelineAttrTodayHelp') },
      scale: { label: t('views.timelineAttrScale'), type: 'enum' as const, values: ['month', 'quarter', 'year'].map((v) => spellKeyword('timelineScale', v, docLang())), help: t('views.timelineAttrScaleHelp') },
    };
  },
  /** Example to insert: in the document language, because it ends up in the page. */
  get template() { return dt('views.timelineTemplate'); },
  css: TIMELINE_CSS,
  render(ctx) {
    const el = ctx.el as HTMLElement & { __tlRO?: ResizeObserver; __tlW?: number };
    const draw = () => {
      const w = el.clientWidth || el.parentElement?.clientWidth || 860;
      el.__tlW = w;
      renderTimeline(ctx.root, ctx.raw, ctx.attrs, { width: w });
    };
    draw();
    el.__tlRO?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      el.__tlRO = new ResizeObserver(() => { if (Math.abs((el.clientWidth || 0) - (el.__tlW ?? 0)) > 16) draw(); });
      el.__tlRO.observe(el);
    }
  },
};
registerPlugin(timelinePlugin);
