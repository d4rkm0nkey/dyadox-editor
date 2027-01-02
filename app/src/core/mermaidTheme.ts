// Mermaid in the colors of the docs. Mermaid writes every color as var(--mermaid-<name>, <its default>), so CSS is
// enough: light, dark and a theme.css of the docs apply without drawing again, also in the built site.
// Only for diagrams without a theme of their own (class "own" on the wrapper, see mermaidElement.ts).

/** `percent` of the n-th series color (1–4, then again from 1) on the background of the docs. */
const mixOf = (n: number, percent: number) => `color-mix(in srgb, var(--doc-series-${((n - 1) % 4) + 1}) ${percent}%, var(--doc-bg))`;

/** Names that take the same value; names Mermaid derives from these are not listed. */
const COLORS: [string, string][] = [
  ['background canvasBkg edgeLabelBackground altSectionBkgColor tertiaryColor gitCherryPickInk', 'var(--doc-bg)'],
  ['primaryTextColor textColor nodeTextColor titleColor secondaryTextColor tertiaryTextColor noteTextColor classText actorTextColor'
    + ' signalColor signalTextColor loopTextColor labelTextColor compositeTitleColor commitLabelColor tagLabelColor scaleLabelColor'
    + ' flowchartEdgeLabelColor classEdgeLabelColor erEdgeLabelColor stateEdgeLabelColor blockEdgeLabelColor c4EdgeLabelColor'
    + ' requirementEdgeLabelColor usecaseEdgeLabelColor agentflowEdgeLabelColor quadrant1TextFill quadrant2TextFill quadrant3TextFill'
    + ' quadrant4TextFill treeViewLabelColor treeViewDirLabelColor cynefinLabelColor taskTextDarkColor taskTextOutsideColor', 'var(--doc-text)'],
  ['lineColor arrowheadColor canvasLineColor emSwimlaneLabelColor treeViewDescriptionColor treeViewIconColor c4BoundaryColor', 'var(--doc-muted)'],
  ['mainBkg primaryColor erMarkerFill compositeTitleBackground labelBoxBkgColor requirementBackground secondaryColor commitLabelBackground tagLabelBackground'
    + ' usecaseBkg usecaseActorBkg emUiFill emProcessorFill railroadTerminalFill', 'var(--doc-surface)'],
  ['clusterBkg altBackground rowOdd quadrant1Fill quadrant3Fill emSwimlaneBackgroundOdd', 'color-mix(in srgb, var(--doc-surface) 60%, var(--doc-bg))'],
  ['quadrant2Fill quadrant4Fill', 'var(--doc-bg)'],
  ['nodeBorder primaryBorderColor secondaryBorderColor tertiaryBorderColor usecaseBorder usecaseActorBorder actorLineColor commitLineColor', 'var(--doc-border-strong)'],
  ['clusterBorder pieOuterStrokeColor gridColor radarGraticuleColor emSwimlaneBackgroundStroke archGroupBorderColor', 'var(--doc-border)'],
  ['activationBkgColor excludeBkgColor', 'var(--doc-surface-2)'],
  ['activationBorderColor', 'var(--doc-border-strong)'],
  ['noteBkgColor', 'var(--doc-warning-bg)'],
  ['noteBorderColor treeViewHighlightStroke', 'var(--doc-warning)'],
  ['sequenceNumberColor', 'var(--doc-bg)'],
  // Gantt: the states as in <gantt>
  ['taskBkgColor', mixOf(1, 16)], ['taskBorderColor', 'var(--doc-series-1)'],
  ['activeTaskBkgColor', mixOf(1, 45)], ['activeTaskBorderColor', 'var(--doc-series-1)'],
  ['doneTaskBkgColor', 'var(--doc-surface-2)'], ['doneTaskBorderColor', 'var(--doc-border-strong)'],
  ['critBkgColor', 'color-mix(in srgb, var(--doc-danger) 18%, var(--doc-bg))'], ['critBorderColor todayLineColor wardleyEvolutionColor cynefinCliffColor', 'var(--doc-danger)'],
  ['taskTextColor critTextColor', 'var(--doc-text)'],
  ['sectionBkgColor sectionBkgColor2', 'var(--doc-surface)'],
  // C4: people, own systems and external ones
  ['c4PersonBgColor', 'color-mix(in srgb, var(--doc-person) 16%, var(--doc-bg))'], ['c4PersonBorderColor', 'var(--doc-person)'],
  ['c4SystemBgColor c4ContainerBgColor c4ComponentBgColor', 'color-mix(in srgb, var(--doc-system) 14%, var(--doc-bg))'],
  ['c4SystemBorderColor c4ContainerBorderColor c4ComponentBorderColor', 'var(--doc-system)'],
  ['c4ExternalPersonBgColor c4ExternalSystemBgColor c4ExternalContainerBgColor', 'var(--doc-surface)'],
  ['c4ExternalPersonBorderColor c4ExternalSystemBorderColor c4ExternalContainerBorderColor', 'var(--doc-border-strong)'],
  // Event modeling, Cynefin, use cases
  ['emCommandFill cynefinComplicatedBg', mixOf(1, 14)], ['emCommandStroke usecaseIncludeLine', 'var(--doc-series-1)'],
  ['emEventFill cynefinChaoticBg', mixOf(2, 14)], ['emEventStroke usecaseExtendLine', 'var(--doc-series-2)'],
  ['emReadModelFill cynefinComplexBg', mixOf(3, 14)], ['emReadModelStroke', 'var(--doc-series-3)'],
  ['cynefinClearBg', mixOf(4, 14)], ['cynefinConfusionBg', 'var(--doc-surface)'],
  ['pieStrokeColor', 'var(--doc-bg)'],
  ['railroadTerminalStroke', 'var(--doc-border-strong)'],
];

