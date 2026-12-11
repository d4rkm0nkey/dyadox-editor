// One connection: line (straight, routed or curved), arrowheads, label, halo where lines cross.
import type { GEdge } from './model';
import type { Crossing } from './route';
import type { GraphStyle, Interaction, LabelLayout, Rect } from './drawTypes';
import { lineLook } from './look';
import { splitStep } from './steps';

function clip(r: Rect, tx: number, ty: number): [number, number] {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const sx = (r.w / 2 + 2) / Math.abs(dx || 1e-9), sy = (r.h / 2 + 2) / Math.abs(dy || 1e-9);
  const s = Math.min(sx, sy);
  return [cx + dx * s, cy + dy * s];
}

/** Straight connection from border to border; several edges between the same boxes are offset sideways. */
export function straight(a: Rect, b: Rect, k: number): { x: number; y: number }[] {
  const ac = [a.x + a.w / 2, a.y + a.h / 2], bc = [b.x + b.w / 2, b.y + b.h / 2];
  const len = Math.hypot(bc[0] - ac[0], bc[1] - ac[1]) || 1;
  const nx = -(bc[1] - ac[1]) / len, ny = (bc[0] - ac[0]) / len;
  const off = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 14;
  const [x1, y1] = clip(a, bc[0] + nx * off, bc[1] + ny * off);
  const [x2, y2] = clip(b, ac[0] + nx * off, ac[1] + ny * off);
  return [{ x: x1 + nx * off, y: y1 + ny * off }, { x: x2 + nx * off, y: y2 + ny * off }];
}

export function drawEdge(svg: SVGSVGElement, e: GEdge, a: Rect, b: Rect, k: number, style: GraphStyle, it?: Interaction, route?: { pts: { x: number; y: number }[]; label?: { x: number; y: number }; curve?: boolean }, radius?: number, halo: Crossing[] = [], lab?: LabelLayout) {
  const st = style.edge(e.arrow);
  const ac = [a.x + a.w / 2, a.y + a.h / 2], bc = [b.x + b.w / 2, b.y + b.h / 2];
  // Offset several edges between the same nodes sideways
  const len = Math.hypot(bc[0] - ac[0], bc[1] - ac[1]) || 1;
  const nx = -(bc[1] - ac[1]) / len, ny = (bc[0] - ac[0]) / len;
  const off = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 14;
  const [x1, y1] = clip(a, bc[0] + nx * off, bc[1] + ny * off);
  const [x2, y2] = clip(b, ac[0] + nx * off, ac[1] + ny * off);
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('class', 'sd-edge' + (it?.selected?.kind === 'edge' && it.selected.line === e.line ? ' sd-selected' : ''));
  g.setAttribute('data-line', String(e.line));
  g.setAttribute('data-from', e.from);
  g.setAttribute('data-to', e.to);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  let lx = (x1 + x2) / 2 + nx * off, ly = (y1 + y2) / 2 + ny * off;
  if (route) {
    const [s, c1, c2, z] = route.pts;
    p.setAttribute('d', route.curve ? `M${s.x},${s.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${z.x},${z.y}` : roundedPath(route.pts, radius));
    if (route.label) { lx = route.label.x; ly = route.label.y; }
    else { const m = Math.floor((route.pts.length - 1) / 2); lx = (route.pts[m].x + route.pts[m + 1].x) / 2; ly = (route.pts[m].y + route.pts[m + 1].y) / 2; }
  } else {
    p.setAttribute('d', `M${x1 + nx * off},${y1 + ny * off} L${x2 + nx * off},${y2 + ny * off}`);
  }
  lineLook(p, st);
  const hit = p.cloneNode() as SVGPathElement;
  hit.setAttribute('class', 'sd-edge-hit');
  hit.removeAttribute('marker-end');
  hit.removeAttribute('marker-start');
  g.append(hit, p);
  if (halo.length) {
    const h = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    h.setAttribute('class', 'sd-edge-halo');
    h.setAttribute('d', halo.map((c) => c.along === 'x' ? `M${c.x - HALO},${c.y} h${2 * HALO}` : `M${c.x},${c.y - HALO} v${2 * HALO}`).join(' '));
    g.insertBefore(h, p);
  }
  // Texts at the ends (multiplicities): beside the line, past the arrowhead, running away from the box. The start's text
  // above or right of the line, the end's below or left, so on a short line they do not run into each other.
  if (route && e.ends) {
    const n = route.pts.length;
    for (const [text, p, q, mark, side] of [[e.ends[0], route.pts[0], route.pts[1], st.start, -1], [e.ends[1], route.pts[n - 1], route.pts[n - 2], st.end, 1]] as const) {
      if (!text) continue;
      const flat = Math.abs(q.x - p.x) > Math.abs(q.y - p.y), dir = Math.sign(flat ? q.x - p.x : q.y - p.y), off = mark && mark !== 'none' ? END_PAST_MARK : END_GAP;
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('class', 'sd-edge-end');
      t.setAttribute('x', String(flat ? p.x + dir * off : p.x - side * END_GAP));
      t.setAttribute('y', String(flat ? p.y + side * END_GAP : p.y + dir * (off + END_GAP)));
      t.setAttribute('text-anchor', (flat ? dir : -side) < 0 ? 'end' : 'start');
      t.setAttribute('dominant-baseline', flat ? (side < 0 ? 'auto' : 'hanging') : 'central');
      t.textContent = text;
      g.appendChild(t);
    }
  }
  const label = [e.label, ...e.tags.map((t) => `[${t}]`)].filter(Boolean).join(' ');
  if (label && lab) {
    // A margin around the label's size, so a slightly different rendering is not clipped
    const fo = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
    fo.setAttribute('x', String(lx - lab.w / 2 - 10));
    fo.setAttribute('y', String(ly - lab.h / 2 - 10));
    fo.setAttribute('width', String(lab.w + 20));
    fo.setAttribute('height', String(lab.h + 20));
    fo.setAttribute('data-line', String(e.line));
    fo.setAttribute('data-from', e.from);
    fo.setAttribute('data-to', e.to);
    const div = document.createElement('div');
    div.className = 'sd-edge-label-wrap';
    const span = document.createElement('span');
    span.className = 'sd-edge-label';
    const step = style.numbered ? splitStep(label) : { text: label };
    if (step.step) {
      span.classList.add('sd-edge-label-step');
      const num = document.createElement('span');
      num.className = 'sd-step';
      num.textContent = step.step;
      span.append(num);
      if (step.text) span.append(document.createTextNode(lab.lines.join('\n')));
    } else if (lab.runs) {
      span.classList.add('sd-edge-label-parts');
      lab.runs.forEach((line, i) => line.forEach((r, j) => {
        const part = document.createElement('span');
        part.className = `sd-label-${r.part}`;
        part.textContent = r.text;
        span.append(i && !j ? '\n' : j ? ' ' : '', part);
      }));
    } else span.textContent = lab.lines.join('\n');
    div.appendChild(span);
    fo.appendChild(div);
    g.appendChild(fo);
  }
  svg.appendChild(g);
}

