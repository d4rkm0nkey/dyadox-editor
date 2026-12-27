// Connection between FileTree (keyboard, focus) and the individual TreeItems.
import type { InjectionKey, Ref } from 'vue';
import type { TreeNode } from '../core/tree';

/** What the tree can do with an entry. */
export interface RowApi {
  node: TreeNode;
  isOpen(): boolean;
  hasChildren(): boolean;
  toggle(): void;
  hasElements(): boolean;
  elementsShown(): boolean;
  toggleElements(): void;
  action(kind: string): void;
  openMenu(): void;
}

export interface TreeContext {
  focusKey: Ref<string>;
  cutKey: Ref<string>;
  setFocus(key: string): void;
  /** Adds or removes the entry, with `range` everything from the one chosen last. */
  select(node: TreeNode, range: boolean): void;
  /** Drop on an entry: this one, or all selected ones if it is one of them. */
  dropOn(dragged: TreeNode, target: TreeNode | null): Promise<boolean>;
  hostAction(id: string, node: TreeNode): void;
  register(key: string, api: RowApi): void;
  unregister(key: string, api: RowApi): void;
}

export const TREE_KEY: InjectionKey<TreeContext> = Symbol('tree');

// Entry the tree should go to on the next focus (e.g. a folder from the breadcrumbs)
let revealKey = '';
export function setRevealKey(key: string) { revealKey = key; }
export function takeRevealKey(): string { const k = revealKey; revealKey = ''; return k; }
