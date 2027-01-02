// Draws a graph model: nodes as HTML, edges as SVG. Layout by ELK, pinned
// positions from layout.json take precedence. Optionally interactive (editor).
import type { GraphModel, GNode, GEdge } from './model';
import { isTeam, nodePart } from './model';
import { orthoRoute, segmentHits, placeLabels, labelSize, transitionSize, selfLoop, loopArea, isBackEdge, separateRoutes, layerRoutes, LABEL_FONT, FONT, type Measure, type TransitionPart } from './route';
import { layoutLanes, laneAt } from './lanes';
import { buildTree, layoutTree, treeLink } from './tree';
import { splitStep, stepLead } from './steps';
import { snapToNeighbours } from '../../core/snap';
import { lineNumber } from '../../core/scan';
import { trackPointer } from '../../core/pointerDrag';
import { t } from '../../core/i18n';
import type { DrawOptions, GraphStyle, LabelLayout, Rect } from './drawTypes';
import { elk, elkLayout, elkLayoutOptions, layerConstraint, DOWN_LAYERS, GROUP, groupMinWidth } from './elk';
import { MARKER_DEFS, NODE_SHAPES } from './look';
import { BACK_RADIUS, BRANCH, drawEdge, straight } from './edges';
import { drawLegend } from './legend';
import { describeGraph } from './describe';

/**
 * Makes the name of a linked element or group a link (drill-down). While editing it is a marked span,
 * so that a click selects instead of leaving the diagram. Without a title (own html), the whole box is the link.
 */
function linkName(host: HTMLElement, title: HTMLElement | null, target: string, name: string, opts: DrawOptions) {
  const live = !opts.interaction && opts.link;
  const a = document.createElement(live ? 'a' : 'span');
  a.className = 'sd-link';
  if (live) for (const [k, v] of Object.entries(opts.link!(target))) {
    if (k === 'class') a.classList.add(...v.split(/\s+/).filter(Boolean));
    else a.setAttribute(k, v);
  }
  if (!a.title) a.title = target;
  if (title) {
    a.append(...Array.from(title.childNodes));
    title.append(a);
    return;
  }
  a.classList.add('sd-node-link');
  a.setAttribute('aria-label', name);
  host.append(a);
}

const TEAM_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 5a3.5 3.5 0 0 1 0 6.6M18 14.4c2.2.8 3.5 2.7 3.5 5.6"/></svg>';

/** Line with the teams of an element or group (its own tags only: a team taken from the group stands at the group), linked if the diagram names the team's page. */
function teamLine(model: GraphModel, tags: string[], opts: DrawOptions): HTMLElement | undefined {
  const teams = tags.filter(isTeam);
  if (!teams.length) return undefined;
  const line = document.createElement('span');
  line.className = 'sd-team';
  line.innerHTML = TEAM_ICON;
  teams.forEach((team, i) => {
    if (i) line.append(', ');
    const name = document.createElement('span');
    name.textContent = team.slice(1);
    const page = model.teams.get(team);
    if (page) linkName(name, name, page.link, team, opts);
    line.append(name);
  });
  return line;
}

const PAD = 16;

const seqs = new WeakMap<object, number>();

/** Nearest scrollable ancestor, also across shadow boundaries. */
function scrollParent(el: Element): HTMLElement | null {
  let n: Node | null = el.parentNode;
  while (n) {
    if (n instanceof ShadowRoot) { n = n.host; continue; }
    if (n instanceof HTMLElement) {
      const o = getComputedStyle(n);
      if (/(auto|scroll)/.test(o.overflow + o.overflowX + o.overflowY)) return n;
    }
    n = n.parentNode;
  }
  return null;
}

/** Scale of a transformed ancestor (zoom in the editor or full screen): screen pixels per layout pixel. */
function scaleOf(el: HTMLElement): number {
  const w = el.getBoundingClientRect().width;
  return el.offsetWidth && w ? w / el.offsetWidth : 1;
}

let canvas: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
/** Text width in a CSS font, measured on a canvas and cached per font and text; undefined without a canvas. */
function measureIn(font: string): Measure | undefined {
  canvas ??= document.createElement('canvas').getContext('2d');
  const ctx = canvas;
  return ctx ? (s) => {
    const key = `${font}\n${s}`;
    let w = widths.get(key);
    if (w === undefined) { ctx.font = font; widths.set(key, w = ctx.measureText(s).width); }
    return w;
  } : undefined;
}

/** Direct children with a class (`:scope >` does not work in shadow roots). */
function childrenWith(container: ParentNode, cls: string): Element[] {
  return Array.from(container.children).filter((c) => c.classList.contains(cls));
}

