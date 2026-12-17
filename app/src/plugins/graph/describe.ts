// Text version of a graph for screen readers (the drawing itself is hidden from assistive technology).
import { teamsOf, type GraphModel, type GNode, type GEdge } from './model';
import { translate, type MessageKey, type Params } from '../../core/i18n';
import { docLang } from '../../core/i18n/docLang';

/** Text in the document language (the description belongs to the content, not to the app). */
const dt = (key: MessageKey, params?: Params) => translate(docLang(), key, params);

/**
 * Text version for screen readers. The drawing (positioned boxes, lines in SVG) does not say who is connected to
 * whom, so it is hidden from assistive technology and a visually hidden list of the elements and connections,
 * built from the model, takes its place.
 */
export function describeGraph(wrap: HTMLElement, layers: Element[], model: GraphModel, nodeEls: Map<string, HTMLElement>, label?: string) {
  for (const layer of layers) layer.setAttribute('aria-hidden', 'true');
  wrap.setAttribute('role', 'figure');
  if (label) wrap.setAttribute('aria-label', label);
  const nameOf = (id: string) => model.nodes.get(id)?.label || id;
  // What the box shows (name, kind, description), each part on its own; plain boxes only have their name
  const nodeText = (n: GNode) => {
    const el = nodeEls.get(n.id);
    const parts = el ? Array.from(el.children).filter((c) => !c.classList.contains('sd-team')).map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean) : [];
    const teams = teamsOf(model, n).map((team) => team.slice(1)).join(', ');
    const text = [parts.length ? parts.join(', ') : n.label, teams && dt('graph.a11yTeam', { teams })].filter(Boolean).join(', ');
    return n.group ? dt('graph.a11yInGroup', { text, group: n.group }) : text;
  };
  const edgeText = (e: GEdge) => e.label
    ? dt('graph.a11yEdgeLabel', { from: nameOf(e.from), to: nameOf(e.to), label: e.label })
    : dt('graph.a11yEdge', { from: nameOf(e.from), to: nameOf(e.to) });
  const sr = document.createElement('div');
  sr.className = 'sd-sr';
  const list = (title: string, items: string[]) => {
    if (!items.length) return;
    const ul = document.createElement('ul');
    ul.setAttribute('aria-label', title);
    for (const it of items) ul.appendChild(Object.assign(document.createElement('li'), { textContent: it }));
    sr.appendChild(ul);
  };
  list(dt('graph.a11yElements'), Array.from(model.nodes.values(), nodeText));
  list(dt('graph.a11yConnections'), model.edges.map(edgeText));
  wrap.appendChild(sr);
}
