// Look shared by the drawing, the edges and the legend: outlines of shapes, arrowheads, line style.
import type { GraphStyle } from './drawTypes';
import type { Marker } from './spec';

/**
 * Outlines drawn behind the text: path for the node's size in px (so ends and waves keep their size on any box),
 * padding that keeps the text inside. Fill and line come from --n-fill and --n-line like the border of a box.
 */
export const NODE_SHAPES: Record<string, { pad: string; path(w: number, h: number): string }> = {
  // pointed ends instead of a diamond: the text needs only 2 × 10 px more width, a diamond doubles the box
  hexagon: { pad: '10px 24px', path: (w, h) => { const t = Math.min(14, h / 2); return `M${t},.5H${w - t}L${w - .5},${h / 2}L${w - t},${h - .5}H${t}L.5,${h / 2}Z`; } },
  // the second part is the lower edge of the lid
  cylinder: { pad: '23px 15px 12px', path: (w, h) => { const a = `A${w / 2 - .5},7.5 0 0`; return `M.5,8${a} 1 ${w - .5},8V${h - 8}${a} 1 .5,${h - 8}ZM.5,8${a} 0 ${w - .5},8`; } },
  // lying cylinder, seen from the side: the right end shows its cap
  queue: { pad: '10px 30px 10px 22px', path: (w, h) => { const a = `A7.5,${h / 2 - .5} 0 0`; return `M8,.5H${w - 8}${a} 1 ${w - 8},${h - .5}H8${a} 1 8,.5ZM${w - 8},.5${a} 0 ${w - 8},${h - .5}`; } },
  // head above a body with round shoulders
  person: { pad: '33px 15px 10px', path: (w, h) => `M${w / 2 - 10},10.5a10,10 0 1 0 20,0a10,10 0 1 0 -20,0ZM12.5,22H${w - 12.5}A12,12 0 0 1 ${w - .5},34V${h - 6.5}`
    + `A6,6 0 0 1 ${w - 6.5},${h - .5}H6.5A6,6 0 0 1 .5,${h - 6.5}V34A12,12 0 0 1 12.5,22Z` },
  // a sheet with a wavy lower edge
  document: { pad: '10px 15px 17px', path: (w, h) => `M.5,.5H${w - .5}V${h - 6}C${w * 2 / 3},${h - 20} ${w / 3},${h + 8} .5,${h - 6}Z` },
};

/** Arrowheads shared by graphs and the sequence diagram: a small filled triangle for synchronous and default, an open angle for asynchronous and optional (dashed). */
export const ARROW_MARKERS = `<marker id="m-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0,0.6 L10,5 L0,9.4 z" class="sd-mk-head"/></marker>
  <marker id="m-arrow-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M2,1 L9,5 L2,9" class="sd-mk-line"/></marker>`;

export const MARKER_DEFS = `<defs>
  ${ARROW_MARKERS}
  <marker id="m-triangle-open" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="13" markerHeight="13" orient="auto-start-reverse"><path d="M1,1 L11,6 L1,11 z" class="sd-mk-open"/></marker>
  <marker id="m-diamond" viewBox="0 0 14 10" refX="13" refY="5" markerWidth="14" markerHeight="10" orient="auto-start-reverse"><path d="M1,5 L7,1 L13,5 L7,9 z" class="sd-mk-fill"/></marker>
  <marker id="m-one" viewBox="0 0 14 14" refX="13" refY="7" markerWidth="14" markerHeight="14" orient="auto-start-reverse"><path d="M1,7 L13,7 M6,1 L6,13" class="sd-mk-open" fill="none"/></marker>
  <marker id="m-crowfoot" viewBox="0 0 14 14" refX="13" refY="7" markerWidth="14" markerHeight="14" orient="auto-start-reverse"><path d="M1,7 L13,7 M13,1 L1,7 L13,13" class="sd-mk-open" fill="none"/></marker>
  <marker id="m-diamond-open" viewBox="0 0 14 10" refX="13" refY="5" markerWidth="14" markerHeight="10" orient="auto-start-reverse"><path d="M1,5 L7,1 L13,5 L7,9 z" class="sd-mk-open"/></marker>
  <filter id="sd-sketch" filterUnits="userSpaceOnUse" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".02" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="4"/></filter>
</defs>`;

/** Line style and arrowheads of an edge, also for its sample in the legend. */
export function lineLook(p: SVGPathElement, st: ReturnType<GraphStyle['edge']>) {
  p.setAttribute('class', 'sd-edge-line' + (st.dashed ? ' sd-dashed' : ''));
  // a dashed arrow is asynchronous or optional: open angle instead of the filled triangle
  const mk = (m: Marker) => `url(#m-${m}${m === 'arrow' && st.dashed ? '-open' : ''})`;
  if (st.end && st.end !== 'none') p.setAttribute('marker-end', mk(st.end));
  if (st.start && st.start !== 'none') p.setAttribute('marker-start', mk(st.start));
}
