// Simple orthogonal edge routes around boxes: straight, L-shaped or Z-shaped.
// Used where ELK delivers no route: one end was moved by hand, swimlanes, tree layout.
// Pure computation, so it can be tested.
import { STEP_SIZE } from './steps';

export interface Rect { x: number; y: number; w: number; h: number }
export interface P { x: number; y: number }

/** Distance that lines keep from other boxes. */
const M = 10;
/** Distance of the connection points from the corners of a box. */
const INSET = 12;
const BEND = 200;
const OFF_AXIS = 40;

const T = (r: Rect): Rect => ({ x: r.y, y: r.x, w: r.h, h: r.w });
const TP = (p: P): P => ({ x: p.y, y: p.x });

/** Does the axis-parallel segment p–q cross the inside of r (enlarged by M)? */
export function segmentHits(p: P, q: P, r: Rect, m = M): boolean {
  const x1 = Math.min(p.x, q.x), x2 = Math.max(p.x, q.x), y1 = Math.min(p.y, q.y), y2 = Math.max(p.y, q.y);
  return x2 > r.x - m && x1 < r.x + r.w + m && y2 > r.y - m && y1 < r.y + r.h + m;
}

function clear(pts: P[], obstacles: Rect[]): boolean {
  for (let i = 0; i < pts.length - 1; i++) for (const o of obstacles) if (segmentHits(pts[i], pts[i + 1], o)) return false;
  return true;
}

function length(pts: P[]): number {
  let l = 0;
  for (let i = 0; i < pts.length - 1; i++) l += Math.abs(pts[i + 1].x - pts[i].x) + Math.abs(pts[i + 1].y - pts[i].y);
  return l;
}

/** Candidates on [lo, hi]: desired value, middle and just next to each obstacle. */
function candidates(lo: number, hi: number, want: number, obstacles: Rect[], axis: 'x' | 'y'): number[] {
  if (hi < lo) return [];
  const out = new Set<number>([Math.min(hi, Math.max(lo, want)), (lo + hi) / 2, lo, hi]);
  for (const o of obstacles) {
    const a = axis === 'x' ? o.x : o.y, s = axis === 'x' ? o.w : o.h;
    for (const v of [a - M - 2, a + s + M + 2]) if (v >= lo && v <= hi) out.add(v);
  }
  // Only the closest ones: keeps the search fast even while dragging (recomputed every frame)
  return [...out].sort((p, q) => Math.abs(p - want) - Math.abs(q - want)).slice(0, 8);
}

interface Cand { pts: P[]; cost: number }

/**
 * Routes leaving a vertically (top/bottom): straight, Z (vertical–horizontal–vertical)
 * and L (vertical, then horizontal into the side of b).
 */
function verticalFamily(a: Rect, b: Rect, obstacles: Rect[]): Cand[] {
  const out: Cand[] = [];
  const acx = a.x + a.w / 2, bcx = b.x + b.w / 2;
  const down = b.y >= a.y + a.h;
  const up = b.y + b.h <= a.y;
  const xa = candidates(a.x + INSET, a.x + a.w - INSET, acx, obstacles, 'x');
  const add = (pts: P[], bends: number) => {
    if (!clear(pts, obstacles)) return;
    out.push({ pts, cost: bends * BEND + length(pts) + 0.3 * (Math.abs(pts[0].x - acx) + Math.abs(pts[pts.length - 1].x - bcx)) });
  };
  if (down || up) {
    const ya = down ? a.y + a.h : a.y, yb = down ? b.y : b.y + b.h;
    // straight
    const lo = Math.max(a.x, b.x) + INSET, hi = Math.min(a.x + a.w, b.x + b.w) - INSET;
    for (const x of candidates(lo, hi, (acx + bcx) / 2, obstacles, 'x')) add([{ x, y: ya }, { x, y: yb }], 0);
    // Z
    const y1 = Math.min(ya, yb) + 14, y2 = Math.max(ya, yb) - 14;
    const ym = candidates(y1, y2, (ya + yb) / 2, obstacles, 'y');
    const xb = candidates(b.x + INSET, b.x + b.w - INSET, bcx, obstacles, 'x');
    for (const x1 of xa) for (const x2 of xb) for (const y of ym) {
      if (Math.abs(x1 - x2) < 1) continue;
      add([{ x: x1, y: ya }, { x: x1, y }, { x: x2, y }, { x: x2, y: yb }], 2);
    }
  }
  // L: vertically out of a, horizontally into the side of b
  const yc = candidates(b.y + INSET, b.y + b.h - INSET, b.y + b.h / 2, obstacles, 'y');
  for (const x of xa) {
    const left = x < b.x - M, right = x > b.x + b.w + M;
    if (!left && !right) continue;
    for (const y of yc) {
      const ya = y > a.y + a.h ? a.y + a.h : y < a.y ? a.y : NaN;
      if (Number.isNaN(ya)) continue;
      add([{ x, y: ya }, { x, y }, { x: left ? b.x : b.x + b.w, y }], 1);
    }
  }
  // Only where nothing else fits (boxes side by side with others between them): U, out of the same side of both
  // and around what lies between
  if (!out.length) for (const below of [true, false]) {
    const ya = below ? a.y + a.h : a.y, yb = below ? b.y + b.h : b.y, edge = below ? Math.max(ya, yb) + 14 : Math.min(ya, yb) - 14;
    const ys = candidates(below ? edge : edge - BEND, below ? edge + BEND : edge, edge, obstacles, 'y');
    for (const x1 of xa) for (const x2 of candidates(b.x + INSET, b.x + b.w - INSET, bcx, obstacles, 'x')) for (const y of ys) add([{ x: x1, y: ya }, { x: x1, y }, { x: x2, y }, { x: x2, y: yb }], 2);
  }
  return out;
}

