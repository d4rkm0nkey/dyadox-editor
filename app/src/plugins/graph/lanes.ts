// Swimlanes: top-level groups become continuous bands (lanes).
// ELK only determines the order along the flow (position on the flow axis); the lane
// determines the cross position. If two steps in a lane lie at the same height, they go into
// a second track of the lane. Pure computation, so it can be tested.
import type { Rect } from './route';

export interface LaneNode { id: string; w: number; h: number; lane: string; flow: number }
export interface LaneLayout { rects: Map<string, Rect>; lanes: Map<string, Rect> }

/** Width of the label column (lr) or height of the header row (tb) */
export const LANE_HEAD = { lr: 120, tb: 40 };
const GAP_FLOW = 40;     // minimum distance between two steps in the same track
const GAP_CROSS = 18;    // distance between tracks
const PAD_CROSS = 22;    // padding of the lane across the flow
const PAD_FLOW = 24;     // padding before the first and after the last step

/**
 * @param nodes   steps with size, lane and position on the flow axis (from ELK)
 * @param order   order of the lanes (as in the text)
 * @param dir     'lr' = flow to the right, lanes stacked; 'tb' = flow downwards, lanes side by side
 * @param origin  top left corner of the whole
 */
export function layoutLanes(nodes: LaneNode[], order: string[], dir: 'lr' | 'tb', origin = { x: 0, y: 0 }): LaneLayout {
  const lr = dir === 'lr';
  // sizes along / across the flow
  const len = (n: LaneNode) => (lr ? n.w : n.h);
  const thick = (n: LaneNode) => (lr ? n.h : n.w);
  const head = lr ? LANE_HEAD.lr : LANE_HEAD.tb;

  // normalize the flow axis to 0, header in front
  const minFlow = nodes.length ? Math.min(...nodes.map((n) => n.flow)) : 0;
  const flowStart = head + PAD_FLOW;
  const flowOf = (n: LaneNode) => flowStart + (n.flow - minFlow);
  const flowEnd = nodes.length ? Math.max(...nodes.map((n) => flowOf(n) + len(n))) + PAD_FLOW : flowStart + 160;

  const lanes = [...order, ...[...new Set(nodes.map((n) => n.lane))].filter((l) => !order.includes(l))];
  const rects = new Map<string, Rect>();
  const laneRects = new Map<string, Rect>();
  const fitted = lanes.map((lane) => {
    const inLane = nodes.filter((n) => n.lane === lane).sort((a, b) => a.flow - b.flow);
    // Tracks: each step goes into the first track where it fits behind the last one
    const tracks: { end: number; thick: number; items: LaneNode[] }[] = [];
    for (const n of inLane) {
      const f = flowOf(n);
      let t = tracks.find((tr) => tr.end + GAP_FLOW <= f);
      if (!t) { t = { end: -Infinity, thick: 0, items: [] }; tracks.push(t); }
      t.items.push(n);
      t.end = f + len(n);
      t.thick = Math.max(t.thick, thick(n));
    }
    const inner = tracks.reduce((s, t) => s + t.thick, 0) + GAP_CROSS * Math.max(0, tracks.length - 1);
    return { lane, tracks, inner };
  });
  // Lanes with as many tracks are equally thick (the thickest of them): only a lane with more tracks stands out
  const sizeFor = new Map<number, number>();
  for (const { tracks, inner } of fitted) sizeFor.set(tracks.length, Math.max(sizeFor.get(tracks.length) ?? 70, inner + 2 * PAD_CROSS));
  let cross = 0;
  for (const { lane, tracks, inner } of fitted) {
    const size = sizeFor.get(tracks.length)!;
    // tracks centered in the lane
    let c = cross + (size - inner) / 2;
    for (const t of tracks) {
      for (const n of t.items) {
        const offset = c + (t.thick - thick(n)) / 2;
        const f = flowOf(n);
        rects.set(n.id, lr ? { x: origin.x + f, y: origin.y + offset, w: n.w, h: n.h } : { x: origin.x + offset, y: origin.y + f, w: n.w, h: n.h });
      }
      c += t.thick + GAP_CROSS;
    }
    laneRects.set(lane, lr ? { x: origin.x, y: origin.y + cross, w: flowEnd, h: size } : { x: origin.x + cross, y: origin.y, w: size, h: flowEnd });
    cross += size;
  }
  return { rects, lanes: laneRects };
}

/** Which lane contains the point? (for dragging in the editor) */
export function laneAt(lanes: Map<string, Rect>, x: number, y: number, dir: 'lr' | 'tb'): string | undefined {
  for (const [id, r] of lanes) {
    if (dir === 'lr' ? y >= r.y && y < r.y + r.h : x >= r.x && x < r.x + r.w) return id;
  }
  return undefined;
}
