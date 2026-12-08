// Alignment guides while dragging: snap a box to the edges and centres of its neighbours.
// Pure function, so it is testable and usable by every editor that moves boxes freely.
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
