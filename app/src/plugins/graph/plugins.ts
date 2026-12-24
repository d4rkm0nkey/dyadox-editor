// Graph plugins from description files (*.plugin.yaml).
// A description only defines what makes a diagram type special: kinds (tags) with their look,
// arrows, example. Parser, layout, drawing and editor come from the graph base.
import { cleanCss } from '../../core/external';
import { single } from '../../core/single';
import { registerPlugin, type PluginCtx, type PluginDef } from '../../core/registry';
import { parseGraph, isRef, isTeam, teamsOf, splitColumn, keyRow, variantSections, variantText, type Dialect, type GNode, type GraphModel } from './model';
import { drawGraph } from './draw';
import { GRAPH_CSS } from './css';
import type { GraphStyle, Interaction } from './drawTypes';
import type { GraphLayout } from './spec';
import { GRAPH_LAYOUTS, graphDialect, graphAttributes, graphSyntax, graphTemplate, fillHtml, textIn, type GraphLook, type GraphSpec, type LookSpec } from './spec';
// Reading and checking descriptions lives in spec.ts (no DOM, also for the command line)
export * from './spec';
import * as G from './edit';
import { nextStepLabel, edgeSteps } from './steps';
import { addStepPlayer, addTagFilter, addVariantSwitch, SPOTLIGHT_CSS } from '../spotlight';
import type { bindCommand } from '../../core/commands';
import { openNodeDialog } from '../../core/nodeDialog';
import { setHtml } from '../../core/trust';
import { t } from '../../core/i18n';
import { docLang } from '../../core/i18n/docLang';
import { canonicalKeyword } from '../../core/i18n/keywords';

export interface GraphPluginDef extends PluginDef {
  dialect: Dialect;
  style(attrs: Record<string, string>): GraphStyle;
  /** Fields in the editor panel for a node */
  nodeFields: ('desc' | 'members' | 'tags')[];
  tagOptions: { tag: string; label: string }[];
  defaultArrow: string;
  arrowOptions: { arrow: string; label: string }[];
  /** Label for a new connection from `from` (the next step for numbered types, otherwise empty) */
  newEdgeLabel(m: GraphModel, from: string): string;
  /** Source of the description (for the workshop) */
  spec: GraphSpec;
}

export const graphPlugins = new Map<string, GraphPluginDef>();

// ---------------------------------------------------------------------------------------------
// Look → CSS

const STRONG: Record<string, string> = {
  primary: 'var(--doc-primary)', system: 'var(--doc-system)', person: 'var(--doc-person)', external: 'var(--doc-external)',
  success: 'var(--doc-success)', danger: 'var(--doc-danger)', dark: 'var(--doc-text)',
};

