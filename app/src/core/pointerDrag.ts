// Following one pointer from its pointerdown to its release: the shared part of every drag (move, resize, frame, pan).
// Plain DOM without Vue, so drawings in plugins can use it too; components use composables/usePointerDrag.ts, which also
// ends a drag when the component goes away.

export interface DragHandlers {
  /** Each move of the pointer while it is down. */
  move?(e: PointerEvent): void;
  /** The pointer was released: commit what the drag did. */
  end?(e: PointerEvent): void;
  /** The system cancelled the drag (touch gesture, dialog, pointer lost): undo what it showed, save nothing. */
  cancel?(): void;
}

/**
 * Follows the pointer of `down` until it is released (`end`) or the system cancels it (`cancel`); exactly one of them
 * runs, after which all listeners are gone. The pointer is captured on `el`, so moves keep arriving outside it. The
 * listeners sit on the window in the capture phase: they also get the events when capturing fails (synthetic events in
 * tests) and nothing on the way can stop them. Events of other pointers (a second finger) are ignored.
 *
 * Returns a function that ends the tracking without calling a handler, for an owner that goes away mid-drag.
 */
export function trackPointer(down: PointerEvent, el: Element | null, h: DragHandlers): () => void {
  const id = down.pointerId;
  try { el?.setPointerCapture(id); } catch { /* synthetic events have no active pointer */ }
  let done = false;
  const stop = () => {
    if (done) return false;
    done = true;
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    try { if (el?.hasPointerCapture(id)) el.releasePointerCapture(id); } catch { /* already released */ }
    return true;
  };
  function onMove(e: PointerEvent) { if (e.pointerId === id) h.move?.(e); }
  function onUp(e: PointerEvent) { if (e.pointerId === id && stop()) h.end?.(e); }
  function onCancel(e: PointerEvent) { if (e.pointerId === id && stop()) h.cancel?.(); }
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onCancel, true);
  return () => { stop(); };
}
