import { nextTick } from 'vue';
import { nearest, type Box, type Dir } from '../core/spatial';

export interface ArrowSelectOptions {
  /** The selectable elements as they are on screen. */
  boxes(): Box[];
  /** The element a step starts from (none: the first one at the top left is taken). */
  from(): string | undefined;
  /** Selects `id`; `extend` (Shift held): add it to the selection instead. */
  select(id: string, extend: boolean): void;
  /** The element of `id` after the selection is shown, to scroll it into view. */
  element(id: string): Element | null | undefined;
}

/**
 * Handler of the select-by-arrow commands of a diagram editor (graph, board, timeline): the nearest element in the
 * direction becomes selected, with Shift added to the selection, and is scrolled into view.
 */
export function arrowSelect(o: ArrowSelectOptions) {
  return (dir: Dir, e?: unknown) => {
    const next = nearest(o.boxes(), o.from(), dir);
    if (next === undefined) return;
    o.select(next, !!(e as KeyboardEvent | undefined)?.shiftKey);
    nextTick(() => o.element(next)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  };
}