/** Relative luminance 0…1 of a CSS color, null if it cannot be determined. */
export function luminance(color: string): number | null {
  let c = color.trim();
  // let the browser convert color names etc. to rgb/hex
  if (!/^#|^rgb/i.test(c) && typeof document !== 'undefined') {
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx) { ctx.fillStyle = '#010203'; ctx.fillStyle = c; if (ctx.fillStyle !== '#010203') c = String(ctx.fillStyle); }
  }
  let r: number, g: number, b: number;
  const hex = c.match(/^#([0-9a-f]{3,8})$/i);
  const rgb = c.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (hex) {
    const h = hex[1].length <= 4 ? hex[1].split('').map((x) => x + x).join('') : hex[1];
    [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else if (rgb) {
    [r, g, b] = [rgb[1], rgb[2], rgb[3]].map(Number);
  } else return null;
  const lin = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function lookCss(l: LookSpec | undefined): string {
  if (!l) return '';
  let css = '';
  const c = l.color;
  if (c === 'dark') css += '--n-fill:var(--doc-dark-fill);color:var(--doc-dark-ink);--n-line:var(--doc-dark-fill);box-shadow:none;--n-accent:var(--doc-dark-ink);';
  // external systems: dashed border
  else if (c === 'external') css += '--n-fill:var(--doc-bg);color:var(--doc-text);border-style:dashed;--n-line:var(--doc-external);box-shadow:none;--n-accent:var(--doc-muted);';
  // theme colors: light node, color for the border and the kind; this fits every company theme
  else if (c && STRONG[c]) css += `--n-accent:${STRONG[c]};--n-fill:color-mix(in srgb, ${STRONG[c]} var(--doc-node-tint), var(--doc-bg));color:var(--doc-text);`
    + `--n-line:${STRONG[c]};box-shadow:0 1px 2px rgba(16,18,24,.05);`;
  else if (c === 'warning') css += '--n-fill:var(--doc-warning-bg);--n-line:var(--doc-warning);color:var(--doc-text);';
  else if (c === 'surface') css += '--n-fill:var(--doc-surface);--n-line:var(--doc-border-strong);color:var(--doc-text);';
  else if (c === 'plain') css += '--n-fill:var(--doc-bg);color:var(--doc-text);';
  else if (c) {
    // custom color: dark or white text depending on luminance, so it stays readable in light and dark mode
    const lum = luminance(c);
    css += `--n-fill:${c};--n-line:color-mix(in srgb, ${c} 70%, #000);`;
    // threshold 0.18: from there on dark text has more contrast than white
    if (lum !== null) css += `color:${lum > 0.18 ? '#1d2330' : '#fff'};`;
  }
  // as variables, so a shape drawn as SVG (NODE_SHAPES in draw.ts) gets them too
  if (c) css += 'background:var(--n-fill);border-color:var(--n-line, var(--doc-border));';
  switch (l.shape) {
    // round shapes: a border in the accent color, no shadow
    case 'pill': css += 'border-radius:999px;padding:8px 18px;box-shadow:none;border-color:var(--n-accent, var(--doc-border));'; break;
    case 'circle': css += 'border-radius:50%;aspect-ratio:1;min-width:64px;box-shadow:none;border-color:var(--n-accent, var(--doc-border));'; break;
    // rounded is kept for existing types; there are only three roundings, so it draws a box
    case 'rounded':
    case 'box': css += 'border-radius:var(--doc-node-radius);'; break;
  }
  if (l.style) css += l.style.trim().replace(/;?$/, ';');
  return css;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u00e4\u00f6\u00fc\u00df-]+/g, '-');

const MEMBER_CSS = `
.n-members { padding: 0; text-align: left; justify-content: flex-start; min-width: 150px; }
.n-members .m-head { padding: 6px 12px; text-align: center; background: var(--doc-surface); border-bottom: 1px solid var(--doc-border); color: var(--doc-text); }
.n-members .m-sec { padding: 5px 12px; border-bottom: 1px solid var(--doc-border); }
.n-members .m-sec:last-child { border-bottom: 0; }
.n-members .m-item { font: 12px/1.5 var(--doc-font-mono); white-space: nowrap; }
/* Entries are code lines: the box may grow wider; what still does not fit wraps with a hanging indent */
.sd-node.n-members { max-width: 420px; }
.n-members .m-item { white-space: normal; overflow-wrap: anywhere; padding-left: 2ch; text-indent: -2ch; }
.n-members .m-cols { display: grid; grid-template-columns: auto 1fr auto; column-gap: 12px; align-items: baseline; }
.m-cols .m-pk { font-weight: 600; }
.m-cols .m-type { color: var(--doc-muted); }
.m-cols .m-keys { display: flex; gap: 3px; justify-content: flex-end; }
.m-key { font: 600 9.5px/1.4 var(--doc-font); letter-spacing: .04em; padding: 0 4px; border-radius: 4px; border: 1px solid var(--doc-border); color: var(--doc-muted); }
.m-key.m-pk { font-weight: 700; color: var(--doc-text); background: var(--doc-surface); }
`;

function el(tag: string, cls: string, text?: string) {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}


// ---------------------------------------------------------------------------------------------
// Description → plugin

/** Types without numbers that still play step by step: each connection in the order of the text. */
const PLAYED_IN_ORDER = ['flow', 'eventstorming'];

export function buildGraphPlugin(spec: GraphSpec): GraphPluginDef {
  const tags = spec.tags ?? {};
  const arrows = spec.arrows ?? { '->': {} };
  const members = spec.members ?? false;
  const arrowKeys = Object.keys(arrows);

  // step player and tag filter; while playing, a click on a label jumps to its step
  const css = GRAPH_CSS + MEMBER_CSS + SPOTLIGHT_CSS
    + (spec.numbered || PLAYED_IN_ORDER.includes(spec.name) ? ':host(.sd-playing) [data-step] .sd-edge-label { pointer-events: auto; }\n' : '')
    + `.n{${lookCss(spec.node)}}`
    + Object.entries(tags).map(([k, l]) => `.t-${slug(k)}{${lookCss(l ?? {})}}`).join('\n')
    + '\n.sd-node { max-width: 260px; }\n'
    + cleanCss(spec.css ?? '');

  const style = (attrs: Record<string, string>): GraphStyle => ({
    direction: (attrs.direction ?? spec.direction ?? 'tb') === 'lr' ? 'RIGHT' : 'DOWN',
    layout: (GRAPH_LAYOUTS as string[]).includes(attrs.layout ?? '') ? attrs.layout as GraphLayout : spec.layout ?? 'layered',
    lanes: !!spec.lanes,
    look: canonicalKeyword('graphLook', attrs.look ?? '') as GraphLook | undefined,
    numbered: !!spec.numbered,
    transitions: !!spec.transitions,
    rank: (n: GNode) => n.tags.map((tag) => tags[tag]?.rank).find(Boolean),
    groupKind: (gt) => [...gt].reverse().map((tag) => tags[tag]?.kind).find(Boolean),
    row: members === true ? keyRow : undefined,
    // as in the CSS: the last kind in the description wins over earlier ones and over node
    shape: (n: GNode) => [spec.node, ...Object.keys(tags).filter((tag) => n.tags.includes(tag)).map((tag) => tags[tag])].reverse().find((l) => l?.shape)?.shape,
    nodeClass: (n: GNode) => ['n', ...n.tags.map((tag) => `t-${slug(tag)}`), members && n.members.length ? 'n-members' : ''].join(' '),
    renderNode(n, e, body) {
      const looks = n.tags.map((tag) => tags[tag]).filter(Boolean) as LookSpec[];
      const badge = looks.map((l) => l.badge).filter(Boolean).join(' ');
      const kind = [...looks].reverse().find((l) => l.kind)?.kind ?? spec.node?.kind;
      const head = members && n.members.length ? el('div', 'm-head') : e;
      // custom html template: last kind with html, otherwise the one of "node"
      const tpl = [...looks].reverse().find((l) => l.html)?.html ?? spec.node?.html;
      if (tpl) {
        e.classList.add('n-html');
        const box = document.createElement('div');
        box.className = 'sd-html';
        setHtml(box, fillHtml(tpl, { name: n.label, desc: body ? '' : n.desc, kind: kind ?? '', badge, tags: n.tags.join(', ') }));
        head.append(box);
        if (head !== e) e.append(head);
        if (members && n.members.length) renderMembers();
        if (body) e.append(body);
        return;
      }
      if (badge) head.append(el('div', 'sd-kind', badge));
      head.append(el('div', 'sd-title', n.label));
      if (kind) head.append(el('div', 'sd-kind', kind));
      if (head !== e) e.append(head);
      renderMembers();
      function renderMembers() {
        if (!(members && n.members.length)) return;
        const rows = n.members.map((m, i) => ({ m, i }));
        const groups = members === 'uml'
          ? [rows.filter(({ m }) => !m.includes('(')), rows.filter(({ m }) => m.includes('('))]
          : [rows];
        for (const g of groups) {
          if (!g.length) continue;
          const sec = el('div', members === true ? 'm-sec m-cols' : 'm-sec');
          for (const { m, i } of g) {
            if (members !== true) { sec.append(el('div', 'm-item', m)); continue; }
            // table columns: name and type lined up, the keys as marks at the right; the row number lets an edge attach (GraphStyle.row)
            const c = splitColumn(m), name = el('span', 'm-item m-name' + (c.keys.includes('PK') ? ' m-pk' : ''), c.name), keys = el('span', 'm-keys');
            name.dataset.row = String(i);
            for (const k of c.keys) keys.append(el('span', `m-key m-${k.toLowerCase()}`, k));
            sec.append(name, el('span', 'm-item m-type', c.type), keys);
          }
          e.append(sec);
        }
      }
      if (body) e.append(body);
      else if (n.desc) e.append(el('div', 'sd-desc', n.desc));
    },
    edge(arrow) {
      const a = arrows[arrow] ?? {};
      return { dashed: !!a.dashed, start: a.start, end: a.end ?? (a.start ? 'none' : 'arrow') };
    },
    // names in the document language; a kind with `kind` or `badge` already names itself in its box
    legend: canonicalKeyword('yesNo', attrs.legend ?? '') === 'no' ? undefined : {
      arrows: Object.fromEntries(arrowKeys.map((a) => [a, textIn(arrows[a] ?? {}, 'label', docLang()) ?? a])),
      kinds: Object.fromEntries(Object.entries(tags).filter(([, l]) => !l?.kind && !l?.badge).map(([k, l]) => [k, textIn(l ?? {}, 'label', docLang()) ?? k])),
    },
  });

  const tagOptions = Object.entries(tags).map(([tag, l]) => ({ tag, label: l?.label ?? l?.kind ?? tag }));
  const arrowOptions = arrowKeys.map((a) => ({ arrow: a, label: `${arrows[a]?.label ?? t('graph.connection')} (${a})` }));
  const syntax = graphSyntax(spec);

  const def: GraphPluginDef = {
    name: `sd-${spec.name}`,
    alias: spec.name,
    title: spec.title,
    icon: spec.icon ?? 'diamond',
    description: spec.description ?? '',
    useWhen: spec.useWhen,
    editor: 'graph',
    parts: { node: true },
    attributes: graphAttributes(spec),
    // read when inserting: the example in the document language of the open page
    get template() { return graphTemplate(spec); },
    syntax,
    css,
    dialect: graphDialect(spec),
    style,
    nodeFields: members ? ['members', 'tags'] : ['desc', 'tags'],
    tagOptions,
    defaultArrow: arrowKeys[0],
    arrowOptions,
    newEdgeLabel: (m, from) => spec.numbered
      ? nextStepLabel(m, from, typeof spec.numbered === 'object' ? spec.numbered.continue : [])
      : '',
    spec,
    render: (ctx: PluginCtx) => renderGraphPlugin(def, ctx),
    validate: (raw: string) => {
      // the base and every variant; an error in the base would come once per variant
      const d = graphDialect(spec);
      const texts = [raw, ...variantSections(raw.split('\n')).slice(1).map((v) => variantText(raw, d, v.name))];
      const errors = new Map(texts.flatMap((text) => parseGraph(text, d).errors).map((e) => [`${e.line} ${e.message}`, e]));
      return [...errors.values()];
    },
  };
  return def;
}

async function renderGraphPlugin(def: GraphPluginDef, ctx: PluginCtx) {
  const root = ctx.root;
  // with variants each one is drawn in its own box, the switch shows one (plugins/spotlight.ts); the preview edits the base
  const names = variantSections(ctx.raw.split('\n')).map((v) => v.name);
  const old = [...root.children] as HTMLElement[];
  const boxes: (HTMLElement | ShadowRoot)[] = names.length ? names.map((name) => {
    let box = old.find((b) => b.classList.contains('sd-variant') && b.dataset.variant === name);
    if (!box) { box = root.appendChild(document.createElement('div')); box.className = 'sd-variant'; box.dataset.variant = name; }
    return box;
  }) : [root];
  // boxes of variants that are gone, and a drawing without variants once there are some
  old.forEach((e) => { if (e.matches('.sd-variant') ? !boxes.includes(e) : names.length && e.matches('.sd-graph, .sd-legend, .sd-error')) e.remove(); });
  const free = new Set<string>(), inOrder = PLAYED_IN_ORDER.includes(def.spec.name);
  let interaction: Interaction | undefined;
  for (const [i, box] of boxes.entries()) {
    const model = parseGraph(i ? variantText(ctx.raw, def.dialect, names[i]) : ctx.raw, def.dialect);
    if (!i) interaction = previewInteraction(def, ctx, model);
    await drawGraph(box, model, def.style(ctx.attrs), {
      positions: ctx.positions,
      renderPart: (c, html, off) => ctx.renderFragment(c, html, off),
      interaction: i ? undefined : interaction,
      label: def.title,
      link: ctx.linkAttrs,
    });
    if ((def.spec.numbered || inOrder) && !interaction) markSteps(box, model, inOrder);
    if (!interaction) markTags(box, model, def.spec.tags ?? {}, free);
  }
  if ((def.spec.numbered || inOrder) && !interaction) addStepPlayer(root);
  if (!interaction) addTagFilter(root, [...free]);
  addVariantSwitch(root, names);
}

/** Marks elements with their free tags (not kinds of the type) and their teams, also those named at the group, and collects them in `free`, for the filter chips (plugins/spotlight.ts). */
function markTags(root: ParentNode, model: GraphModel, kinds: Record<string, unknown>, free: Set<string>) {
  root.querySelectorAll<HTMLElement>('.sd-node[data-id]').forEach((el) => {
    const n = model.nodes.get(el.dataset.id!);
    const tags = n ? [...n.tags.filter((tag) => !(tag in kinds) && !isTeam(tag)), ...teamsOf(model, n)] : [];
    if (tags.length) { el.dataset.tags = tags.join(','); styleLast(el); } // no empty attribute: the HTML stays as before for untagged diagrams
    tags.forEach((tag) => free.add(tag));
  });
}

/** Marks connections and elements with their steps, for the step player (plugins/spotlight.ts). */
function markSteps(root: ParentNode, model: GraphModel, inOrder: boolean) {
  const byEdge = new Map<string, number>(), byNode = new Map<string, Set<number>>();
  for (const [e, n] of edgeSteps(model, inOrder)) {
    byEdge.set(`${e.line} ${e.from} ${e.to}`, n);
    for (const id of [e.from, e.to]) byNode.set(id, (byNode.get(id) ?? new Set()).add(n));
  }
  // the line (g.sd-edge) and, above all lines, its label (foreignObject)
  root.querySelectorAll<SVGElement>('.sd-graph-edges > [data-line]').forEach((g) => {
    const n = byEdge.get(`${g.dataset.line} ${g.dataset.from} ${g.dataset.to}`);
    if (n === undefined) g.dataset.steps = '';
    else g.dataset.step = String(n);
  });
  root.querySelectorAll<HTMLElement>('.sd-node[data-id]').forEach((el) => { el.dataset.steps = [...byNode.get(el.dataset.id!) ?? []].join(' '); styleLast(el); });
}

/**
 * Moves the style attribute behind the data attributes just set, so the written HTML has one attribute order
 * whether the drawing placed the element before or after the marking (`dyadox build` must give the same file twice).
 */
function styleLast(el: Element) {
  const style = el.getAttribute('style');
  if (style === null) return;
  el.removeAttribute('style');
  el.setAttribute('style', style);
}

// ---------------------------------------------------------------------------------------------
// Preview in the HTML editor: create, edit, move and delete elements and connections without
// opening the graph editor. Keys (Del, Enter, P) via commands in the scope "preview".

/** Finds a connection again across changes: ends plus approximate line. */
interface EdgeKey { from: string; to: string; line: number }

/** Selection per diagram element (survives redrawing): an element or a connection. */
const previewSel = new WeakMap<HTMLElement, { node?: string; edge?: EdgeKey }>();

/** Target of Del/Enter/P: the preview with the most recently set selection. */
interface PreviewHandle {
  el: HTMLElement;
  remove(): void;
  edit(): void;
  unpin(): void;
  unpinAll(): void;
  pinned(): boolean;
  anyPinned(): boolean;
}
let activePreview: PreviewHandle | null = null;
const previewReady = () => !!activePreview && activePreview.el.isConnected;
/** Del/Enter/P in the preview. Registered by boot.ts: the render mode needs no commands (and no editor). */
export function bindPreviewCommands(bind: typeof bindCommand) {
  bind('graphPreview.delete', () => activePreview?.remove(), previewReady);
  bind('graphPreview.edit', () => activePreview?.edit(), previewReady);
  bind('graphPreview.unpin', () => activePreview?.unpin(), () => previewReady() && !!activePreview?.pinned());
  bind('graphPreview.unpinAll', () => activePreview?.unpinAll(), () => previewReady() && !!activePreview?.anyPinned());
}

function rerender(el: HTMLElement) {
  (el as HTMLElement & { scheduleRender?: () => void }).scheduleRender?.();
}

/** Name as the key if it can be written that way; otherwise a key ($…) plus displayed name. */
const plainName = (n: string) => /^[\p{L}\p{N}][\p{L}\p{N} _.&/-]*$/u.test(n) && !/->|--|<-/.test(n);

/** The connection for `k` in the (possibly changed) model: same ends, nearest line. */
export function findEdge<E extends { from: string; to: string; line: number }>(edges: E[], k: EdgeKey): E | undefined {
  return edges.filter((e) => e.from === k.from && e.to === k.to).sort((a, b) => Math.abs(a.line - k.line) - Math.abs(b.line - k.line))[0];
}

function previewInteraction(def: GraphPluginDef, ctx: PluginCtx, model: GraphModel): Interaction | undefined {
  const { savePositions: save, editRaw } = ctx;
  if (!save || !editRaw) return undefined;
  const d = def.dialect;
  const withDesc = def.nodeFields.includes('desc');
  const cur = previewSel.get(ctx.el) ?? {};
  const selNode = cur.node && model.nodes.has(cur.node) ? cur.node : undefined;
  const selEdge = cur.edge ? findEdge(model.edges, cur.edge) : undefined;

  const select = (next: { node?: string; edge?: EdgeKey }) => {
    previewSel.set(ctx.el, next);
    if (!next.node && !next.edge && activePreview?.el === ctx.el) activePreview = null;
    else if (next.node || next.edge) activePreview = handle(next);
    rerender(ctx.el);
  };
  /** Error text if another element (other than `exceptId`) or a group already has this name. */
  const taken = (name: string, exceptId?: string) => {
    const other = [...model.nodes.values()].some((n) => n.id !== exceptId && (n.id === name || n.label === name));
    return other || model.groups.has(name) ? t('graph.previewNameTaken', { name }) : '';
  };
  const labelOf = (id: string) => model.nodes.get(id)?.label ?? id;

  // --- elements --------------------------------------------------------------------------------

  /** Creates an element: asks for name/description, then inserts it, pins it and connects it to `from` (default: the selected one) if any. */
  const addAt = (pos: { x: number; y: number }, group: string | undefined, from = selNode) => {
    openNodeDialog({
      title: from ? t('graph.previewNewAfter', { name: labelOf(from) }) : group ? t('graph.previewNewIn', { group }) : t('graph.previewNew'),
      name: '', desc: '', withDesc,
      check: (n) => taken(n),
      save: (name, desc) => {
        let id = name;
        editRaw((raw) => {
          id = plainName(name) ? name : G.uniqueRef(parseGraph(raw, d), name);
          raw = G.addNode(raw, d, id, group);
          if (id !== name) raw = G.setLabel(raw, d, id, name);
          if (desc && withDesc) raw = G.setNode(raw, d, id, { desc });
          if (from) raw = G.addEdge(raw, d, from, id, def.defaultArrow, def.newEdgeLabel(parseGraph(raw, d), from));
          return raw;
        });
        // With a single file (core/single.ts) no position can be kept: the layout places the new element
        if (!single.value) save({ [id]: pos });
        select({ node: id });
      },
    });
  };

  const editNode = (id: string) => {
    const n = model.nodes.get(id);
    if (!n) return;
    openNodeDialog({
      title: t('graph.previewEditElement'),
      name: n.label, desc: n.desc, withDesc,
      check: (name) => taken(name, id),
      save: (name, desc) => {
        let newId = id;
        editRaw((raw) => {
          if (name !== n.label) {
            if (isRef(id) || !plainName(name)) raw = G.setLabel(raw, d, id, name);
            else { raw = G.renameNode(raw, d, id, name); newId = name; }
          }
          if (withDesc && desc !== n.desc) raw = G.setNode(raw, d, newId, { desc });
          return raw;
        });
        // the pinned position moves with the key
        const pos = ctx.positions?.[id];
        if (newId !== id && pos) save({ [newId]: pos }, [id]);
        if (newId !== id) select({ node: newId });
      },
      remove: () => removeNode(id),
      unpin: ctx.positions?.[id] ? () => save({}, [id]) : undefined,
    });
  };

  const removeNode = (id: string) => {
    editRaw((raw) => G.deleteNode(raw, d, id));
    if (ctx.positions?.[id]) save({}, [id]);
    select({});
  };

  // --- connections ----------------------------------------------------------------------------

  /** Works on the current text: finds the line of the connection in it. */
  const onEdge = (k: EdgeKey, change: (raw: string, line: number) => string) => {
    editRaw((raw) => {
      const e = findEdge(parseGraph(raw, d).edges, k);
      return e ? change(raw, e.line) : raw;
    });
  };

  /** `newLabel`: the connection was just created with this label (not yet in the drawn model). */
  const editEdge = (k: EdgeKey, newLabel?: string) => {
    const isNew = newLabel !== undefined;
    const e = findEdge(model.edges, k);
    openNodeDialog({
      title: t(isNew ? 'graph.previewNewEdge' : 'graph.previewEdge', { from: labelOf(k.from), to: labelOf(k.to) }),
      // a suggested step stays, the activity is written behind it
      name: isNew ? (newLabel ? `${newLabel} ` : '') : e?.label ?? '',
      caretAtEnd: isNew && !!newLabel, desc: '', withDesc: false,
      nameLabel: t('graph.previewEdgeLabel'), allowEmpty: true,
      check: () => '',
      save: (label) => onEdge(k, (raw, line) => G.setEdge(raw, d, line, { label })),
      remove: isNew ? undefined : () => removeEdge(k),
    });
  };

  const removeEdge = (k: EdgeKey) => {
    onEdge(k, (raw, line) => G.deleteEdge(raw, line));
    select({});
  };

  const connect = (from: string, to: string) => {
    let k: EdgeKey | undefined;
    let label = '';
    editRaw((raw) => {
      label = def.newEdgeLabel(parseGraph(raw, d), from);
      const next = G.addEdge(raw, d, from, to, def.defaultArrow, label);
      const e = [...parseGraph(next, d).edges].reverse().find((x) => x.from === from && x.to === to);
      if (e) k = { from, to, line: e.line };
      return next;
    });
    if (!k) return;
    select({ edge: k });
    editEdge(k, label);
  };

  // --- key target ------------------------------------------------------------------------------

  function handle(sel: { node?: string; edge?: EdgeKey }): PreviewHandle {
    const { node, edge } = sel;
    return {
      el: ctx.el,
      remove: () => (node ? removeNode(node) : edge && removeEdge(edge)),
      edit: () => (node ? editNode(node) : edge && editEdge(edge)),
      unpin: () => node && save!({}, [node]),
      unpinAll: () => save!({}, Object.keys(ctx.positions ?? {})),
      pinned: () => !!node && !!ctx.positions?.[node],
      anyPinned: () => Object.keys(ctx.positions ?? {}).length > 0,
    };
  }
  // Del/Enter/P should work with the functions of this (latest) drawing
  if (activePreview?.el === ctx.el) {
    activePreview = selNode ? handle({ node: selNode }) : selEdge ? handle({ edge: { from: selEdge.from, to: selEdge.to, line: selEdge.line } }) : null;
  }

  return {
    moveOnly: true,
    selected: selEdge ? { kind: 'edge', line: selEdge.line } : null,
    selectedNodes: selNode ? [selNode] : [],
    onSelect: (s) => {
      if (s?.kind === 'edge') {
        const e = model.edges.find((x) => x.line === s.line);
        select(e ? { edge: { from: e.from, to: e.to, line: e.line } } : {});
      } else select({});
    },
    onSelectNodes: (ids) => select(ids.length ? { node: ids[0] } : {}),
    onMove: (moves) => save(moves),
    onLane: (moves) => editRaw((raw) => Object.entries(moves).reduce((r, [id, lane]) => G.moveToGroup(r, d, id, lane), raw)),
    onConnect: connect,
    onAddAt: addAt,
    onEditNode: editNode,
    onEditEdge: (line) => {
      const e = model.edges.find((x) => x.line === line);
      if (e) editEdge({ from: e.from, to: e.to, line: e.line });
    },
  };
}

export function registerGraphPlugin(def: GraphPluginDef) {
  graphPlugins.set(def.name, def);
  registerPlugin(def);
}

export function unregisterGraphPlugin(name: string) {
  graphPlugins.delete(name);
}

// Module with state (registrations, custom elements): reload the whole page on changes,
// otherwise an open tab shows types as "unknown".
if (import.meta.hot) import.meta.hot.accept(() => location.reload());