/**
 * Best orthogonal route from a to b that crosses none of the `obstacles`; null if there is none.
 * `direction` is the main direction of the diagram: routes leaving in this direction are preferred.
 */
export function orthoRoute(a: Rect, b: Rect, obstacles: Rect[], direction: 'DOWN' | 'RIGHT' = 'DOWN'): P[] | null {
  const vert = verticalFamily(a, b, obstacles);
  const horiz = verticalFamily(T(a), T(b), obstacles.map(T)).map((c) => ({ pts: c.pts.map(TP), cost: c.cost }));
  const all = [
    ...vert.map((c) => ({ ...c, cost: c.cost + (direction === 'DOWN' ? 0 : OFF_AXIS) })),
    ...horiz.map((c) => ({ ...c, cost: c.cost + (direction === 'RIGHT' ? 0 : OFF_AXIS) })),
  ];
  if (!all.length) return null;
  all.sort((p, q) => p.cost - q.cost);
  return all[0].pts;
}

/**
 * How far a self-loop reaches out of its box and how far apart its ends are; each further loop on the same
 * box is LOOP_STEP larger in both.
 */
const LOOP = 32, LOOP_SPAN = 32, LOOP_STEP = 12;

/**
 * Connection from a box to itself (`k` = how many loops on this box came before): a loop on the side that
 * the main direction leaves free, right when the diagram runs downwards, on top when it runs to the right.
 * `label` is the preferred center for a label of size lw × lh, just outside the loop.
 */
export function selfLoop(r: Rect, direction: 'DOWN' | 'RIGHT', k: number, lw: number, lh: number): { pts: P[]; label: P } {
  // Distance between both ends fixed, so the loop looks the same on small and large boxes
  const d = LOOP + k * LOOP_STEP, half = (len: number) => Math.min(len / 2 - 4, (LOOP_SPAN + k * LOOP_STEP) / 2);
  if (direction === 'RIGHT') {
    const cx = r.x + r.w / 2, y = r.y - d;
    return { pts: [{ x: cx - half(r.w), y: r.y }, { x: cx - half(r.w), y }, { x: cx + half(r.w), y }, { x: cx + half(r.w), y: r.y }], label: { x: cx, y: y - 4 - lh / 2 } };
  }
  const cy = r.y + r.h / 2, x = r.x + r.w + d;
  return { pts: [{ x: r.x + r.w, y: cy - half(r.h) }, { x, y: cy - half(r.h) }, { x, y: cy + half(r.h) }, { x: r.x + r.w, y: cy + half(r.h) }], label: { x: x + 4 + lw / 2, y: cy } };
}

/**
 * Room beside box r that its self-loops (their label sizes, w = 0 without label) need, where selfLoop
 * draws them; the layout keeps it free of other boxes.
 */
