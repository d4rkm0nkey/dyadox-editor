// Alignment guides while dragging, and the "align"/"distribute" commands: pure functions on boxes,
// so they are testable and usable by every editor that moves boxes freely.
import type { Box } from './spatial';

type Rect = Pick<Box, 'x' | 'y' | 'w' | 'h'>;

/**
 * Correction that aligns `r` with the nearest left/centre/right (top/middle/bottom) of one of `others`, per axis,
 * if it lies within `tol` pixels. `x`/`y` is where to draw the guide line; undefined if that axis does not snap.
 */
export function snapToNeighbours(r: Rect, others: Rect[], tol = 6): { dx: number; dy: number; x?: number; y?: number } {
  const axis = (p: number, s: number, get: (o: Rect) => [number, number]) => {
    let best: { d: number; at: number } | undefined;
    for (const o of others) {
      const [op, os] = get(o);
      for (const at of [op, op + os / 2, op + os]) {
        for (const m of [p, p + s / 2, p + s]) {
          const d = at - m;
          if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at };
        }
      }
    }
    return best;
  };
  const sx = axis(r.x, r.w, (o) => [o.x, o.w]), sy = axis(r.y, r.h, (o) => [o.y, o.h]);
  return { dx: sx?.d ?? 0, dy: sy?.d ?? 0, x: sx?.at, y: sy?.at };
}

export type Arrange = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'spreadX' | 'spreadY';

/**
 * New positions for "align" and "distribute": align the boxes on the edge or centre of their bounding box, or
 * spread them (at least three) between the outermost two with equal gaps. Only boxes that change are returned.
 */
export function arrange(boxes: Box[], how: Arrange): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {};
  const set = (b: Box, x: number, y: number) => { x = Math.round(x); y = Math.round(y); if (x !== b.x || y !== b.y) out[b.id] = { x, y }; };
  if (how === 'spreadX' || how === 'spreadY') {
    if (boxes.length < 3) return out;
    const h = how === 'spreadX', pos = (b: Box) => (h ? b.x : b.y), size = (b: Box) => (h ? b.w : b.h);
    const s = [...boxes].sort((a, b) => pos(a) - pos(b));
    const last = s[s.length - 1];
    const gap = (pos(last) + size(last) - pos(s[0]) - s.reduce((n, b) => n + size(b), 0)) / (s.length - 1);
    let at = pos(s[0]);
    for (const b of s) { set(b, h ? at : b.x, h ? b.y : at); at += size(b) + gap; }
    return out;
  }
  const x1 = Math.min(...boxes.map((b) => b.x)), x2 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.min(...boxes.map((b) => b.y)), y2 = Math.max(...boxes.map((b) => b.y + b.h));
  for (const b of boxes) {
    const x = how === 'left' ? x1 : how === 'center' ? (x1 + x2 - b.w) / 2 : how === 'right' ? x2 - b.w : b.x;
    const y = how === 'top' ? y1 : how === 'middle' ? (y1 + y2 - b.h) / 2 : how === 'bottom' ? y2 - b.h : b.y;
    set(b, x, y);
  }
  return out;
}
