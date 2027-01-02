// Drawing of the timeline and the Gantt chart, for the page and for the editor (TimelineEditor.vue). The types are in
// plugin.ts; this part is loaded when the first one is drawn.
import { parseColor, readableOn, contrastRatio } from '../../core/contrast';
import { t, translate, type MessageKey, type Params } from '../../core/i18n';
import { docLang } from '../../core/i18n/docLang';
import { canonicalKeyword } from '../../core/i18n/keywords';
import { ARROW_MARKERS } from '../graph/look';
import { BAR_H } from './look';
import {
  parseTimeline, axisOf, defaultBaseYear, describeRange, monthName, yearOf, timelineStatus, dayNumber, atDayNumber, weekday, dateAt, fromDays, today as todayPos, nextDay, parsePoint,
  STATUS_CHOICES, type TlAxis, type TlModel, type TlItem,
} from './model';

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

export interface TlLayout extends TlAxis {
  model: TlModel;
  labelW: number;
  trackW: number;
  /** Position in time → px from the left end of the track */
  x(p: number): number;
  /** px from the left end of the track → position in time */
  at(x: number): number;
}

const ROW = 30;
const PAD = 8;

interface Placed { it: TlItem; idx: number; row: number; x: number; w: number; labelOut: '' | 'right' | 'left' }

/** Distributes items over rows so that bars and their labels do not overlap; `oneEach`: every item has its own row (Gantt chart). */
function pack(items: { it: TlItem; idx: number }[], L: TlLayout, oneEach = false): Placed[] {
  const rows: number[][][] = [];
  const out: Placed[] = [];
  for (const { it, idx } of items) {
    const ms = it.kind === 'milestone';
    const x = ms ? (L.x(it.start) + L.x(it.end)) / 2 : L.x(it.start);
    const w = ms ? 0 : Math.max(3, L.x(it.end) - L.x(it.start));
    const icon = statusIcon(it.tags) ? 18 : 0;
    const tw = textWidth(it.name, 12.5, 600) + 18 + icon;
    let labelOut: Placed['labelOut'] = '';
    let a = x, b = x + w;
    if (ms) { a = x - 14; b = x + 20 + tw; if (b > L.trackW) { labelOut = 'left'; a = x - 20 - tw; b = x + 14; } else labelOut = 'right'; }
    else if (tw > w - 2) {
      if (x + w + tw <= L.trackW) { labelOut = 'right'; b = x + w + tw; } else { labelOut = 'left'; a = x - tw; }
    }
    let row = oneEach ? -1 : rows.findIndex((r) => r.every(([s, e]) => b + 6 <= s || a >= e + 6));
    if (row < 0) { row = rows.length; rows.push([]); }
    rows[row].push([a, b]);
    out.push({ it, idx, row, x, w, labelOut });
  }
  return out;
}

export function layoutFor(model: TlModel, attrs: Record<string, string>, opts: RenderOpts): TlLayout {
  // the column for the names of the areas; a Gantt chart without areas does not need it
  const labelW = opts.gantt && !model.lanes.length ? 0 : opts.width < 640 ? 92 : 148;
  const trackW = Math.max(200, opts.width - labelW);
  const axis = axisOf(model, attrs, trackW, { fit: opts.gantt, margin: opts.editable });
  const unit = axis.daily ? dayNumber : (p: number) => p;
  const u0 = unit(axis.start), px = trackW / (unit(axis.end) - u0);
  return { ...axis, model, labelW, trackW, x: (p) => (unit(p) - u0) * px, at: (x) => (axis.daily ? atDayNumber(u0 + x / px) : u0 + x / px) };
}

/** Filled arrowhead of the graphs, and a copy in the danger color for dependencies that start too early. */
const ARROW = ARROW_MARKERS.split('\n')[0];
const DEP_MARKERS = ARROW + ARROW.replace('id="m-arrow"', 'id="m-arrow-late"').replace('sd-mk-head', 'sd-mk-late');

/**
 * Dependencies "A -> B" as right-angled lines from the end of A to the start of B, below the bars.
 * x in percent like the bars, y from the drawn lanes (so only when `wrap` is in the page).
 */