export function loopArea(r: Rect, direction: 'DOWN' | 'RIGHT', labels: { w: number; h: number }[]): Rect {
  const reach = LOOP + (labels.length - 1) * LOOP_STEP + 4, span = LOOP_SPAN + (labels.length - 1) * LOOP_STEP;
  if (direction === 'RIGHT') {
    const w = Math.max(span, ...labels.map((l) => l.w)), h = labels.reduce((s, l) => s + l.h, 0);
    return { x: r.x + r.w / 2 - w / 2, y: r.y - reach - h, w, h: reach + h };
  }
  const w = Math.max(0, ...labels.map((l) => l.w)), h = Math.max(span, labels.reduce((s, l) => s + l.h, 0));
  return { x: r.x + r.w, y: r.y + r.h / 2 - h / 2, w: reach + w, h };
}

/** Does the edge a → b run against the main direction (target lies entirely before the source)? */
export function isBackEdge(a: Rect, b: Rect, direction: 'DOWN' | 'RIGHT'): boolean {
  return direction === 'RIGHT' ? b.x + b.w <= a.x : b.y + b.h <= a.y;
}

/** Distance between parallel segments of different edges that would otherwise lie on top of each other. */
export const SEP = 8;
/** Length from which two segments on the same line count as lying on top of each other. */
const MIN_SHARED = 14;

export interface EdgeRoute { from: string; to: string; pts: P[] }

/** Axis along which segment p–q is shifted ('y' for horizontal, 'x' for vertical), null if slanted or empty. */
const across = (p: P, q: P): 'x' | 'y' | null => {
  const dx = Math.abs(q.x - p.x), dy = Math.abs(q.y - p.y);
  return dy < 0.5 && dx >= 0.5 ? 'y' : dx < 0.5 && dy >= 0.5 ? 'x' : null;
};

/** Do the segments p–q and r–s lie on the same line and share more than MIN_SHARED? */
function coincide(p: P, q: P, r: P, s: P): boolean {
  const ax = across(p, q);
  if (!ax || ax !== across(r, s) || Math.abs(p[ax] - r[ax]) > 1.5) return false;
  const along = ax === 'y' ? 'x' : 'y';
  return Math.min(Math.max(p[along], q[along]), Math.max(r[along], s[along])) - Math.max(Math.min(p[along], q[along]), Math.min(r[along], s[along])) > MIN_SHARED;
}

/**
 * Moves segments that lie on a segment of an earlier edge by SEP sideways (the neighbouring segments stretch
 * along, so the route stays orthogonal). Edges that share exactly their source or exactly their target are left
 * together: a common trunk into one box or out of one box reads as one fork. An end stays on the side of its box
 * (at least INSET from the corners), and no moved segment enters a box; if no shift fits, the segment stays.
 */
export function separateRoutes(edges: EdgeRoute[], boxes: Map<string, Rect>): void {
  const lies = (pts: P[], i: number, others: EdgeRoute[]) =>
    others.some((f) => f.pts.slice(0, -1).some((r, m) => coincide(pts[i], pts[i + 1], r, f.pts[m + 1])));
  const onSide = (p: P, r: Rect | undefined, ax: 'x' | 'y') => !r || (p[ax] >= r[ax] + INSET && p[ax] <= r[ax] + (ax === 'x' ? r.w : r.h) - INSET);
  edges.forEach((e, j) => {
    const earlier = edges.slice(0, j).filter((f) => (f.from === e.from) === (f.to === e.to));
    for (let i = 0; i < e.pts.length - 1; i++) {
      const ax = across(e.pts[i], e.pts[i + 1]);
      if (!ax || !lies(e.pts, i, earlier)) continue;
      for (const d of [SEP, -SEP, 2 * SEP, -2 * SEP]) {
        const pts = e.pts.map((p, n) => (n === i || n === i + 1 ? { ...p, [ax]: p[ax] + d } : p));
        const last = pts.length - 1;
        if ((i === 0 && !onSide(pts[0], boxes.get(e.from), ax)) || (i + 1 === last && !onSide(pts[last], boxes.get(e.to), ax))) continue;
        // The moved segment and its neighbours must stay outside every box (touching a border is fine)
        const changed = [i - 1, i, i + 1].filter((n) => n >= 0 && n < last);
        if (changed.some((n) => [...boxes.values()].some((r) => segmentHits(pts[n], pts[n + 1], r, -1)))) continue;
        if (lies(pts, i, edges.filter((f) => f !== e))) continue;
        e.pts = pts;
        break;
      }
    }
  });
}

