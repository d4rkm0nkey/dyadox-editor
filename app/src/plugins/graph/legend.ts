// Legend below a graph: which arrows and kinds it explains, and the samples drawn like the diagram.
import type { GraphModel, GNode } from './model';
import type { GraphStyle } from './drawTypes';
import { NODE_SHAPES, lineLook } from './look';

/** What the legend explains: the arrows used, if two or more, and the kinds used, if three or more. */
export function legendEntries(model: GraphModel, legend: GraphStyle['legend']): { arrows: string[]; kinds: string[] } {
  if (!legend) return { arrows: [], kinds: [] };
  const nodes = [...model.nodes.values()];
  const arrows = Object.keys(legend.arrows).filter((a) => model.edges.some((e) => e.arrow === a));
  const kinds = Object.keys(legend.kinds).filter((k) => nodes.some((n) => n.tags.includes(k)));
  return { arrows: arrows.length >= 2 ? arrows : [], kinds: kinds.length >= 3 ? kinds : [] };
}

/** Size a shape's outline is computed for in the legend, scaled down there (only its line keeps its width). */
const SAMPLE = { w: 84, h: 60 };

/** Legend below the drawing: each sample is drawn like the diagram (same classes, outline, line and arrowheads), only small. */
export function drawLegend(model: GraphModel, style: GraphStyle): HTMLElement | undefined {
  const { arrows, kinds } = legendEntries(model, style.legend);
  if (!arrows.length && !kinds.length) return undefined;
  const NS = 'http://www.w3.org/2000/svg';
  const box = document.createElement('div');
  box.className = 'sd-legend';
  const entry = (sample: Element, text: string) => {
    sample.setAttribute('aria-hidden', 'true');
    const s = document.createElement('span');
    s.append(sample, text);
    box.append(s);
  };
  for (const k of kinds) {
    const n: GNode = { id: k, label: '', tags: [k], desc: '', members: [], memberLines: [] };
    const el = document.createElement('span');
    el.className = `sd-node ${style.nodeClass(n)}`;
    const shape = style.shape?.(n);
    if (shape && NODE_SHAPES[shape]) {
      el.dataset.shape = shape;
      const s = document.createElementNS(NS, 'svg');
      s.classList.add('sd-shape');
      s.setAttribute('viewBox', `0 0 ${SAMPLE.w} ${SAMPLE.h}`);
      s.setAttribute('preserveAspectRatio', 'none');
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', NODE_SHAPES[shape].path(SAMPLE.w, SAMPLE.h));
      s.append(p);
      el.append(s);
    }
    entry(el, style.legend!.kinds[k]);
  }
  for (const a of arrows) {
    const s = document.createElementNS(NS, 'svg');
    s.classList.add('sd-legend-line');
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', 'M2,8 H46');
    lineLook(p, style.edge(a));
    s.append(p);
    entry(s, style.legend!.arrows[a]);
  }
  return box;
}
