// Read only: a page that embeds the editor (lib.ts, mountEditor) may open the files for reading only, with a reason the
// editor shows (e.g. "This space comes from a repo"). Then nothing changes a file: commands that write are not
// offered, pages open in the read view, code views take no input, and the store refuses every change (store.ts). The
// server checks anyway; this only spares people the surprise of an edit that cannot be saved.
import { ref, shallowRef } from 'vue';

/** Why the files cannot be changed now; null = writable. */
export const readOnly = ref<string | null>(null);

/** A button next to the reason, e.g. to allow editing (the page that embeds the editor does it). */
export interface LockAction { label: string; run(): void }
export const lockAction = shallowRef<LockAction | null>(null);

/** The reason holds for the open file only: the tree goes on showing everything (core/tree.ts). */
export const lockedFileOnly = ref(false);

export function setReadOnly(reason: string | null | undefined, action?: LockAction | null, fileOnly = false): void {
  readOnly.value = reason?.trim() || null;
  lockedFileOnly.value = readOnly.value !== null && fileOnly;
  lockAction.value = (readOnly.value && action) || null;
}

/** Commands that change files, by id; `md.` and `tree.` commands that only move the focus or show something stay. */
const WRITING = new Set([
  'app.undo', 'app.redo', 'app.searchReplace', 'app.fixProblem', 'docs.addShipped', 'viz.editFile',
  'page.newSub', 'page.newViz', 'page.fromTemplate', 'page.rename', 'page.delete', 'page.moveTo',
  'tree.rename', 'tree.delete', 'tree.newPage', 'tree.fromTemplate', 'tree.newViz', 'tree.newFolder', 'tree.cut', 'tree.paste',
  'tree.moveUp', 'tree.moveDown', 'tree.moveTo', 'tree.select', 'tree.selectUp', 'tree.selectDown',
  'md.bold', 'md.italic', 'md.strike', 'md.code', 'md.link', 'md.paragraph', 'md.h1', 'md.h2', 'md.h3', 'md.ul', 'md.ol', 'md.task',
  'md.quote', 'md.table', 'md.rule', 'md.insertFile', 'md.diagram', 'md.enter', 'md.fixLink', 'md.mode.edit', 'md.mode.raw', 'md.toggleRaw',
  'md.width.default', 'md.width.full', 'md.width.readable', 'md.width.wide',
  'graph.addNode', 'graph.alignBottom', 'graph.alignCenter', 'graph.alignLeft', 'graph.alignMiddle', 'graph.alignRight', 'graph.alignTop',
  'graph.connect', 'graph.delete', 'graph.distributeX', 'graph.distributeY', 'graph.duplicate', 'graph.moveDown', 'graph.moveLeft',
  'graph.moveRight', 'graph.moveUp', 'graph.paste', 'graph.rename', 'graph.toggleArrow', 'graph.toggleDirection', 'graph.unpinAll',
  'graph.unpinSelected',
  'board.delete', 'board.moveDown', 'board.moveLeft', 'board.moveRight', 'board.moveUp',
  'timeline.addBar', 'timeline.addLane', 'timeline.addMilestone', 'timeline.delete', 'timeline.endEarlier', 'timeline.endLater',
  'timeline.moveLeft', 'timeline.moveRight', 'timeline.rename',
]);

/** The command changes files and is therefore off while read only. */
export function blockedByReadOnly(id: string): boolean {
  return readOnly.value !== null && WRITING.has(id);
}