/** Point where a route crosses one drawn below it, with the axis along which the upper route runs there. */
export interface Crossing extends P { along: 'x' | 'y' }

/** Distance a crossing keeps from the ends of both segments: closer, the gap would swallow a corner or an end. */
const CROSS_MARGIN = 6;

/**
 * Drawing order and crossings: longer routes first, so the shorter one lies on top. For each route the points where
 * it crosses a route drawn before it, inside a segment of both: a fork or T-junction (a bend or end on the other
 * line) and lines that only touch do not count.
 */
export function layerRoutes(routes: P[][]): { order: number[]; over: Crossing[][] } {
  const order = routes.map((_, i) => i).sort((a, b) => length(routes[b]) - length(routes[a]));
  const inside = (v: number, a: number, b: number) => v > Math.min(a, b) + CROSS_MARGIN && v < Math.max(a, b) - CROSS_MARGIN;
  const over = routes.map(() => [] as Crossing[]);
  order.forEach((i, n) => {
    for (const j of order.slice(0, n)) for (let s = 0; s < routes[i].length - 1; s++) for (let u = 0; u < routes[j].length - 1; u++) {
      const [p, q, r, t] = [routes[i][s], routes[i][s + 1], routes[j][u], routes[j][u + 1]];
      const ax = across(p, q);
      if (!ax || across(r, t) !== (ax === 'x' ? 'y' : 'x')) continue;
      // ax 'x' = vertical segment of the upper route at p.x, crossing a horizontal one at r.y
      const c = ax === 'x' ? { x: p.x, y: r.y } : { x: r.x, y: p.y };
      const along = ax === 'x' ? 'y' : 'x';
      if (inside(c[along], p[along], q[along]) && inside(c[ax], r[ax], t[ax])) over[i].push({ ...c, along });
    }
  });
  return { order, over };
}

/** Number of bends of a route. */
export function bends(pts: P[]): number {
  return Math.max(0, pts.length - 2);
}

/**
 * Type scale of all diagrams (graphs and the sequence diagram): size in px and weight of an element's title, its kind
 * line, its description and of edge labels. Labels are measured with it, so measured and drawn sizes stay the same.
 */
export const FONT = {
  title: { size: 13, weight: 600 },
  kind: { size: 10.5, weight: 600 },
  desc: { size: 12, weight: 400 },
  label: { size: 11.5, weight: 500 },
  // the guard of a transition label, in monospace: a size smaller looks as large as the text around it
  guard: { size: 10.5, weight: 400 },
} as const;
/** Font size of edge labels in px (line height 1.3, padding 2px 4px: see .sd-edge-label). */
export const LABEL_FONT = FONT.label.size;
/** Widest edge label in px, padding included. */
export const LABEL_MAX = 220;
/** Width of a text in px. */
export type Measure = (s: string) => number;
/** Rough width where no canvas measures (tests). */
const estimate: Measure = (s) => s.length * 6.2;

/** Pieces of a label that stay on one line: a bracket group, a number with its unit, a word with a lone mark or slash after it. */
function chunks(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const last = out[out.length - 1];
    if (last !== undefined && (depth > 0 || /^[\p{P}\p{S}]+$/u.test(w) || (/\d$/.test(last) && /^(%|‰|[\p{L}µ]{1,3}\.?)$/u.test(w)))) out[out.length - 1] += ' ' + w;
    else out.push(w);
    depth = Math.max(0, depth + (w.match(/[([]/g)?.length ?? 0) - (w.match(/[)\]]/g)?.length ?? 0));
  }
  return out;
}

/**
 * Lines of a label at most `max` px wide, as even as possible: the fewest lines, then the narrowest width that still
 * needs no more. A piece wider than a line breaks at its spaces, a word wider than a line anywhere.
 */
