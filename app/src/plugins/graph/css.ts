// Styles of a drawn graph and shrinking wide diagrams to the text column.
import { FONT, LABEL_FONT } from './route';
import { STEP_CSS } from './steps';
import { MIND_LINE } from './tree';

/** Smallest scale for a diagram wider than the text column: below it the text gets too small to read. */
export const MIN_FIT_SCALE = 0.6;

/**
 * Sets `prop` to column width / natural width (--sd-w). Dividing two lengths is recent; before that, tan(atan2(a, b)) is
 * a / b as a plain number. WebKit takes cqi as 0 in there, which made every diagram as small as allowed.
 */
export const fitScale = (prop: string) => `${prop}: clamp(${MIN_FIT_SCALE}, tan(atan2(100cqi - 1px, var(--sd-w))), 1);
    @supports (width: calc(1px * (1px / 1px))) { ${prop}: clamp(${MIN_FIT_SCALE}, (100cqi - 1px) / var(--sd-w), 1); }`;

// Shrinking to the column: only inside a container named sd-column (editor and read mode: .cm-lp-body,
// built page: .sd-doc), so the graph editor, the full screen, print and `dyadox render` keep the natural size.
// transform instead of zoom: zoom lays out the text again at the smaller size, and labels wrap differently than
// measured. The negative margins give back the height and width the transform does not shrink (the width counts
// where the diagram scrolls in its own element: an embedded .viz, the built page).
// −1px keeps rounding from causing a scroll bar.
// The element sets its natural size as --sd-w and --sd-h (also the sequence diagram).
export const fitToColumn = (sel: string) => `@container sd-column (min-width: 0) {
  ${sel} { ${fitScale('--sd-z')}
    transform: scale(var(--sd-z)); transform-origin: 0 0; margin-bottom: calc(var(--sd-h) * (var(--sd-z) - 1) + 4px);
    margin-right: calc(var(--sd-w) * (var(--sd-z) - 1)); }
}`;
export const GRAPH_CSS = `
.sd-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
.sd-lanes .sd-lane { border-radius: 0; background: color-mix(in srgb, var(--doc-primary) 3%, transparent); border-color: color-mix(in srgb, var(--doc-border-strong) 60%, var(--doc-bg)); }
.sd-lanes .sd-lane.sd-lane-alt { background: color-mix(in srgb, var(--doc-text) 2.5%, transparent); }
.sd-lanes-lr .sd-lane + .sd-lane { border-top: none; }
.sd-lanes-tb .sd-lane + .sd-lane { border-left: none; }
.sd-lanes .sd-lane > .sd-group-label { display: flex; align-items: center; justify-content: center; text-align: center; box-sizing: border-box;
  font-size: 12.5px; color: var(--doc-text); padding: 6px 10px; background: color-mix(in srgb, var(--doc-primary) 6%, transparent); }
.sd-lanes-lr .sd-lane > .sd-group-label { left: 0; top: 0; bottom: 0; width: 120px; border-right: 1px solid color-mix(in srgb, var(--doc-border-strong) 60%, var(--doc-bg)); }
.sd-lanes-tb .sd-lane > .sd-group-label { left: 0; top: 0; right: 0; height: 40px; border-bottom: 1px solid color-mix(in srgb, var(--doc-border-strong) 60%, var(--doc-bg)); }
.sd-graph { position: relative; font-family: var(--doc-font); color: var(--doc-text); margin: 4px 0; }
${fitToColumn('.sd-graph')}
.sd-graph-edges { position: absolute; left: 0; top: 0; overflow: visible; pointer-events: none; }
.sd-graph-edit .sd-graph-edges { pointer-events: auto; }
.sd-graph-move .sd-graph-edges { pointer-events: none; }
.sd-graph-move .sd-edge-hit { pointer-events: stroke; cursor: pointer; }
.sd-graph-move .sd-edge-label, .sd-graph-edit .sd-edge-label { pointer-events: auto; cursor: pointer; }
.sd-graph-move { outline: none; margin-top: 30px; }
.sd-add { position: absolute; left: 0; top: -30px; z-index: 9; border: 1px solid var(--doc-border); background: var(--doc-bg); color: var(--doc-muted);
  font: 600 12px var(--doc-font); padding: 3px 9px; border-radius: 8px; cursor: pointer; opacity: .75; }
.sd-add:hover { opacity: 1; color: var(--doc-primary); border-color: var(--doc-primary); }
.sd-node { position: absolute; box-sizing: border-box; border-radius: var(--doc-node-radius);
  border: var(--doc-node-line-width) solid var(--doc-border-strong); background: var(--doc-bg); padding: 9px 14px;
  font-size: ${FONT.title.size}px; line-height: 1.35; text-align: center; overflow: hidden; z-index: 2;
  display: flex; flex-direction: column; justify-content: center; }
:is(.sd-graph, .sd-legend) .sd-node[data-shape] { background: none; border: 0; border-radius: 0; box-shadow: none; }
.sd-shape { position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: -1; }
.sd-shape path { fill: var(--n-fill, var(--doc-bg)); stroke: var(--n-line, var(--doc-border-strong)); stroke-width: var(--doc-node-line-width); }
/* Legend: small samples with the classes of the drawing; a kind may still set its own proportion (circle) and margin (ring) */
.sd-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; margin: 2px 0 8px; font: 11.5px/1.4 var(--doc-font); color: var(--doc-muted); }
.sd-legend > span { display: inline-flex; align-items: center; gap: 6px; }
.sd-legend .sd-node { position: relative; flex: none; width: auto; height: 16px; min-width: 0; max-width: none; padding: 0; }
.sd-legend :where(.sd-node) { aspect-ratio: 7 / 5; margin: 0; }
.sd-legend .sd-shape path { vector-effect: non-scaling-stroke; }
.sd-legend-line { width: 48px; height: 16px; overflow: visible; flex: none; }
.sd-graph:not(.sd-graph-edit) .sd-node { position: absolute; }
.sd-node .sd-title { font-weight: ${FONT.title.weight}; letter-spacing: -.005em; }
.sd-node .sd-kind { font-size: ${FONT.kind.size}px; font-weight: ${FONT.kind.weight}; color: color-mix(in srgb, var(--n-accent, var(--doc-muted)) 70%, var(--doc-text)); letter-spacing: .03em; }
.sd-node .sd-desc { font-size: ${FONT.desc.size}px; color: color-mix(in srgb, currentColor 72%, transparent); margin-top: 2px; }
.sd-node-part { margin-top: 4px; text-align: left; }
.sd-node-part > :first-child { margin-top: 0; } .sd-node-part > :last-child { margin-bottom: 0; }
.sd-group { position: absolute; box-sizing: border-box; border: 1px solid color-mix(in srgb, var(--doc-primary) 14%, color-mix(in srgb, var(--doc-border-strong) 60%, var(--doc-bg)));
  background: color-mix(in srgb, var(--doc-primary) calc(var(--doc-node-tint) * .45), var(--doc-bg)); border-radius: var(--doc-radius); }
/* Depth alternates between tinted and plain, so a group stands out from the one around it at every level */
.sd-group-alt { background: var(--doc-bg); }
/* Groups are filled: the lines run above them, only the titles lie above the lines */
.sd-group-label { position: absolute; z-index: 1; left: 12px; top: 7px; font-size: 11.5px; font-weight: 600; color: color-mix(in srgb, var(--doc-muted) 80%, var(--doc-text)); }
.sd-group-kind { margin-left: 6px; padding: 0 5px; border: 1px solid var(--doc-border); background: var(--doc-bg); border-radius: var(--doc-radius-s); font-size: ${FONT.kind.size}px; font-weight: ${FONT.kind.weight}; }
.sd-edge-line { fill: none; stroke: var(--doc-muted); stroke-width: var(--doc-line-width); }
.sd-edge-line.sd-dashed { stroke-dasharray: 5 4; }
.sd-edge-halo { fill: none; stroke: var(--doc-bg); stroke-width: calc(var(--doc-line-width) + 6px); }
.sd-edge-hit { fill: none; stroke: transparent; stroke-width: 12; }
.sd-mk-fill { fill: var(--doc-muted); }
.sd-mk-open { fill: var(--doc-bg); stroke: var(--doc-muted); stroke-width: 1.2; }
.sd-mk-head { fill: var(--doc-muted); }
.sd-mk-line { fill: none; stroke: var(--doc-muted); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.sd-edge-label-wrap { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; pointer-events: none; }
.sd-edge-label { background: var(--doc-bg); color: color-mix(in srgb, var(--doc-muted) 80%, var(--doc-text)); font: ${FONT.label.weight} ${LABEL_FONT}px/1.3 var(--doc-font);
  padding: 2px 4px; border-radius: 5px; text-align: center; white-space: pre; }
.sd-edge-end { fill: color-mix(in srgb, var(--doc-muted) 80%, var(--doc-text)); font: ${FONT.label.weight} ${LABEL_FONT}px var(--doc-font);
  paint-order: stroke; stroke: var(--doc-bg); stroke-width: 3px; stroke-linejoin: round; }
.sd-edge-label-parts { text-align: left; }
.sd-label-event { color: var(--doc-text); }
.sd-label-guard { font-family: var(--doc-font-mono); font-size: ${FONT.guard.size}px; font-weight: ${FONT.guard.weight}; color: var(--doc-muted); }
.sd-label-action { font-style: italic; }
.sd-edge-label-step { display: inline-flex; align-items: center; gap: 5px; color: var(--doc-text); }
${STEP_CSS}
.sd-graph-edit .sd-node { cursor: grab; user-select: none; }
.sd-graph-edit .sd-node.sd-dragging { cursor: grabbing; opacity: .95; box-shadow: 0 12px 28px -8px rgba(16,18,24,.3); z-index: 5; }
.sd-graph-edit .sd-node.sd-fixed::after { content: ''; position: absolute; right: 3px; top: 3px; width: 11px; height: 11px; background: var(--doc-primary); opacity: .7;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z'/%3E%3C/svg%3E") center / contain no-repeat; }
.sd-graph-edit .sd-edge { cursor: pointer; }
.sd-graph-edit .sd-edge:hover .sd-edge-line { stroke: var(--doc-primary); }
.sd-selected.sd-node, .sd-selected.sd-group { outline: 2px solid var(--doc-primary); outline-offset: 3px; }
.sd-edge.sd-selected .sd-edge-line { stroke: var(--doc-primary); stroke-width: 2.5px; }
.sd-group-label { cursor: default; }
/* Linked element or group (drill-down): the name is the link, underlined like a link in the text */
.sd-team { font-size: ${FONT.desc.size}px; font-weight: 600; color: color-mix(in srgb, var(--doc-muted) 80%, currentColor); margin-top: 4px; overflow-wrap: anywhere; }
.sd-team svg { width: 1.1em; height: 1.1em; margin-right: .35em; vertical-align: -.17em; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; }
.n-members > .sd-team { padding: 5px 12px; margin: 0; text-align: center; border-top: 1px solid var(--doc-border); }
.sd-group-label > .sd-team { margin: 0 0 0 10px; font-size: inherit; color: inherit; }
.sd-lanes-lr .sd-lane > .sd-group-label { flex-wrap: wrap; align-content: center; }
.sd-link { color: inherit; text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); text-underline-offset: 3px; }
a.sd-link:hover { text-decoration-color: currentColor; }
a.sd-link:focus-visible { outline: 2px solid var(--doc-primary); outline-offset: 2px; border-radius: 2px; }
.sd-link.sd-broken { text-decoration: underline wavy var(--doc-danger); }
.sd-node-link { position: absolute; inset: 0; z-index: 1; text-decoration: none; }
/* Let clicks through the group area to the free area, the title stays clickable */
.sd-graph-edit .sd-group { pointer-events: none; }
.sd-graph-edit .sd-group-label { cursor: pointer; pointer-events: auto; }
.sd-connect { position: absolute; width: 14px; height: 14px; margin: -7px; display: none;
  border-radius: 50%; background: var(--doc-primary); border: 2px solid var(--doc-bg); cursor: crosshair; z-index: 6; }
.sd-connect-top { left: 50%; top: 0; } .sd-connect-right { left: 100%; top: 50%; }
.sd-connect-bottom { left: 50%; top: 100%; } .sd-connect-left { left: 0; top: 50%; }
.sd-node:is(:hover, .sd-selected):not(.sd-dragging) > .sd-connect { display: block; }
.sd-node:has(> .sd-connect):is(:hover, .sd-selected) { overflow: visible; }
/* A finger drags elements, handles and grips instead of scrolling; the handles are large enough for it */
.sd-graph-edit :is(.sd-node, .sd-connect, .sd-edge-grip) { touch-action: none; }
@media (pointer: coarse) {
  .sd-connect { width: 22px; height: 22px; margin: -11px; }
  .sd-edge-grip { width: 22px; height: 22px; margin: -11px; }
}
.sd-node.sd-drop { outline: 2px dashed var(--doc-primary); outline-offset: 3px; }
.sd-edge-grip { position: absolute; box-sizing: border-box; width: 12px; height: 12px; margin: -6px; border-radius: 50%;
  background: var(--doc-bg); border: 2px solid var(--doc-primary); cursor: move; z-index: 6; }
.sd-guide { position: absolute; z-index: 8; pointer-events: none; background: var(--doc-primary); }
.sd-guide-x { top: 0; bottom: 0; width: 1px; }
.sd-guide-y { left: 0; right: 0; height: 1px; }
.sd-rubber { position: absolute; border: 1.5px solid var(--doc-primary); background: color-mix(in srgb, var(--doc-primary) 10%, transparent); border-radius: 6px; z-index: 8; pointer-events: none; }
.sd-connect-line { stroke: var(--doc-primary); stroke-width: 2; stroke-dasharray: 4 3; }
/* Looks. Mono: the theme colours become the text colour, so kinds stay apart by fill, line style and shape */
:is(.sd-graph, .sd-legend).sd-look-mono { --doc-primary: var(--doc-text); --doc-person: var(--doc-text); --doc-system: var(--doc-text);
  --doc-success: var(--doc-text); --doc-warning: var(--doc-text); --doc-danger: var(--doc-text); --doc-warning-bg: var(--doc-surface);
  --doc-series-1: var(--doc-text); --doc-series-2: var(--doc-text); --doc-series-3: var(--doc-text); --doc-series-4: var(--doc-text); }
/* Sketch: lines and outlines tremble (SVG filter). A border is drawn again by ::before and trembles there, so the text stays sharp. */
.sd-look-sketch :is(.sd-edge-line, .sd-shape path) { filter: url(#sd-sketch); }
.sd-look-sketch :is(.sd-node, .sd-group) { border-image: linear-gradient(transparent, transparent) 1; background-clip: padding-box; overflow: visible; }
.sd-look-sketch :is(.sd-node, .sd-group)::before { content: ''; position: absolute; inset: calc(-1 * var(--doc-node-line-width)); border: inherit; border-image: none; border-radius: inherit;
  filter: url(#sd-sketch); pointer-events: none; }
/* Mind map: main branches tinted in their colour, below them text on a line that continues the branch */
.sd-mind :where(.sd-edge[style]) .sd-edge-line { stroke: var(--sd-branch); stroke-width: ${MIND_LINE}px; }
.sd-mind .sd-node[data-depth="1"] { --n-line: var(--sd-branch); --n-fill: color-mix(in srgb, var(--sd-branch) 10%, var(--doc-bg)); border-color: var(--n-line); background: var(--n-fill); }
.sd-mind .sd-node[data-depth="2"] { background: none; border-width: 0 0 ${MIND_LINE}px; border-color: var(--sd-branch); border-radius: 0; box-shadow: none; padding: 2px 4px; justify-content: flex-end; }
.sd-mind .sd-node[data-depth="2"] .sd-title { font-weight: 500; }
`;
