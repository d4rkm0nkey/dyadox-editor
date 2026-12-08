// Spatial selection by arrow key: which element lies "right", "up" … of the current one?
// Shared by graph, board and timeline. Pure functions, so they are testable.

export interface Box { id: string; x: number; y: number; w: number; h: number }
export type Dir = 'left' | 'right' | 'up' | 'down';

const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/**
 * Next element in direction `dir`. Weighted: distance in the direction + twice the offset across it,
 * so "right" rather hits the element at the same height than one diagonally above.
 * Without a start element: the first one at the top left. If there is nothing in that direction, the old one stays.
 */
export function nearest(boxes: Box[], fromId: string | undefined, dir: Dir): string | undefined {
  if (!boxes.length) return undefined;
  const from = boxes.find((b) => b.id === fromId);
  if (!from) return [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)[0].id;
  const c = center(from);
  let best: { id: string; score: number } | null = null;
  for (const b of boxes) {
    if (b.id === from.id) continue;
    const d = center(b);
    const dx = d.x - c.x, dy = d.y - c.y;
    const [main, cross] = dir === 'left' ? [-dx, dy] : dir === 'right' ? [dx, dy] : dir === 'up' ? [-dy, dx] : [dy, dx];
    // must lie clearly in the direction (not just a few pixels off in the same row/column)
    if (main <= (dir === 'left' || dir === 'right' ? from.w : from.h) / 2) continue;
    const score = main + 2 * Math.abs(cross);
    if (!best || score < best.score) best = { id: b.id, score };
  }
  return best?.id ?? from.id;
}

/** Elements of a shadow root/container as boxes, identified by an attribute. */
export function boxesOf(root: ParentNode, selector: string, idOf: (el: HTMLElement) => string): Box[] {
  return [...root.querySelectorAll<HTMLElement>(selector)].map((el) => {
    const r = el.getBoundingClientRect();
    return { id: idOf(el), x: r.left, y: r.top, w: r.width, h: r.height };
  }).filter((b) => b.w > 0 || b.h > 0);
}

/** Arrow key → direction */
export const DIRS: Record<string, Dir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