export function wrapLabel(text: string, measure: Measure, max: number): string[] {
  const cut = (w: string) => [...w].reduce((out, ch) => {
    if (out[out.length - 1] && measure(out[out.length - 1] + ch) > max) out.push('');
    out[out.length - 1] += ch;
    return out;
  }, ['']);
  const pieces = chunks(text).flatMap((c) => (measure(c) <= max ? [c] : c.split(' ').flatMap((w) => (measure(w) <= max ? [w] : cut(w)))));
  /** Greedy lines at most `width` wide, undefined if a piece does not fit. */
  const fill = (width: number) => {
    const lines: string[] = [];
    for (const p of pieces) {
      const joined = lines.length ? `${lines[lines.length - 1]} ${p}` : '';
      if (joined && measure(joined) <= width) lines[lines.length - 1] = joined;
      else if (measure(p) <= width) lines.push(p);
      else return undefined;
    }
    return lines;
  };
  const n = fill(max)!.length;
  let lo = 0, hi = max;
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if ((fill(mid)?.length ?? Infinity) <= n) hi = mid; else lo = mid; }
  return fill(hi)!;
}

/**
 * Size and lines of an edge label as drawn (LABEL_FONT, at most LABEL_MAX wide). `lead` is the room before the text
 * (step mark, see steps.ts).
 */
export function labelSize(text: string, measure: Measure = estimate, lead = 0): { w: number; h: number; lines: string[] } {
  const lines = text ? wrapLabel(text, measure, LABEL_MAX - 8 - lead) : [];
  const h = Math.max(lead && STEP_SIZE, lines.length * LABEL_FONT * 1.3);
  return { w: Math.ceil(lead + Math.max(0, ...lines.map(measure))) + 8, h: Math.ceil(h) + 4, lines };
}

/** Part of a transition label, drawn in its own style (class sd-label-<part>, fonts in draw.ts). */
export type TransitionPart = 'event' | 'guard' | 'action';
export interface Run { text: string; part: TransitionPart }

/** Parts of a transition label "event [guard] / action", each optional; the brackets and the slash stay in the text. */
export function transitionRuns(text: string): Run[] {
  const m = /^([^[/]*?)\s*(\[[^\]]*\])?\s*(\/.*)?$/s.exec(text.trim());
  const parts: [TransitionPart, string | undefined][] = m ? [['event', m[1]], ['guard', m[2]], ['action', m[3]]] : [['event', text]];
  return parts.filter(([, t]) => t).map(([part, t]) => ({ part, text: t! }));
}

/**
 * Size and lines of a transition label as drawn, each part measured in its own font (`measure`, spaces in the event's):
 * a part wraps on its own, its first line goes on in the line before where it fits.
 */
export function transitionSize(text: string, measure: Record<TransitionPart, Measure>): { w: number; h: number; lines: string[]; runs: Run[][] } {
  const runs: Run[][] = [];
  const width = (l: Run[]) => l.reduce((s, r) => s + measure[r.part](r.text), 0) + (l.length - 1) * measure.event(' ');
  for (const r of transitionRuns(text)) wrapLabel(r.text, measure[r.part], LABEL_MAX - 8).forEach((line, i) => {
    const run = { text: line, part: r.part }, last = runs[runs.length - 1];
    if (i === 0 && last && width([...last, run]) <= LABEL_MAX - 8) last.push(run);
    else runs.push([run]);
  });
  return { w: Math.ceil(Math.max(0, ...runs.map(width))) + 8, h: Math.ceil(runs.length * LABEL_FONT * 1.3) + 4, lines: runs.map((l) => l.map((r) => r.text).join(' ')), runs };
}

export interface LabelItem {
  pts: P[]; w: number; h: number;
  /** Index of the label's own route in `lines` of placeLabels: not an obstacle for it */
  line?: number;
}

const overlapArea = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Distance a label keeps from both ends of its route: off the arrowhead and the border of the box. */
const LABEL_END = 10;
/** Room a label keeps from boxes and other labels. */
const LABEL_GAP = 2;
/** Half the width of a line as an obstacle for labels. */
const LINE_HALF = 1;
/** Distance its line keeps from the side of a label moved off center. */
const LABEL_SIDE = 12;
/** Distance between a label beside its line and the line. */
const LABEL_BESIDE = 3;

