// Look of the git graph: what the styles (plugin.ts) and the drawing (gitGraph.ts) share.

/** Size of messages and branch names, and of tags, in px */
export const TEXT = 12.5, TAG = 11.5;

/** Color of a branch: the first data series of the theme for the first branch alone, the others in turn */
export const colorOf = (b: number) => (b ? 1 + ((b - 1) % 3) : 0);
export const laneColor = (b: number) => ['var(--doc-series-1, var(--doc-primary))', 'var(--doc-series-2, var(--doc-system))', 'var(--doc-series-3, var(--doc-success))', 'var(--doc-series-4, var(--doc-warning))'][b];