/** Colour of a mind map's main branch: the theme's series colours in turn */
export const BRANCH = (i: number) => `var(--doc-series-${i % 4 + 1})`;

/** Distance of an end text (multiplicity) from its line and from the box, or from the box past an arrowhead (the diamond is the longest) */
const END_GAP = 6, END_PAST_MARK = 24;

/** Half the length of a halo along the upper line: enough to cover the lower line and its selection outline. */
const HALO = 4;

/** Corner radius of back edges: a wider arc sets the loop apart from the main flow. */
export const BACK_RADIUS = 20;

/** Orthogonal path with rounded corners (radius r, at most half of each adjoining segment). */
function roundedPath(pts: { x: number; y: number }[], radius = 8): string {
  if (pts.length < 3) return `M${pts[0].x},${pts[0].y} L${pts[pts.length - 1].x},${pts[pts.length - 1].y}`;
  let d = `M${pts[0].x},${pts[0].y}`;
  // Rounding noise (309.0999… vs 309.1) is no direction: it would slant the whole segment by r
  const dir = (v: number) => (Math.abs(v) < 0.5 ? 0 : Math.sign(v));
  for (let i = 1; i < pts.length - 1; i++) {
    const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1];
    const r = Math.min(radius, Math.hypot(p1.x - p0.x, p1.y - p0.y) / 2, Math.hypot(p2.x - p1.x, p2.y - p1.y) / 2);
    const a = { x: p1.x - dir(p1.x - p0.x) * r, y: p1.y - dir(p1.y - p0.y) * r };
    const b = { x: p1.x + dir(p2.x - p1.x) * r, y: p1.y + dir(p2.y - p1.y) * r };
    d += ` L${a.x},${a.y} Q${p1.x},${p1.y} ${b.x},${b.y}`;
  }
  const last = pts[pts.length - 1];
  return d + ` L${last.x},${last.y}`;
}
