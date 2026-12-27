// Actions on tree entries, shared by mouse (drag & drop) and keyboard (cut/paste, "Move to …").
import { state, getText, setText } from '../core/store';
import { childDirOf, orderOwner, type TreeNode } from '../core/tree';
import { readOrder, writeOrder, shiftOrder } from '../core/order';
import { relocate, movesFor } from '../core/ops';
import { stem, dirname } from '../core/paths';
import { nav, openFile } from './nav';
import { t } from '../core/i18n';

/** May `n` go to `target` (null = top level)? Otherwise returns the reason. */
export function moveProblem(n: TreeNode, target: TreeNode | null): string | null {
  if (n.special) return t('tools.moveSpecial');
  if (!target) return null;
  if (n.key === target.key) return t('tools.moveSelf');
  if (target.special || (target.kind !== 'page' && target.kind !== 'folder')) return t('tools.moveTargetKind');
  const dir = childDirOf(target);
  if (n.dir && (dir === n.dir || dir.startsWith(n.dir + '/'))) return t('tools.moveIntoItself');
  return null;
}

/** Moves an entry including its folder; `relocate` adjusts the links. Returns true on success. */
export const moveNode = (n: TreeNode, target: TreeNode | null) => moveNodes([n], target);

/** Moves several entries (none inside another) in one step. */
export async function moveNodes(nodes: TreeNode[], target: TreeNode | null): Promise<boolean> {
  const problem = nodes.map((n) => moveProblem(n, target)).find((p) => p);
  if (problem) { state.error = problem; return false; }
  const moves = nodes.flatMap((n) => movesFor(n.file, n.dir, childDirOf(target), n.kind === 'folder' || !n.file ? n.name : stem(n.file)));
  const twice = moves.find((m, i) => moves.findIndex((o) => o.to === m.to) !== i);
  if (twice) { state.error = t('core.opsExists', { path: twice.to }); return false; }
  if (!moves.length) return true;
  try {
    await relocate(moves);
  } catch (err) {
    state.error = (err as Error).message;
    return false;
  }
  // Take the open page along
  const cur = nav.stack[0] && 'file' in nav.stack[0] ? nav.stack[0].file : '';
  const moved = moves.find((m) => m.from === cur) ?? moves.find((m) => cur.startsWith(m.from + '/'));
  if (moved) await openFile(moved.to + cur.slice(moved.from.length));
  return true;
}

/** All entries flat (pages, folders, diagrams …), without page elements. */
export function flatten(nodes: TreeNode[], out: TreeNode[] = []): TreeNode[] {
  for (const n of nodes) {
    out.push(n);
    flatten(n.children, out);
  }
  return out;
}

export function findNode(nodes: TreeNode[], file: string): TreeNode | undefined {
  for (const n of nodes) {
    if (n.file === file) return n;
    const hit = findNode(n.children, file) ?? findNode(n.elements ?? [], file);
    if (hit) return hit;
  }
  return undefined;
}

/** Path of an entry for display (e.g. in "Move to …"). */
export function nodePath(n: TreeNode): string {
  return n.file ?? (n.dir ? n.dir + '/' : n.name);
}

/** Folder an entry lives in. */
function parentDir(n: TreeNode): string {
  return dirname(n.file ?? n.dir ?? '');
}

/** Siblings in displayed order: subpages/folders or page elements of the same parent. */
export function siblingsOf(tree: TreeNode[], n: TreeNode): TreeNode[] | undefined {
  if (tree.some((t) => t.key === n.key)) return tree.filter((t) => !t.special);
  for (const t of tree) {
    if (t.children.some((c) => c.key === n.key)) return t.children;
    if (t.elements?.some((c) => c.key === n.key)) return t.elements;
    const hit = siblingsOf(t.children, n);
    if (hit) return hit;
  }
  return undefined;
}

/** Why `n` cannot be moved by `delta`; null if it can. */
export function reorderProblem(tree: TreeNode[], n: TreeNode | undefined, delta: -1 | 1): string | null {
  if (!n || n.special) return t('tools.reorderSpecial');
  const sibs = siblingsOf(tree, n);
  const i = sibs?.findIndex((s) => s.key === n.key) ?? -1;
  if (!sibs || i < 0 || !sibs[i + delta]) return delta < 0 ? t('tools.reorderTop') : t('tools.reorderBottom');
  if (!orderOwner(parentDir(n))) {
    return parentDir(n)
      ? t('tools.reorderNoParentPage')
      : t('tools.reorderNoReadme');
  }
  return null;
}

/** Moves `n` one place up/down among its siblings (writes `order:` into the parent page). */
export async function reorderNode(tree: TreeNode[], n: TreeNode, delta: -1 | 1): Promise<boolean> {
  const problem = reorderProblem(tree, n, delta);
  if (problem) { state.notice = problem; return false; }
  const owner = orderOwner(parentDir(n))!;
  const text = await getText(owner);
  const names = shiftOrder(siblingsOf(tree, n)!.map((s) => s.name), n.name, delta, readOrder(text));
  if (!names) return false;
  setText(owner, writeOrder(text, names), 'reorder');
  return true;
}