/**
 * Places all labels of a diagram together, each centered on its own line: on the longest segment that holds it
 * (its extent along the segment, clear of the route's ends), else in the middle of the longest segment. A label
 * that would cover an obstacle (box, group title), a label placed already or one of the `lines` (other routes, group
 * borders) moves along its line: another spot on the segment, then another segment, then off center with the line
 * still running through it. If no free spot is found, the one with the smallest overlap wins. `beside`: a label on a
 * vertical segment stands beside it first, right of a downward line, so the line stays whole and needs only the label's height.
 */
export function placeLabels(items: LabelItem[], obstacles: Rect[], lines: P[][] = [], beside = false): P[] {
  const strokes = lines.map((pts) => pts.slice(0, -1).map((p, j): Rect => {
    const q = pts[j + 1];
    return { x: Math.min(p.x, q.x) - LINE_HALF, y: Math.min(p.y, q.y) - LINE_HALF, w: Math.abs(q.x - p.x) + 2 * LINE_HALF, h: Math.abs(q.y - p.y) + 2 * LINE_HALF };
  }));
  const placed: Rect[] = [];
  const out: P[] = new Array(items.length);
  // Long labels first: they have the fewest free spots
  const order = items.map((_, i) => i).sort((a, b) => items[b].w * items[b].h - items[a].w * items[a].h);
  for (const i of order) {
    const { pts, w, h, line } = items[i];
    const crossing = strokes.flatMap((st, n) => (n === line ? [] : st));
    const total = pts.slice(1).reduce((s, q, j) => s + Math.hypot(q.x - pts[j].x, q.y - pts[j].y), 0);
    let before = 0;
    const segs = pts.slice(0, -1).map((p, j) => {
      const q = pts[j + 1], dx = Math.abs(q.x - p.x), dy = Math.abs(q.y - p.y), len = Math.hypot(dx, dy);
      // Half the label's extent along the segment; the range for its center keeps it inside the segment and clear of the route's ends
      const half = len && (dx * w + dy * h) / (2 * len), s0 = before;
      before += len;
      // `off` moves the center across the segment
      const at = (d: number, off = 0): P => ({ x: p.x + ((q.x - p.x) * d - (q.y - p.y) * off) / len, y: p.y + ((q.y - p.y) * d + (q.x - p.x) * off) / len });
      const side = len && Math.max(0, (dx * h + dy * w) / (2 * len) - LABEL_SIDE);
      const clear = beside && dy > dx ? w / 2 + LABEL_BESIDE : 0;
      return { len, at, side, clear, lo: Math.max(half, LABEL_END + half - s0), hi: Math.min(len - half, total - s0 - LABEL_END - half) };
    }).filter((s) => s.len > 0).sort((s, t) => t.len - s.len);
    const along = segs.filter((s) => s.lo <= s.hi).flatMap((s) => [0.5, 0.35, 0.65, 0.2, 0.8, 0, 1].map((f) => ({ s, d: s.lo + (s.hi - s.lo) * f })));
    const cands = [
      ...along.filter(({ s }) => s.clear).flatMap(({ s, d }) => [s.at(d, -s.clear), s.at(d, s.clear)]),
      ...along.map(({ s, d }) => s.at(d)),
      ...segs.map((s) => s.at(s.len / 2)),
      // Last resort: off center, its line still runs through it (a narrow lane, a group border close beside the line)
      ...along.flatMap(({ s, d }) => [1, -1, 0.5, -0.5].map((k) => s.at(d, k * s.side))),
    ];
    let best = cands[0] ?? pts[0], bestCost = Infinity;
    for (const c of cands) {
      const box = { x: c.x - w / 2 - LABEL_GAP, y: c.y - h / 2 - LABEL_GAP, w: w + 2 * LABEL_GAP, h: h + 2 * LABEL_GAP };
      let cost = 0;
      for (const o of [...obstacles, ...crossing]) cost += overlapArea(box, o) * 2;
      for (const o of placed) cost += overlapArea(box, o) * 3;
      // The canvas ends at the left and top: anything cut off there counts as covered
      cost += (Math.max(0, -box.x) * box.h + Math.max(0, -box.y) * box.w) * 4;
      if (cost < bestCost) { best = c; bestCost = cost; }
      if (cost === 0) break;
    }
    out[i] = best;
    placed.push({ x: best.x - w / 2, y: best.y - h / 2, w, h });
  }
  return out;
}