function drawDeps(wrap: HTMLElement, model: TlModel, placed: Placed[], L: TlLayout, gantt = false) {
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
    if (gantt && !d.late) path = ganttDep(placed[d.from], placed[d.to], s, e, seg, arrow);
    else if (e.a > s.b) {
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

type Ends = { a: number; b: number; y: number };
/**
 * Dependency in a Gantt chart, where every item has its own row: down (or up) from the end of A and into the start of B,
 * so the line stays clear of the label to the right of A. Onto B from above if B is a milestone or has its label at the left.
 * An inner svg puts px at a place in percent.
 */
function ganttDep(A: Placed, B: Placed, s: Ends, e: Ends, seg: (x1: number, y1: number, x2: number, y2: number, arrow?: string) => string, arrow: string): string {
  const at = (x: number, d: string, mark = '') => `<svg x="${x}%" overflow="visible"><path d="${d}"${mark}/></svg>`;
  const down = e.y >= s.y, ys = s.y + BAR_H / 2, ye = e.y + BAR_H / 2;
  const ms = B.it.kind === 'milestone';
  const back = A.it.kind === 'milestone' ? 0 : Math.min(8, A.w / 2);
  const out = A.it.kind === 'milestone' ? ys + (down ? 11 : -11) : down ? s.y + BAR_H : s.y;
  if (B.labelOut === 'left' || (ms && (A.labelOut !== 'right' || B.x - A.x - A.w < 24))) {
    const dx = ms ? 0 : Math.min(8, B.w / 2), top = ms ? ye + (down ? -11 : 11) : down ? e.y : e.y + BAR_H;
    // with the label of A in the way: between the two rows instead of straight out of A
    const y = A.labelOut === 'right' ? ys + (down ? ROW / 2 : -ROW / 2) : ys;
    return (y === ys ? '' : at(s.b, `M${-back} ${out} V${y} h${back}`)) + seg(s.b, y, e.a, y) + at(e.a, `M0 ${y} h${dx} V${top}`, arrow);
  }
  // the arrowhead ends at the edge of the diamond, the line behind it at its middle
  return at(s.b, `M${-back} ${out} V${ye} h${back}`, e.a - s.b < 0.01 ? arrow : '') + (e.a - s.b < 0.01 ? '' : ms ? seg(s.b, ye, e.a, ye) + at(e.a, `M-22 ${ye} h10`, arrow) : seg(s.b, ye, e.a, ye, arrow));
}

/** Position of the today line, null = none. On an axis with days it runs through the middle of the day. */
function todayAt(attrs: Record<string, string>, daily: boolean): number | null {
  const v = attrs.today;
  if (v && canonicalKeyword('yesNo', v) === 'no') return null;
  if (v && !/^\d{4}-\d{1,2}(-\d{1,2})?$/.test(v)) return null;
  const p = v ? parsePoint(v, 0) : { start: todayPos(), end: nextDay(todayPos()), kind: 'diso' };
  if (!p) return null;
  return p.kind === 'num' || daily ? (p.start + p.end) / 2 : p.start;
}

function tipHtml(it: TlItem): string {
  const tags = it.tags.length ? `<div class="tt-tags">${it.tags.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : '';
  const det = it.details.length ? `<ul>${it.details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : '';
  return `<b>${esc(it.name)}</b><div class="tt-when">${it.kind === 'milestone' ? '◆ ' : ''}${describeRange(it.start, it.end)}</div>${tags}${det}`;
}

export interface RenderOpts { width: number; selected?: number | null; editable?: boolean; /** One row per item, and the axis follows the items (<gantt>) */ gantt?: boolean }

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
  const L = layoutFor(model, attrs, opts);
  const wrap = document.createElement('div');
  wrap.className = 'tl' + (opts.gantt ? ' gantt' : '') + (opts.editable ? ' editable' : '');
  wrap.style.setProperty('--tl-label', `${L.labelW}px`);
  // The built page does not redraw (--sd-static-min, server/build.ts): it stretches with the percentages but
  // keeps a minimum width, narrower it scrolls instead of letting labels and rows overlap
  wrap.style.minWidth = `min(${opts.width}px, var(--sd-static-min, 0px))`;
  const pct = (p: number) => `${(L.x(p) / L.trackW) * 100}%`;
  const span = (a: number, b: number) => `left:${pct(a)};width:${((L.x(b) - L.x(a)) / L.trackW) * 100}%`;

  // Header: above the years, or the months on an axis with days; below months, quarters, weeks or days
  const years: string[] = [];
  // Where the header texts are (row, from, to in px), so that the today mark can avoid them
  const taken: [number, number, number][] = [];
  const top = (a: number, b: number, texts: string[]) => {
    // a part of a month at the edge may be too narrow for its name and year: then only the name, or nothing
    const text = texts.find((s) => textWidth(s, 12.5, 700) + 8 <= L.x(b) - L.x(a)) ?? (texts.length > 1 ? '' : texts[0]);
    if (text) taken.push([0, L.x(a), L.x(a) + textWidth(text, 12.5, 700) + 8]);
    years.push(`<div class="yr" style="${span(a, b)}">${text}</div>`);
  };
  const cells: string[] = [];
  const cell = (a: number, b: number, cls: string, text: string, left = false) => {
    cells.push(`<div class="mo${cls}" style="${span(a, b)}">${text}</div>`);
    const w = textWidth(text, 11.5), x = left ? L.x(a) + 4 : (L.x(a) + L.x(b) - w) / 2;
    taken.push([1, x - 3, x + w + 3]);
  };
  const grid: string[] = [];
  const line = (p: number, cls = '') => { grid.push(`<div class="gl${cls}" style="left:${pct(p)}"></div>`); };
  const { scale, start, end } = L;
  if (L.daily) {
    for (let m = Math.floor(start + 1e-6); m < end - 1e-6; m++) {
      const a = Math.max(start, m);
      top(a, Math.min(end, m + 1), [`${monthName(m)} ${yearOf(m)}`, monthName(m)]);
      if (scale === 'week' && m > start) line(m, ' ql');
    }
    const d0 = Math.round(dayNumber(start)), d1 = Math.round(dayNumber(end)), px = L.trackW / (d1 - d0);
    const num = (n: number) => String(dateAt(fromDays(n)).d);
    // Days with their number, weeks with that of their Monday; too narrow for that, only every second or fourth Monday has one
    const days = scale === 'day' && px >= textWidth('30', 11.5) + 3;
    const nth = [1, 2, 4, 8, 16].find((k) => k * 7 * px >= textWidth('30', 11.5) + 8) ?? 16;
    for (let n = d0, k = 0; n < d1; n++) {
      const wd = weekday(n);
      if (wd === 0 && n > d0) line(fromDays(n), scale === 'day' ? ' ql' : '');
      else if (scale === 'day' && n > d0 && px >= 6) line(fromDays(n));
      if (scale === 'day' && wd >= 5) grid.push(`<div class="we" style="${span(fromDays(n), fromDays(n + 1))}"></div>`);
      if (days) cell(fromDays(n), fromDays(n + 1), wd >= 5 ? ' d we' : ' d', num(n));
      else if (wd === 0 && k++ % nth === 0) cell(fromDays(n), fromDays(Math.min(d1, n + 7 * nth)), ' w', num(n), true);
    }
  } else {
    for (let m = start; m < end;) { const e = Math.min(end, (yearOf(m) + 1) * 12); top(m, e, [String(yearOf(m))]); m = e; }
    const quarters = scale !== 'month';
    for (let m = start; m < end && scale !== 'year'; m++) {
      if (quarters) {
        if (m % 3 !== 0 && m !== start) continue;
        cell(m, Math.min(end, m - (m % 3) + 3), ' q', `Q${Math.floor((m % 12) / 3) + 1}`);
      } else cell(m, m + 1, m % 12 === 0 ? ' jan' : '', monthName(m));
    }
    for (let m = start + 1; m < end; m++) {
      if ((quarters && m % 3 !== 0) || (scale === 'year' && m % 12 !== 0)) continue;
      line(m, m % 12 === 0 ? ' yl' : m % 3 === 0 ? ' ql' : '');
    }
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
    // milestones above the bars; in a Gantt chart every item has its row, in the order they are written
    // (milestones for all areas stay together)
    const own = !!opts.gantt && !(laneIdx === -1 && model.lanes.length);
    const ms = own ? [] : pack(list.filter((x) => x.it.kind === 'milestone'), L);
    const msRows = ms.length ? Math.max(...ms.map((p) => p.row)) + 1 : 0;
    const bars = pack(own ? list : list.filter((x) => x.it.kind === 'bar'), L, own).map((p) => ({ ...p, row: p.row + msRows }));
    const rows = Math.max(1, msRows + (bars.length ? Math.max(...bars.map((p) => p.row - msRows)) + 1 : 0));
    const h = PAD * 2 + rows * ROW - (ROW - BAR_H);
    for (const p of [...ms, ...bars]) placed[p.idx] = p;
    const body = [...ms, ...bars].map((p) => outLabelPos(barHtml(p), p)).join('');
    return `<div class="lane ${cls}" data-lane="${laneIdx}"><div class="ln"><span>${esc(name)}</span></div>`
      + `<div class="track" style="height:${h}px">${body}</div></div>`;
  };

  const lanes: string[] = [];
  const global = model.items.filter((x) => x.lane === -1);
  if (global.length || !model.lanes.length) lanes.push(band(model.lanes.length ? dt('views.timelineAllLanes') : '', -1, opts.gantt && !model.lanes.length ? 's1 lane-all' : 'lane-all'));
  model.lanes.forEach((l, i) => lanes.push(band(l.name, i, `s${(i % 4) + 1}`)));

  // Milestones before the first lane apply to all: vertical line across all bands
  const vlines = model.lanes.length
    ? global.filter((x) => x.kind === 'milestone').map((it) => `<div class="vl" style="left:${((L.x(it.start) + L.x(it.end)) / 2 / L.trackW) * 100}%"></div>`).join('')
    : '';
  const ti = todayAt(attrs, L.daily);
  let today = '';
  if (ti !== null && ti >= start && ti <= end) {
    // The mark goes into the year row right of the line, otherwise to the first free place: left of it, in the
    // month row, behind the year number the line runs through; never past the right edge
    const label = dt('views.timelineToday');
    const x = L.x(ti), w = textWidth(label, 10.5, 700) + 6;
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

  // other children stay: the buttons of the page and the editor are there before this part has loaded
  host.querySelector('.tl')?.remove();
  host.prepend(wrap);
  readableBars(wrap);
  drawDeps(wrap, model, placed, L, opts.gantt);
  return L;
}
