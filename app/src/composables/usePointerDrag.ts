import { getCurrentInstance, onBeforeUnmount } from 'vue';
import { trackPointer, type DragHandlers } from '../core/pointerDrag';

/**
 * Drags in a component: `startDrag(down, el, handlers)` follows the pointer like trackPointer (core/pointerDrag.ts),
 * and a drag still running when the component goes away is ended without calling its handlers.
 */
export function usePointerDrag() {
  const running = new Set<() => void>();
  if (getCurrentInstance()) onBeforeUnmount(() => { for (const stop of [...running]) stop(); running.clear(); });
  return function startDrag(down: PointerEvent, el: Element | null, h: DragHandlers): () => void {
    const stop: () => void = trackPointer(down, el, {
      move: h.move,
      end: (e) => { running.delete(stop); h.end?.(e); },
      cancel: () => { running.delete(stop); h.cancel?.(); },
    });
    running.add(stop);
    return () => { running.delete(stop); stop(); };
  };
}
