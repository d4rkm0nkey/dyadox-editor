// Space above and below block widgets of the live preview.
//
// CodeMirror measures the height of a block widget without its vertical margins. Every margin
// shifted the height map: mouse positions (hover tooltips, clicks next to the text) and jumps then
// hit the wrong line. Therefore the space is padding in an outer wrapper; the visible
// element (border, background) sits inside it and keeps its class.

/** Wrapper with top/bottom padding around `inner` (pixels). */
export function spaced(inner: HTMLElement, top: number, bottom: number): HTMLElement {
  const outer = document.createElement('div');
  outer.className = 'cm-lp-spacer';
  outer.style.padding = `${top}px 0 ${bottom}px`;
  outer.appendChild(inner);
  return outer;
}