export async function drawGraph(container: HTMLElement | ShadowRoot, model: GraphModel, style: GraphStyle, opts: DrawOptions = {}) {
  const seq = (seqs.get(container) ?? 0) + 1;
  seqs.set(container, seq);
  childrenWith(container, 'sd-error').forEach((x) => x.remove());
  const lanesOn = !!style.lanes && (!style.layout || style.layout === 'layered');
  /** Top to bottom labels stand beside their line (lanes keep theirs on it: the lane sets the room) */
  const beside = style.direction === 'DOWN' && !lanesOn;
  const laneDir: 'lr' | 'tb' = style.direction === 'RIGHT' ? 'lr' : 'tb';
  /** Lane of an element: topmost group above it ('' = none) */
  const laneOf = (n: GNode) => {
    let g = n.group ? model.groups.get(n.group) : undefined;
    while (g?.parent && model.groups.has(g.parent)) g = model.groups.get(g.parent);
    return g?.id ?? '';
  };
  // Tree and mind map: laid out along the solid connections (tree.ts); in a mind map depth and main branch set the look
  const treeMode = style.layout === 'radial' ? 'both' : style.layout === 'list' ? 'list' : style.layout === 'tree' ? (style.direction === 'RIGHT' ? 'right' : 'down') : undefined;
  const tree = treeMode && buildTree([...model.nodes.keys()], model.edges.filter((e) => !style.edge(e.arrow).dashed));
  const mind = treeMode === 'both' ? tree : undefined;
  /** Does element `id` lie in `group`, directly or in a group inside it? */
  const inGroup = (id: string, group: string) => {
    for (let g = model.nodes.get(id)?.group; g; g = model.groups.get(g)?.parent) if (g === group) return true;
    return false;
  };
  /** Nesting depth of a group: 0 at the top */
  const depth = (id: string): number => { const g = model.groups.get(id); return g?.parent ? 1 + depth(g.parent) : 0; };
  const wrap = document.createElement('div');
  const look = style.look && style.look !== 'clear' ? ` sd-look-${style.look}` : '';
  wrap.className = 'sd-graph' + look + (mind ? ' sd-mind' : '') + (lanesOn ? ` sd-lanes sd-lanes-${laneDir}` : '') + (opts.interaction ? ' sd-graph-edit' : '') + (opts.interaction?.moveOnly ? ' sd-graph-move' : '');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('sd-graph-edges');
  const groupLayer = document.createElement('div');
  const nodeLayer = document.createElement('div');
  wrap.append(groupLayer, svg, nodeLayer);

  // Replace the old content only after measuring, so nothing flickers
  const old = childrenWith(container, 'sd-graph');
  wrap.style.visibility = 'hidden';
  wrap.style.position = old.length ? 'absolute' : 'relative';
  wrap.style.width = '4000px'; // enough room so nodes do not wrap while measuring
  // While the old drawing is shown, measure inside a clipping box without size: the 4000 px wide absolute wrap
  // would otherwise widen the page for the time of the layout, and scrollbars would flash on every redraw
  const holder = old.length ? document.createElement('div') : null;
  if (holder) {
    holder.style.cssText = 'position: relative; width: 0; height: 0; overflow: hidden;';
    holder.appendChild(wrap);
    container.appendChild(holder);
  } else container.appendChild(wrap);

  if (model.errors.length) {
    const e = document.createElement('div');
    e.className = 'sd-error';
    e.textContent = model.errors.map((x) => t('graph.drawErrorLine', { line: lineNumber(model.lines.join('\n'), x.line), message: x.message })).join('\n');
    container.appendChild(e);
  }

  // create nodes
  const nodeEls = new Map<string, HTMLElement>();
  for (const n of model.nodes.values()) {
    const el = document.createElement('div');
    el.className = `sd-node ${style.nodeClass(n)}`;
    el.dataset.id = n.id;
    const part = nodePart(model, n.id);
    let body: HTMLElement | null = null;
    if (part && opts.renderPart) {
      body = document.createElement('div');
      body.className = 'sd-node-part';
      const raw = model.lines.join('\n');
      opts.renderPart(body, raw.slice(part.tag.innerStart, part.tag.innerEnd), part.tag.innerStart);
    }
    style.renderNode(n, el, body);
    if (n.link) linkName(el, el.querySelector<HTMLElement>('.sd-title'), n.link, n.label, opts);
    // not in a box without text (start and end points)
    const team = el.textContent?.trim() ? teamLine(model, n.tags, opts) : undefined;
    if (team) el.append(team);
    const depth = mind?.depth.get(n.id), branch = mind?.branch.get(n.id);
    if (depth !== undefined) el.dataset.depth = String(Math.min(depth, 2));
    if (branch !== undefined) el.style.setProperty('--sd-branch', BRANCH(branch));
    // an element with children (folder in a file tree) can look different
    if (tree && tree.children.has(n.id)) el.classList.add('sd-parent');
    const shape = style.shape?.(n);
    if (shape && NODE_SHAPES[shape]) {
      el.dataset.shape = shape;
      el.style.padding = NODE_SHAPES[shape].pad;
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.classList.add('sd-shape');
      s.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
      el.prepend(s);
    }
    nodeLayer.appendChild(el);
    nodeEls.set(n.id, el);
  }
  const groupEls = new Map<string, HTMLElement>();
  for (const g of model.groups.values()) {
    const el = document.createElement('div');
    const lane = lanesOn && !g.parent;
    // external group: the model normalizes tags to the spec's canonical kind ('external'), older specs use 'extern'
    el.className = 'sd-group' + (g.tags.some((tag) => /^extern(al)?$/i.test(tag)) ? ' sd-ext' : '') + (lane ? ` sd-lane${groupEls.size % 2 ? ' sd-lane-alt' : ''}` : '') + (depth(g.id) % 2 ? ' sd-group-alt' : '');
    el.dataset.id = g.id;
    const lab = document.createElement('div');
    lab.className = 'sd-group-label';
    lab.textContent = g.id;
    if (g.link) linkName(lab, lab, g.link, g.id, opts);
    const kind = style.groupKind?.(g.tags);
    if (kind) lab.append(Object.assign(document.createElement('span'), { className: 'sd-group-kind', textContent: kind }));
    const team = teamLine(model, g.tags, opts);
    if (team) lab.append(team);
    el.appendChild(lab);
    groupLayer.appendChild(el);
    groupEls.set(g.id, el);
  }

  // measure sizes (wait for images in parts and for the font of the labels: measured on a canvas, which does not load it)
  const labelText = (e: GEdge) => [e.label, ...e.tags.map((t) => `[${t}]`)].filter(Boolean).join(' ');
  const family = getComputedStyle(wrap).fontFamily, textFont = `${FONT.label.weight} ${LABEL_FONT}px ${family}`, stepFont = `600 ${LABEL_FONT}px ${family}`;
  const partFonts: Record<TransitionPart, string> = { event: textFont, guard: `${FONT.guard.weight} ${FONT.guard.size}px ${getComputedStyle(wrap).getPropertyValue('--doc-font-mono')}`, action: `italic ${textFont}` };
  await Promise.all([...Array.from(nodeLayer.querySelectorAll('img')).map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))),
    ...[textFont, stepFont, ...style.transitions ? [partFonts.guard, partFonts.action] : []].map((f) => document.fonts?.load(f, model.edges.map(labelText).join('')).catch(() => null))]);
  const measure = measureIn(textFont), measureStep = measureIn(stepFont);
  const layouts = new Map<string, LabelLayout>();
  /** Lines and size of an edge's label (with the step mark of steps.ts before the text). */
  const labelOf = (e: GEdge): LabelLayout => {
    const t = labelText(e);
    let l = layouts.get(t);
    if (!l && style.transitions && measure) {
      const m = (part: TransitionPart) => measureIn(partFonts[part])!;
      layouts.set(t, l = transitionSize(t, { event: m('event'), guard: m('guard'), action: m('action') }));
    }
    if (!l) {
      const s = style.numbered ? splitStep(t) : { text: t };
      const lead = s.step ? stepLead(s.step, s.text, measureStep) : 0;
      layouts.set(t, l = labelSize(s.text, measure, lead));
    }
    return l;
  };
  const size = new Map<string, { w: number; h: number }>();
  // Measure exactly (getBoundingClientRect has decimals; offsetWidth also rounds down, then the last
  // character wraps). A scaled ancestor (editor or fullscreen zoom) is factored out via the measuring area.
  const scale = scaleOf(wrap);
  // A node that may not wrap (one line per row, e.g. file tree) would be cut off by the default max-width
  for (const el of nodeEls.values()) if (getComputedStyle(el).whiteSpace === 'nowrap') el.style.maxWidth = 'none';
  for (const [id, el] of nodeEls) {
    const b = el.getBoundingClientRect();
    const w = b.width / scale, h = b.height / scale;
    // Nodes without text (e.g. start/end point in a state machine) keep their size from the CSS
    if (w && h && !el.textContent?.trim()) { size.set(id, { w: Math.ceil(w), h: Math.ceil(h) }); continue; }
    // +1 px reserve against rounding when the width is set later
    size.set(id, { w: Math.max(60, w ? Math.ceil(w) + 1 : 140), h: Math.max(32, h ? Math.ceil(h) : 60) });
  }
  // A group is at least as wide as its title with the mark of its kind on one line (12 px on either side)
  const titleW = new Map([...groupEls].map(([id, el]) => {
    const lab = el.firstElementChild as HTMLElement;
    lab.style.width = 'max-content';
    const w = Math.ceil(lab.getBoundingClientRect().width / scale) + 24;
    lab.style.width = '';
    return [id, w];
  }));

  // ELK layout (groups as compound nodes)
  type ElkNode = { id: string; width?: number; height?: number; x?: number; y?: number; children?: ElkNode[]; layoutOptions?: Record<string, string>; labels?: { text: string; width: number; height: number; layoutOptions?: Record<string, string> }[]; ports?: { id: string; x?: number; y?: number; layoutOptions?: Record<string, string> }[] };
  // Room for self-loops beside their box, reserved in the layout as an invisible label outside the box
  const loopLabels = new Map<string, { w: number; h: number }[]>();
  for (const e of model.edges) if (e.from === e.to && model.nodes.has(e.from)) {
    loopLabels.set(e.from, [...loopLabels.get(e.from) ?? [], labelText(e) ? labelOf(e) : { w: 0, h: 0 }]);
  }
  /** Reserved room of a box's self-loops at its current position. */
  const loopsOf = (id: string): Rect[] => {
    const r = rects.get(id), ls = loopLabels.get(id);
    return r && ls ? [loopArea(r, style.direction, ls)] : [];
  };
  const loopAreas = () => [...loopLabels.keys()].flatMap(loopsOf);
  const elkNodes = new Map<string, ElkNode>();
  const rootChildren: ElkNode[] = [];
  const gid = (id: string) => `g:${id}`;
  const nid = (id: string) => `n:${id}`;
  // Swimlanes: ELK arranges everything flat (without groups) along the flow, layoutLanes sets the lanes
  if (!lanesOn) for (const g of model.groups.values()) elkNodes.set(gid(g.id), { id: gid(g.id), children: [], layoutOptions: { ...GROUP, ...style.direction === 'DOWN' ? DOWN_LAYERS : {}, ...groupMinWidth(titleW.get(g.id)!, style.direction) } });
  // ELK follows the order of the children (model order): a group takes the place of its first element,
  // so the order matches the text
  const placed = new Set<string>();
  const attach = (node: ElkNode, group: string | undefined) => {
    const parent = group === undefined ? undefined : elkNodes.get(gid(group));
    if (!parent) { rootChildren.push(node); return; }
    if (!placed.has(group!)) { placed.add(group!); attach(parent, model.groups.get(group!)!.parent); }
    parent.children!.push(node);
  };
  const leaves = new Map<string, ElkNode>();
  for (const n of model.nodes.values()) {
    const s = size.get(n.id)!;
    const node: ElkNode = { id: nid(n.id), width: s.w, height: s.h, layoutOptions: {} };
    const ls = loopLabels.get(n.id), loop = ls && loopArea({ x: 0, y: 0, ...s }, style.direction, ls);
    if (loop) {
      node.labels = [{ text: '', width: loop.w, height: loop.h, layoutOptions: { 'elk.nodeLabels.placement': style.direction === 'RIGHT' ? 'OUTSIDE V_TOP H_CENTER' : 'OUTSIDE V_CENTER H_RIGHT' } }];
      // ELK keeps other boxes out of the label, but not lines passing by: they keep their distance from the box only
      node.layoutOptions!['elk.spacing.individual'] = `spacing.edgeNode:${Math.round((style.direction === 'RIGHT' ? loop.h : loop.w) + 10)}`;
    }
    const layer = layerConstraint(model, n.id, style.rank?.(n));
    if (layer) node.layoutOptions!['elk.layered.layering.layerConstraint'] = layer;
    leaves.set(n.id, node);
    attach(node, n.group);
  }
  // Edges at member rows (ERD: the foreign key): each end is a port at the height of its row, or in the middle without one;
  // right where the edge leaves, left where it enters
  if (style.row) for (const e of model.edges) if (e.from !== e.to && model.nodes.has(e.from) && model.nodes.has(e.to)) for (const end of ['from', 'to'] as const) {
    const id = e[end], row = style.row(model.nodes.get(id)!, model.nodes.get(end === 'from' ? e.to : e.from)!);
    const el = nodeEls.get(id)!, c = row === undefined ? null : el.querySelector(`[data-row="${row}"]`)?.getBoundingClientRect();
    const y = c ? (c.top + c.height / 2 - el.getBoundingClientRect().top) / scale : size.get(id)!.h / 2;
    const node = leaves.get(id)!;
    (node.ports ??= []).push({ id: `${end}:${e.line}`, x: end === 'from' ? size.get(id)!.w : 0, y, layoutOptions: { 'elk.port.side': end === 'from' ? 'EAST' : 'WEST' } });
    node.layoutOptions!['elk.portConstraints'] = 'FIXED_POS';
  }
  // Edges with the same arrow whose open triangle points at the same box (inheritance to one superclass) leave it at
  // one port: ELK routes them as one stem that forks
  const hub = (e: GEdge, end: 'from' | 'to') => ((end === 'from' ? style.edge(e.arrow).start : style.edge(e.arrow).end) === 'triangle-open' ? `${end}:${e.arrow}:${e[end]}` : undefined);
  for (const e of model.edges) for (const end of ['from', 'to'] as const) {
    const id = hub(e, end), node = leaves.get(e[end]);
    if (id && node && e.from !== e.to && !node.ports?.some((p) => p.id === id)) (node.ports ??= []).push({ id });
  }
  const endAt = (e: GEdge, end: 'from' | 'to') => hub(e, end) ?? (style.row ? `${end}:${e.line}` : nid(e[end]));
  for (const g of model.groups.values()) if (!placed.has(g.id) && elkNodes.has(gid(g.id))) { placed.add(g.id); attach(elkNodes.get(gid(g.id))!, g.parent); }
  if (!lanesOn) for (const g of model.groups.values()) {
    const node = elkNodes.get(gid(g.id))!;
    if (!node.children!.length) { node.width = 160; node.height = 60; delete node.children; }
  }
  // Self-loops are drawn by selfLoop (ELK's own are tiny, and the radial layout fails on them). An inline label
  // (an option of the label itself) gets room on its line: the edge runs straight through the label's layer. Top to
  // bottom the label gets room beside its line (DOWN_LAYERS).
  const elkEdges = model.edges
    .filter((e) => e.from !== e.to && model.nodes.has(e.from) && model.nodes.has(e.to))
    .map((e) => {
      const t = labelText(e), { w, h } = labelOf(e);
      return { id: `e${e.line}`, sources: [endAt(e, 'from')], targets: [endAt(e, 'to')], labels: t ? [{ text: t, width: w, height: h, layoutOptions: beside ? {} : { 'elk.edgeLabels.inline': 'true' } }] : [] };
    });
  // Wrapping into rows: only left-to-right flows. Top to bottom it would put columns side by side (wider), and
  // lanes keep the flow in one line.
  const wrapRows = !lanesOn && (!style.layout || style.layout === 'layered') && style.direction === 'RIGHT';
  const laid = tree ? { id: 'root' } : await elkLayout(await elk(), {
    id: 'root',
    layoutOptions: lanesOn
      // Lanes: only the position in the flow counts
      ? { ...elkLayoutOptions('layered', style.direction), 'elk.layered.spacing.nodeNodeBetweenLayers': '36' }
      : elkLayoutOptions(style.layout, style.direction),
    children: rootChildren,
    edges: elkEdges,
  } as never, wrapRows);

  if (seqs.get(container) !== seq) { (holder ?? wrap).remove(); return; }
  const rects = new Map<string, Rect>();
  /** ELK's rectangle of each group (it makes room for labels and routes inside), relative to a box in the group, so it moves along with the drawing. */
  const elkGroups = new Map<string, Rect & { anchor: string }>();
  const walk = (n: ElkNode, ox: number, oy: number) => {
    const x = ox + (n.x ?? 0), y = oy + (n.y ?? 0);
    if (n.id.startsWith('n:')) rects.set(n.id.slice(2), { x: x + PAD, y: y + PAD, w: n.width!, h: n.height! });
    for (const c of n.children ?? []) walk(c, x, y);
    const id = n.id.slice(2), anchor = n.id.startsWith('g:') ? [...model.nodes.keys()].find((m) => rects.has(m) && inGroup(m, id)) : undefined;
    if (anchor) { const a = rects.get(anchor)!; elkGroups.set(id, { x: x + PAD - a.x, y: y + PAD - a.y, w: n.width!, h: n.height!, anchor }); }
  };
  for (const c of (laid as ElkNode).children ?? []) walk(c, 0, 0);

  // Edge routes from ELK (only as long as neither end was moved by hand)
  type ElkEdge = { id: string; container?: string; sections?: { startPoint: P; endPoint: P; bendPoints?: P[] }[] };
  type P = { x: number; y: number };
  const offsets = new Map<string, P>([['root', { x: 0, y: 0 }]]);
  const walkOff = (n: ElkNode, ox: number, oy: number) => {
    const x = ox + (n.x ?? 0), y = oy + (n.y ?? 0);
    offsets.set(n.id, { x, y });
    for (const c of n.children ?? []) walkOff(c, x, y);
  };
  for (const c of (laid as ElkNode).children ?? []) walkOff(c, 0, 0);
  const routes = new Map<number, P[]>();
  for (const e of ((laid as unknown as { edges?: ElkEdge[] }).edges ?? [])) {
    const sec = e.sections?.[0];
    if (!sec) continue;
    const o = offsets.get(e.container ?? 'root') ?? { x: 0, y: 0 };
    routes.set(Number(e.id.slice(1)), [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint].map((p) => ({ x: p.x + o.x + PAD, y: p.y + o.y + PAD })));
  }
  // ELK's routes only in the layered layout: swimlanes move the boxes afterwards
  if (lanesOn || (style.layout ?? 'layered') !== 'layered') routes.clear();
  const laidTree = tree && layoutTree(tree, size, treeMode!, new Set([...model.nodes.values()].filter((n) => style.rank?.(n) === 'side').map((n) => n.id)));
  if (laidTree) for (const [id, r] of laidTree.rects) rects.set(id, { ...r, x: r.x + PAD, y: r.y + PAD });
  const manual = new Set<string>();

  // Swimlanes: position in the flow from ELK, lane from the text. Our own router lays routes around the boxes.
  let laneRects = new Map<string, Rect>();
  if (lanesOn) {
    const flowKey = laneDir === 'lr' ? 'x' : 'y';
    const laneNodes = [...model.nodes.values()].map((n) => {
      const r = rects.get(n.id)!;
      return { id: n.id, w: r.w, h: r.h, lane: laneOf(n), flow: r[flowKey] };
    });
    const order = [...model.groups.values()].filter((g) => !g.parent).map((g) => g.id);
    const res = layoutLanes(laneNodes, order, laneDir, { x: PAD, y: PAD });
    for (const [id, r] of res.rects) rects.set(id, r);
    laneRects = res.lanes;
  }

  // Apply pinned positions (not for swimlanes: there lane and flow determine the position)
  const pos = lanesOn ? {} : opts.positions ?? {};
  for (const [id, p] of Object.entries(pos)) {
    const r = rects.get(id);
    if (r) { r.x = p.x; r.y = p.y; manual.add(id); }
  }

  const groupRects = new Map<string, Rect>();
  const computeGroups = () => {
    groupRects.clear();
    const ordered = [...model.groups.values()].sort((a, b) => depth(b.id) - depth(a.id));
    for (const g of ordered) {
      const lane = laneRects.get(g.id);
      if (lane && !g.parent) { groupRects.set(g.id, { ...lane }); continue; }
      // ELK's rectangle as long as nothing in the group was moved by hand
      const e = elkGroups.get(g.id);
      if (e && ![...manual].some((id) => inGroup(id, g.id))) { const a = rects.get(e.anchor)!; groupRects.set(g.id, { x: a.x + e.x, y: a.y + e.y, w: e.w, h: e.h }); continue; }
      const inner: Rect[] = [];
      for (const n of model.nodes.values()) if (n.group === g.id && rects.has(n.id)) inner.push(rects.get(n.id)!, ...loopsOf(n.id));
      // ELK's routes inside the group: a wrapped row leads back around the outside of the boxes
      for (const e of model.edges) if (model.nodes.get(e.from)?.group === g.id && model.nodes.get(e.to)?.group === g.id && !manual.has(e.from) && !manual.has(e.to)) inner.push(...(routes.get(e.line) ?? []).map((p) => ({ ...p, w: 0, h: 0 })));
      for (const sub of model.groups.values()) if (sub.parent === g.id && groupRects.has(sub.id)) inner.push(groupRects.get(sub.id)!);
      if (!inner.length) { groupRects.set(g.id, { x: PAD, y: PAD, w: 160, h: 60 }); continue; }
      const x1 = Math.min(...inner.map((r) => r.x)) - 16, y1 = Math.min(...inner.map((r) => r.y)) - 34;
      const x2 = Math.max(...inner.map((r) => r.x + r.w)) + 16, y2 = Math.max(...inner.map((r) => r.y + r.h)) + 16;
      groupRects.set(g.id, { x: x1, y: y1, w: Math.max(x2 - x1, titleW.get(g.id)!), h: y2 - y1 });
    }
  };
  computeGroups();
  /** Lines and labels as last drawn (labels are placed while drawing). */
  let drawn: Rect[] = [];
  /** Everything that takes room: boxes, groups, self-loops, the ELK routes still in use (they may run around the outside), lines and labels as drawn. */
  const occupied = (): Rect[] => [...rects.values(), ...groupRects.values(), ...loopAreas(), ...drawn,
    ...model.edges.filter((e) => !manual.has(e.from) && !manual.has(e.to))
      .flatMap((e) => routes.get(e.line) ?? []).map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 }))];

  // The topmost or leftmost element (or the group around it) determines the margin: no empty space top/left,
  // even if everything was moved down/right by hand. Saved without this shift
  // (norm), so pinned and newly saved positions stay in the same coordinate system.
  let normX = 0, normY = 0;
  const normalize = () => {
    const all = occupied();
    const dx = all.length ? PAD - Math.min(...all.map((r) => r.x)) : 0;
    const dy = all.length ? PAD - Math.min(...all.map((r) => r.y)) : 0;
    if (!dx && !dy) return false;
    for (const r of rects.values()) { r.x += dx; r.y += dy; }
    for (const r of laneRects.values()) { r.x += dx; r.y += dy; }
    for (const p of [...routes.values()].flat()) { p.x += dx; p.y += dy; }
    normX += dx; normY += dy;
    computeGroups();
    return true;
  };
  normalize();
  /** Displayed position → saved position. */
  const stored = (x: number, y: number) => ({ x: Math.round(x - normX), y: Math.round(y - normY) });

  const place = () => {
    for (const [id, el] of nodeEls) {
      const r = rects.get(id)!;
      Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
      el.classList.toggle('sd-fixed', !!pos[id]);
    }
    // the size as drawn: max-width of the type may cut off the reserve pixel of the measured width
    for (const el of nodeEls.values()) if (el.dataset.shape) el.querySelector('.sd-shape path')!.setAttribute('d', NODE_SHAPES[el.dataset.shape].path(el.offsetWidth, el.offsetHeight));
    for (const [id, el] of groupEls) {
      const r = groupRects.get(id)!;
      Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    }
    drawn = drawEdges();
    const everything = [...rects.values(), ...groupRects.values(), ...loopAreas(), ...drawn];
    const W = Math.max(...everything.map((r) => r.x + r.w), 100) + PAD;
    const H = Math.max(...everything.map((r) => r.y + r.h), 40) + PAD;
    wrap.style.width = `${W}px`;
    wrap.style.height = `${H}px`;
    wrap.style.setProperty('--sd-w', `${W}px`);
    wrap.style.setProperty('--sd-h', `${H}px`);
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(H));
  };

  const drawEdges = () => {
    svg.innerHTML = MARKER_DEFS;
    const pairCount = new Map<string, number>();
    type Route = { pts: P[]; label?: P; curve?: boolean };
    const items: { e: GEdge; a: Rect; b: Rect; k: number; rt: Route; back?: boolean }[] = [];
    const loops = loopAreas();
    const crossesLoop = (pts: P[]) => pts.slice(0, -1).some((p, i) => loops.some((o) => segmentHits(p, pts[i + 1], o, 0)));
    for (const e of model.edges) {
      const a = rects.get(e.from), b = rects.get(e.to);
      if (!a || !b) continue;
      const key = [e.from, e.to].sort().join('→');
      const k = pairCount.get(key) ?? 0;
      pairCount.set(key, k + 1);
      if (e.from === e.to) {
        const { w, h } = labelOf(e);
        items.push({ e, a, b, k, rt: selfLoop(a, style.direction, k, w, h) });
        continue;
      }
      // Tree: from the parent to the child (tree.ts); in a mind map a curve, below the main branches to the line under the text
      const link = laidTree && tree.parent.get(e.to) === e.from && !style.edge(e.arrow).dashed
        && treeLink(a, b, treeMode!, laidTree.beside.has(e.to), [tree.depth.get(e.from)! > 1, tree.depth.get(e.to)! > 1]);
      if (link) {
        items.push({ e, a, b, k, rt: { pts: link, curve: !!mind } });
        continue;
      }
      const back = !lanesOn && !tree && isBackEdge(a, b, style.direction);
      // ELK's route whenever there is one (it keeps lines apart, our router only avoids boxes): our own route when
      // an end was moved by hand (pinned or dragged), ELK has no routes (see above) or runs through a self-loop's room
      let pts = manual.has(e.from) || manual.has(e.to) ? undefined : routes.get(e.line);
      if (!pts || crossesLoop(pts)) {
        const obstacles = [...[...rects].filter(([id]) => id !== e.from && id !== e.to).map(([, r]) => r), ...loops];
        // Groups around neither end are kept out of too (lanes are not: every route crosses them), unless that leaves no route
        const foreign = [...groupRects].filter(([id]) => !laneRects.has(id) && !inGroup(e.from, id) && !inGroup(e.to, id)).map(([, r]) => r);
        pts = orthoRoute(a, b, [...obstacles, ...foreign], style.direction) ?? orthoRoute(a, b, obstacles, style.direction) ?? pts;
      }
      items.push({ e, a, b, k, back, rt: { pts: pts ? pts.map((p) => ({ ...p })) : straight(a, b, k) } });
    }
    // Lines of different edges on top of each other (also several edges between the same boxes): move apart
    const sep = items.map((it) => ({ from: it.e.from, to: it.e.to, pts: it.rt.pts }));
    separateRoutes(sep, rects);
    sep.forEach((s, n) => { items[n].rt.pts = s.pts; });
    // A line that meets the box of a drawn shape goes on to its outline (tip of a hexagon, head of a person, wave of a document)
    const toOutline = (id: string, p: P, from: P) => {
      const path = nodeEls.get(id)!.querySelector<SVGPathElement>('.sd-shape path'), r = rects.get(id)!, d = Math.hypot(p.x - from.x, p.y - from.y);
      if (!path || !d) return;
      for (let s = 0; s < 40; s++) {
        const x = p.x + (p.x - from.x) / d * s, y = p.y + (p.y - from.y) / d * s;
        if (path.isPointInFill({ x: x - r.x, y: y - r.y } as DOMPoint)) { p.x = x; p.y = y; return; }
      }
    };
    for (const { e, rt: { pts } } of items) if (e.from !== e.to) { toOutline(e.from, pts[0], pts[1]); toOutline(e.to, pts[pts.length - 1], pts[pts.length - 2]); }
    // Place labels together: on their own line, not on boxes, not on top of each other. A self-loop's label stays beside its arc.
    const labelled = items.filter((it) => labelText(it.e));
    const onLine = labelled.filter((it) => it.e.from !== it.e.to);
    const labelBox = (it: typeof items[number]) => { const { w, h } = labelOf(it.e), c = it.rt.label!; return { x: c.x - w / 2, y: c.y - h / 2, w, h }; };
    // Group titles as drawn (lanes: the whole title column or row), measured relative to their group
    const titles = [...groupEls].map(([id, el]): Rect => {
      const r = groupRects.get(id)!, g = el.getBoundingClientRect(), t = el.firstElementChild!.getBoundingClientRect(), z = g.width / r.w || 1;
      return { x: r.x + (t.left - g.left) / z, y: r.y + (t.top - g.top) / z, w: t.width / z, h: t.height / z };
    });
    const outlines = [...groupRects.values()].map((r) => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }, { x: r.x, y: r.y }]);
    const spots = placeLabels(onLine.map((it) => {
      const { w, h } = labelOf(it.e);
      return { pts: it.rt.pts, w, h, line: items.indexOf(it) };
    }), [...rects.values(), ...titles, ...labelled.filter((it) => it.e.from === it.e.to).map(labelBox)], [...items.map((it) => it.rt.pts), ...outlines], beside);
    onLine.forEach((it, i) => { it.rt.label = spots[i]; });
    // Shorter lines on top; where one crosses a line below it, a halo in the background colour cuts a gap into that line
    // (the corners of a curve are its control points, not where it runs)
    const { order, over } = layerRoutes(items.map((it) => (it.rt.curve ? [] : it.rt.pts)));
    for (const n of order) {
      const it = items[n], branch = mind?.branch.get(it.e.to);
      drawEdge(svg, it.e, it.a, it.b, it.k, style, opts.interaction, it.rt, it.back ? BACK_RADIUS : undefined, over[n], labelOf(it.e));
      if (it.rt.curve && branch !== undefined) (svg.lastElementChild as SVGElement).style.setProperty('--sd-branch', BRANCH(branch));
    }
    // Put labels above all lines, so no other connection strikes through them
    for (const fo of [...svg.querySelectorAll('foreignObject')]) svg.appendChild(fo);
    // Room the lines and labels take
    return [...items.flatMap((it) => it.rt.pts.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 }))),
      ...labelled.map(labelBox)];
  };

  place();
  // Labels are placed while drawing: one wider than the room beside its line (left of a line at the left edge) moves everything again
  if (normalize()) place();
  // For editors that compute positions from the display themselves (Alt+arrow in the graph editor)
  wrap.dataset.normX = String(normX);
  wrap.dataset.normY = String(normY);
  describeGraph(wrap, [groupLayer, svg, nodeLayer], model, nodeEls, opts.label);
  holder?.replaceWith(wrap);
  wrap.style.visibility = '';
  wrap.style.position = 'relative';
  childrenWith(container, 'sd-legend').forEach((o) => o.remove());
  // A mind map shows depth and branch by place and colour, its kinds and lines would not match the samples
  const legend = mind ? undefined : drawLegend(model, style);
  if (legend) { legend.className += look; wrap.after(legend); }
  // Preview: take over the focus if the old area had it or it is nowhere (e.g. after the dialog),
  // so Delete/Enter keep acting on the selected element
  const focused = container instanceof ShadowRoot ? container.activeElement : document.activeElement;
  const hadFocus = childrenWith(container, 'sd-graph').some((o) => o !== wrap && !!focused && (o === focused || o.contains(focused)));
  // Editor: boxes and groups slide from their old place to the new one, so a new layout does not take away the picture;
  // the lines are hidden meanwhile and appear once the boxes are there
  const before = opts.interaction && !matchMedia('(prefers-reduced-motion: reduce)').matches ? childrenWith(container, 'sd-graph').find((o) => o !== wrap) : undefined;
  if (before) {
    let moved = false;
    for (const el of [...nodeEls.values(), ...groupEls.values()]) {
      const was = before.querySelector<HTMLElement>(`:scope > div > .${el.classList[0]}[data-id="${CSS.escape(el.dataset.id!)}"]`);
      const dx = was ? parseFloat(was.style.left) - parseFloat(el.style.left) : 0, dy = was ? parseFloat(was.style.top) - parseFloat(el.style.top) : 0;
      if (!dx && !dy) continue;
      moved = true;
      el.animate({ transform: [`translate(${dx}px, ${dy}px)`, 'none'] }, { duration: 200, easing: 'ease-out' });
    }
    if (moved) svg.animate({ opacity: [0, 0, 1], offset: [0, 0.8, 1] }, { duration: 260 });
  }
  childrenWith(container, 'sd-graph').forEach((o) => { if (o !== wrap) o.remove(); });
  if (opts.interaction?.moveOnly && (opts.interaction.selectedNodes.length || opts.interaction.selected) && (hadFocus || document.activeElement === document.body || !document.activeElement)) {
    wrap.tabIndex = -1;
    wrap.focus({ preventScroll: true });
  }

  // -------------------------------------------------------------------------------------------
  // Interaction
  const it = opts.interaction;
  if (!it) return;

  const sel = it.selected;
  const selNodes = new Set(it.selectedNodes);
  for (const id of selNodes) nodeEls.get(id)?.classList.add('sd-selected');
  if (sel?.kind === 'group') groupEls.get(sel.id)?.classList.add('sd-selected');
  const isBackground = (t: EventTarget | null) => t === wrap || t === svg || (t as Element)?.classList?.contains('sd-graph-edges');
  const freeSpot = (t: EventTarget | null) => isBackground(t) || (t as Element)?.classList?.contains('sd-group') || (t as Element)?.classList?.contains('sd-group-label');
  // Clear only shortly after the click: on a double-click the selection should stay (the new element is connected to it)
  let clearTimer = 0;

  if (it.moveOnly) {
    // Focus on the area, so Delete/Enter (commands in the "preview" scope) work
    wrap.tabIndex = -1;
    // Button "＋ Element": below the selected element, otherwise below everything
    if (it.onAddAt) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'sd-add';
      add.textContent = t('graph.drawAddElement');
      add.title = t('graph.drawAddElementTitle');
      add.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      add.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const s = selNodes.size === 1 ? rects.get([...selNodes][0]) : undefined;
        if (s) { it.onAddAt!(stored(s.x, s.y + s.h + 70), model.nodes.get([...selNodes][0])?.group); return; }
        const bottom = Math.max(PAD, ...[...rects.values(), ...groupRects.values()].map((r) => r.y + r.h));
        it.onAddAt!(stored(PAD, bottom + 40), undefined);
      });
      wrap.appendChild(add);
    }
    // Preview: click on an empty area clears the selection
    wrap.addEventListener('click', (ev) => {
      if (!freeSpot(ev.target) || !selNodes.size || ev.detail > 1) return;
      clearTimeout(clearTimer);
      clearTimer = window.setTimeout(() => it.onSelect(null), 280);
    });
  }
  const inside = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  /** Innermost group at a point of the drawing. */
  const groupAt = (x: number, y: number) => {
    let group: string | undefined, area = Infinity;
    for (const [gid, r] of groupRects) if (inside(r, x, y) && r.w * r.h < area) { group = gid; area = r.w * r.h; }
    return group;
  };
  // Double-click on an empty area adds an element there
  wrap.addEventListener('dblclick', (ev) => {
    clearTimeout(clearTimer);
    if (!freeSpot(ev.target) || !it.onAddAt) return;
    ev.preventDefault();
    const wr = wrap.getBoundingClientRect(), scale = scaleOf(wrap);
    const x = (ev.clientX - wr.left) / scale, y = (ev.clientY - wr.top) / scale;
    it.onAddAt(stored(x - 70, y - 25), groupAt(x, y));
  });
  /**
   * Drags a dashed line from `start` (a point of the drawing) to the pointer; the element under the pointer (other than
   * `skip`) is outlined. On release `drop` gets that element, if any, and the point.
   */
  const dragLine = (ev: PointerEvent, start: { x: number; y: number }, skip: string, drop: (target: string | undefined, x: number, y: number) => void) => {
    ev.preventDefault();
    ev.stopPropagation();
    const h = ev.target as HTMLElement;
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('class', 'sd-connect-line');
    line.setAttribute('x1', String(start.x));
    line.setAttribute('y1', String(start.y));
    svg.appendChild(line);
    const wr = wrap.getBoundingClientRect(), z = scaleOf(wrap);
    let target: string | undefined;
    const at = (e: PointerEvent) => {
      const x = (e.clientX - wr.left) / z, y = (e.clientY - wr.top) / z;
      return { x, y, id: [...rects].find(([tid, r]) => tid !== skip && inside(r, x, y))?.[0] };
    };
    const move = (e: PointerEvent) => {
      const p = at(e);
      line.setAttribute('x2', String(p.x));
      line.setAttribute('y2', String(p.y));
      if (p.id === target) return;
      if (target) nodeEls.get(target)?.classList.remove('sd-drop');
      if ((target = p.id)) nodeEls.get(target)?.classList.add('sd-drop');
    };
    const clear = () => {
      line.remove();
      if (target) nodeEls.get(target)?.classList.remove('sd-drop');
    };
    trackPointer(ev, h, {
      move,
      end: (e) => { clear(); const p = at(e); drop(p.id, p.x, p.y); },
      cancel: clear,
    });
  };
  // Selection rectangle on an empty area
  if (!it.moveOnly) wrap.addEventListener('pointerdown', (ev) => {
    if (!isBackground(ev.target) || (ev.target as Element).closest?.('[data-line]')) return;
    // A finger on an empty area scrolls; a tap without moving clears the selection
    if (ev.pointerType === 'touch') {
      trackPointer(ev, null, { end: () => it.onSelect(null) });
      return;
    }
    ev.preventDefault();
    const wr = wrap.getBoundingClientRect(), z = scaleOf(wrap);
    const sx = (ev.clientX - wr.left) / z, sy = (ev.clientY - wr.top) / z;
    const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    const band = document.createElement('div');
    band.className = 'sd-rubber';
    let active = false;
    const move = (e: PointerEvent) => {
      const x = (e.clientX - wr.left) / z, y = (e.clientY - wr.top) / z;
      if (!active && Math.hypot(x - sx, y - sy) < 4) return;
      if (!active) { active = true; wrap.appendChild(band); }
      Object.assign(band.style, { left: `${Math.min(sx, x)}px`, top: `${Math.min(sy, y)}px`, width: `${Math.abs(x - sx)}px`, height: `${Math.abs(y - sy)}px` });
    };
    const end = (e: PointerEvent) => {
      band.remove();
      if (!active) { if (!additive) it.onSelect(null); return; }
      const x = (e.clientX - wr.left) / z, y = (e.clientY - wr.top) / z;
      const x1 = Math.min(sx, x), y1 = Math.min(sy, y), x2 = Math.max(sx, x), y2 = Math.max(sy, y);
      const hit = [...rects].filter(([, r]) => r.x < x2 && r.x + r.w > x1 && r.y < y2 && r.y + r.h > y1).map(([id]) => id);
      it.onSelectNodes(hit, additive);
    };
    trackPointer(ev, wrap, { move, end, cancel: () => band.remove() });
  });
  if (!it.moveOnly) for (const [id, el] of groupEls) {
    el.querySelector('.sd-group-label')!.addEventListener('click', (ev) => { ev.stopPropagation(); it.onSelect({ kind: 'group', id }); });
  }
  svg.addEventListener('click', (ev) => {
    const t = (ev.target as Element).closest('[data-line]');
    if (!t) return;
    if (it.moveOnly) wrap.focus({ preventScroll: true });
    it.onSelect({ kind: 'edge', line: Number(t.getAttribute('data-line')) });
  });
  svg.addEventListener('dblclick', (ev) => {
    const t = (ev.target as Element).closest('[data-line]');
    if (t) { ev.stopPropagation(); it.onEditEdge?.(Number(t.getAttribute('data-line'))); }
  });

  for (const [id, el] of nodeEls) {
    el.addEventListener('dblclick', () => it.onEditNode?.(id));
    el.addEventListener('pointerdown', (ev) => {
      if ((ev.target as Element).closest('.sd-connect')) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (it.moveOnly) wrap.focus({ preventScroll: true });
      const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
      if (additive) { it.onSelectNodes([id], true); return; }
      // Dragging moves all selected nodes if this one belongs to them
      const group = selNodes.has(id) && selNodes.size > 1 ? [...selNodes] : [id];
      const starts = new Map(group.map((g) => [g, { ...rects.get(g)! }]));
      const sx = ev.clientX, sy = ev.clientY, z = scaleOf(wrap);
      const sc = scrollParent(wrap);
      // Initial scroll values; updated when the area is shifted
      let s0x = sc?.scrollLeft ?? 0, s0y = sc?.scrollTop ?? 0;
      // Total shift of the area while dragging (extended to the top/left)
      let shiftX = 0, shiftY = 0;
      let last: PointerEvent | null = null;
      let raf = 0;
      let moved = false;
      // Alignment guides: the other elements (moved along when the area shifts) and one line per axis
      const others = [...rects].filter(([g]) => !starts.has(g)).map(([, r]) => r);
      const guides = ['x', 'y'].map((a) => Object.assign(document.createElement('div'), { className: `sd-guide sd-guide-${a}` }));
      // The drawing as it was, for a cancelled drag: positions, routes (shifted with the area) and what counts as moved
      const saved = {
        rects: new Map([...rects].map(([g, r]) => [g, { ...r }])),
        routes: [...routes.values()].flat().map((pt) => [pt, { ...pt }] as const),
        manual: new Set(manual),
      };
      const update = () => {
        const e = last!;
        // Pointer and scroll position are in screen pixels, the positions in unscaled ones
        const dx = (e.clientX - sx + ((sc?.scrollLeft ?? 0) - s0x)) / z;
        const dy = (e.clientY - sy + ((sc?.scrollTop ?? 0) - s0y)) / z;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        // An edge or centre near a neighbour's snaps to it and shows a guide; otherwise the 4 px grid applies
        const box = [...starts.values()];
        const x0 = Math.min(...box.map((r) => r.x)), y0 = Math.min(...box.map((r) => r.y));
        const n = snapToNeighbours({ x: x0 + dx, y: y0 + dy, w: Math.max(...box.map((r) => r.x + r.w)) - x0, h: Math.max(...box.map((r) => r.y + r.h)) - y0 }, others);
        const ddx = n.x === undefined ? Math.round(dx / 4) * 4 : dx + n.dx, ddy = n.y === undefined ? Math.round(dy / 4) * 4 : dy + n.dy;
        for (const [g, st] of starts) {
          const r = rects.get(g)!;
          r.x = st.x + ddx;
          r.y = st.y + ddy;
          manual.add(g);
          nodeEls.get(g)?.classList.add('sd-dragging');
        }
        computeGroups();
        // Something sticks out at the top/left: shift the whole area and compensate the scroll position,
        // so nothing jumps and new room appears above/left
        const all = occupied();
        const gx = Math.max(0, PAD - Math.min(...all.map((r) => r.x)));
        const gy = Math.max(0, PAD - Math.min(...all.map((r) => r.y)));
        if (!lanesOn && (gx || gy)) {
          for (const r of rects.values()) { r.x += gx; r.y += gy; }
          for (const pt of [...routes.values()].flat()) { pt.x += gx; pt.y += gy; }
          for (const st of starts.values()) { st.x += gx; st.y += gy; }
          shiftX += gx; shiftY += gy;
          computeGroups();
        }
        // The guide lies where the neighbour is now (moved along with the area)
        [n.x, n.y].forEach((at, i) => {
          if (at === undefined) { guides[i].remove(); return; }
          guides[i].style[i ? 'top' : 'left'] = `${at + (lanesOn ? 0 : i ? gy : gx)}px`;
          wrap.appendChild(guides[i]);
        });
        place();
        if (sc && (gx || gy)) {
          sc.scrollLeft += gx * z; sc.scrollTop += gy * z;
          s0x += gx * z; s0y += gy * z;
        }
      };
      // Scroll on automatically at the edge of the visible area
      const EDGE = 36;
      const autoScroll = () => {
        raf = 0;
        if (!sc || !last) return;
        const b = sc.getBoundingClientRect();
        const speed = (d: number) => Math.ceil((EDGE - d) / 3);
        let vx = 0, vy = 0;
        if (last.clientX < b.left + EDGE) vx = -speed(last.clientX - b.left);
        else if (last.clientX > b.right - EDGE) vx = speed(b.right - last.clientX);
        if (last.clientY < b.top + EDGE) vy = -speed(last.clientY - b.top);
        else if (last.clientY > b.bottom - EDGE) vy = speed(b.bottom - last.clientY);
        if (!vx && !vy) return;
        const bx = sc.scrollLeft, by = sc.scrollTop;
        sc.scrollLeft += vx; sc.scrollTop += vy;
        // Reached the start: still allow dragging further up/left (the area grows there)
        if (sc.scrollLeft === bx && vx < 0) s0x -= vx;
        if (sc.scrollTop === by && vy < 0) s0y -= vy;
        update();
        raf = requestAnimationFrame(autoScroll);
      };
      const move = (e: PointerEvent) => {
        last = e;
        update();
        if (moved && !raf) raf = requestAnimationFrame(autoScroll);
      };
      const finish = () => {
        cancelAnimationFrame(raf);
        raf = 0;
        for (const g of group) nodeEls.get(g)?.classList.remove('sd-dragging');
        guides.forEach((g) => g.remove());
      };
      // Cancelled: everything goes back to where it was, the area and the scroll position too
      const cancel = () => {
        finish();
        if (!moved) return;
        for (const [g, r] of saved.rects) Object.assign(rects.get(g)!, r);
        for (const [pt, was] of saved.routes) Object.assign(pt, was);
        manual.clear();
        saved.manual.forEach((g) => manual.add(g));
        computeGroups();
        place();
        if (sc) { sc.scrollLeft -= shiftX * z; sc.scrollTop -= shiftY * z; }
      };
      const end = () => {
        finish();
        // Saved without the shift of the area, so other pinned positions still fit
        // (drawing shifts everything anyway so that nothing sticks out at the top/left)
        if (moved && lanesOn) {
          // The lane under the center determines the new assignment; the position in the flow is recomputed
          const changes: Record<string, string> = {};
          for (const g of group) {
            const r = rects.get(g)!, n = model.nodes.get(g);
            const lane = laneAt(laneRects, r.x + r.w / 2, r.y + r.h / 2, laneDir);
            if (n && lane !== undefined && lane !== laneOf(n)) changes[g] = lane;
          }
          if (Object.keys(changes).length && it.onLane) it.onLane(changes);
          else {
            for (const [g, st] of starts) Object.assign(rects.get(g)!, st);
            computeGroups();
            place();
          }
        } else if (moved) it.onMove(Object.fromEntries(group.map((g) => [g, stored(rects.get(g)!.x - shiftX, rects.get(g)!.y - shiftY)])));
        else if (!(selNodes.has(id) && selNodes.size === 1)) it.onSelectNodes([id], false);
      };
      trackPointer(ev, el, { move, end, cancel });
    });

    // Connect: a handle on each side, shown on hover; released on an empty area it adds a connected element there
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const h = document.createElement('div');
      h.className = `sd-connect sd-connect-${side}`;
      h.title = t('graph.drawConnectHandle');
      el.appendChild(h);
      h.addEventListener('pointerdown', (ev) => {
        const r = rects.get(id)!;
        const start = { x: r.x + (side === 'left' ? 0 : side === 'right' ? r.w : r.w / 2), y: r.y + (side === 'top' ? 0 : side === 'bottom' ? r.h : r.h / 2) };
        dragLine(ev, start, id, (target, x, y) => {
          if (target) it.onConnect(id, target);
          else if (!inside(r, x, y) && Math.hypot(x - start.x, y - start.y) > 20) it.onAddAt?.(stored(x - 70, y - 25), groupAt(x, y), id);
        });
      });
    }
  }
  // Ends of the selected connection: grips to drag an end onto another element (above the boxes, unlike the line)
  const edge = sel?.kind === 'edge' && it.onReconnect ? model.edges.find((x) => x.line === sel.line) : undefined;
  const path = edge && svg.querySelector<SVGPathElement>(`.sd-edge[data-line="${edge.line}"] .sd-edge-line`);
  if (path && edge) {
    const ends = { from: path.getPointAtLength(0), to: path.getPointAtLength(path.getTotalLength()) };
    for (const end of ['from', 'to'] as const) {
      const g = document.createElement('div');
      g.className = 'sd-edge-grip';
      g.dataset.end = end;
      g.title = t('graph.drawEdgeGrip');
      Object.assign(g.style, { left: `${ends[end].x}px`, top: `${ends[end].y}px` });
      wrap.appendChild(g);
      g.addEventListener('pointerdown', (ev) => dragLine(ev, ends[end === 'from' ? 'to' : 'from'], edge[end], (target) => {
        if (target) it.onReconnect!(edge.line, end, target);
      }));
    }
  }
}
