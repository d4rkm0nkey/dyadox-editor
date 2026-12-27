// One file without its folder: a page that embeds the editor (lib.ts, mountEditor) may open a single file, e.g. one the
// person picked on their computer. The editor then shows no file tree and offers nothing that needs a second file.
// Links to other files are not reported as broken, because nobody knows whether they exist. What would write another
// file (an attached image, positions of a diagram, a diagram moved out) is refused with a notice; its button asks the
// page for the folder. A page that can read files next to it (a desktop app) lists those the file shows as well: images and
// views then appear, but they stay as they are.
import { shallowRef } from 'vue';

export interface SingleFile {
  /** The file, as Backend.listFiles names it. Other listed files are only shown in it (images, .viz, its layout.json). */
  path: string;
  /** The person wants the folder: the page asks for it and mounts the editor again with the folder's files. */
  openFolder?(): void;
}

/** The only file, or null: a whole folder as usual. */
export const single = shallowRef<SingleFile | null>(null);

export function setSingle(file: SingleFile | null | undefined): void {
  single.value = file ?? null;
}

/** `path` is another file than the only one, so nothing is known about it. */
export function outsideSingle(path: string): boolean {
  return single.value !== null && single.value.path !== path;
}

const NEEDS_FOLDER = new Set([
  'app.home', 'app.focusTree', 'app.toggleTree', 'app.brokenLinks', 'app.searchReplace', 'docs.addShipped', 'nav.parent',
]);

/** Commands around the tree, other pages and the whole folder: not offered with a single file. */
export function blockedBySingle(id: string): boolean {
  return single.value !== null && (NEEDS_FOLDER.has(id) || id.startsWith('tree.') || id.startsWith('page.'));
}