/** Series with a number: they go through the four colors of the docs. [name, first number, value] */
const SERIES: [string, number, (n: number) => string][] = [
  ['pie', 1, (n) => mixOf(n, n > 4 ? 45 : 80)],
  ...['mindmapSectionFill', 'timelineSlotFill', 'kanbanColumn', 'gitBranchLabelBkg', 'packetBlockFill', 'treemapSectionFill', 'fillType']
    .map((name): [string, number, (n: number) => string] => [name, name === 'mindmapSectionFill' ? 1 : 0, (n) => mixOf(n, 14)]),
  ['treemapLeafFill', 0, (n) => mixOf(n, 28)],
  ...['mindmapSectionBorder', 'timelineSlotBorder', 'kanbanColumnStroke', 'packetBlockStroke', 'cScalePeer']
    .map((name): [string, number, (n: number) => string] => [name, name === 'mindmapSectionBorder' ? 1 : 0, (n) => `var(--doc-series-${n})`]),
  ...['kanbanColumnLabel', 'cScaleLeafLabel'].map((name): [string, number, (n: number) => string] => [name, 0, () => 'var(--doc-text)']),
];

const numbered = SERIES.flatMap(([name, first, value]) => Array.from({ length: 12 }, (_, i) => `--mermaid-${name}${first + i}: ${value(name === 'pie' ? i + 1 : (i % 4) + 1)};`));
const named = COLORS.flatMap(([names, value]) => names.split(' ').map((n) => `--mermaid-${n}: ${value};`));

export const MERMAID_CSS = `
.sd-mm:not(.own) {
  --mermaid-strokeWidth: var(--doc-node-line-width);
  --mermaid-dropShadow: none;
  ${[...named, ...numbered].join('\n  ')}
}`;

// ---------------------------------------------------------------------------------------------
// Colors Mermaid writes as fixed values: the palettes of some types (participants, classes, curves, bars, sets). They
// have to be real colors, var() is refused. So each slot gets a placeholder no diagram has, and the finished picture
// gets the color of the theme in its place.

const SLOTS = 12;
const PREFIX = '#0d0a';
const slots = (palette: number) => Array.from({ length: SLOTS }, (_, i) => PREFIX + (palette * 16 + i).toString(16).padStart(2, '0'));
const [BORDER, FILL, SERIES_COLOR, TEXT] = [1, 2, 3, 4];

/** Config for Mermaid with the placeholders. */
export const PALETTE = {
  themeVariables: {
    borderColorArray: slots(BORDER),
    bkgColorArray: slots(FILL),
    seriesColorArray: slots(SERIES_COLOR),
    plotColorArray: slots(SERIES_COLOR),
    xyChart: { plotColorPalette: slots(SERIES_COLOR).join(',') },
  },
  journey: { actorColours: slots(SERIES_COLOR), sectionColours: slots(TEXT) },
};

/** Radar charts read another list, from which other types derive their own colors: only for them. */
export const RADAR_PALETTE = { themeVariables: Object.fromEntries(slots(SERIES_COLOR).map((c, i) => [`cScale${i}`, c])) };

/** The n-th color of a series from 0: the four of the docs, then the same four lighter. */
const seriesColor = (n: number) => (n % 8 < 4 ? `var(--doc-series-${(n % 4) + 1})` : mixOf(n + 1, 55));
/** Sankey diagrams take their colors from a list without a setting. */
const SANKEY = ['#4e79a7', '#f28e2c', '#e15759', '#76b7b2', '#59a14f', '#edc949', '#af7aa1', '#ff9da7', '#9c755f', '#bab0ab'];
/** Participants, classes and tables: one color for all, as in our own types. A color for each would mean nothing. */
const PLAIN = /^(sequence|class|er)/;

export function paletteToTheme(svg: string, type: string): string {
  const out = svg.replace(new RegExp(`${PREFIX}([0-9a-f])([0-9a-f])\\b`, 'gi'), (_m, p: string, i: string) => {
    const palette = parseInt(p, 16), n = parseInt(i, 16);
    if (palette === TEXT) return 'var(--doc-text)';
    if (palette === SERIES_COLOR) return seriesColor(n);
    if (PLAIN.test(type)) return palette === FILL ? 'var(--doc-surface)' : 'var(--doc-border-strong)';
    return palette === FILL ? mixOf(n + 1, 14) : seriesColor(n);
  });
  return type === 'sankey' ? out.replace(new RegExp(SANKEY.join('|'), 'gi'), (c) => seriesColor(SANKEY.indexOf(c.toLowerCase()))) : out;
}
