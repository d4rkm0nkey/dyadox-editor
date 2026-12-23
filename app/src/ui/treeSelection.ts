// Several entries of the file tree at once: Mod or Shift with a click, "Select" in the menu of an entry, Mod+Space or
// Shift+arrows. While anything is selected the rows show check marks and a plain click adds or removes (works by touch,
// too); Esc ends it. The bar below the tree (SelectionBar.vue) says what can be done with them.
import { reactive } from 'vue';
import type { TreeNode } from '../core/tree';

/** Keys of the selected entries. */
export const selection = reactive(new Set<string>());
let anchor = '';

export const selectable = (n: TreeNode | undefined): n is TreeNode => !!n && !n.special;

export function toggleSelected(key: string): void {
  if (!selection.delete(key)) selection.add(key);
  anchor = key;
}

/** From the entry chosen last to this one; `keys`: the visible selectable rows in order. */
export function selectTo(key: string, keys: string[]): void {
  const a = keys.indexOf(anchor), b = keys.indexOf(key);
  if (a < 0 || b < 0) { selection.add(key); anchor = key; return; }
  for (const k of keys.slice(Math.min(a, b), Math.max(a, b) + 1)) selection.add(k);
}

export function clearSelection(): void {
  selection.clear();
  anchor = '';
}

/** All entries, also the elements of pages. */
function all(nodes: TreeNode[], out: TreeNode[] = []): TreeNode[] {
  for (const n of nodes) {
    out.push(n);
    all(n.elements ?? [], out);
    all(n.children, out);
  }
  return out;
}

/** The selected entries without those inside another selected one: they go along with it. */
export function selectedNodes(tree: TreeNode[]): TreeNode[] {
  const nodes = all(tree).filter((n) => selection.has(n.key));
  const inside = (n: TreeNode) => nodes.some((o) => o !== n && o.dir && (n.file ?? n.dir ?? '').startsWith(o.dir + '/'));
  return nodes.filter((n) => !inside(n));
}

/** Entries that are gone (deleted, renamed, moved) leave the selection. */
export function pruneSelection(tree: TreeNode[]): void {
  if (!selection.size) return;
  const keys = new Set(all(tree).map((n) => n.key));
  for (const k of [...selection]) if (!keys.has(k)) selection.delete(k);
}
