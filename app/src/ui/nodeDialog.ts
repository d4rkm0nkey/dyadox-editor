// Small dialog for a diagram element: name and description (preview in the HTML editor).
import { reactive } from 'vue';

export interface NodeDialogRequest {
  title: string;
  name: string;
  desc: string;
  /** Offer a description (not for diagram types with fields instead of a description). */
  withDesc: boolean;
  /** Label of the first field (default "Name"), e.g. "Label" for connections. */
  nameLabel?: string;
  /** Put the cursor at the end of the first field instead of selecting it (e.g. behind a suggested step). */
  caretAtEnd?: boolean;
  /** Empty first field allowed (connection without label). */
  allowEmpty?: boolean;
  /** Error text for a name, otherwise empty (e.g. "already exists"). */
  check(name: string): string;
  save(name: string, desc: string): void;
  /** Only for existing elements. */
  remove?(): void;
  /** Only for a pinned position: release the position (the layout places the element itself again). */
  unpin?(): void;
}

export const nodeDialog = reactive({ req: null as NodeDialogRequest | null, returnFocus: null as Element | null });

export function openNodeDialog(req: NodeDialogRequest) {
  nodeDialog.returnFocus = document.activeElement;
  nodeDialog.req = req;
}

export function closeNodeDialog() {
  nodeDialog.req = null;
  const f = nodeDialog.returnFocus as HTMLElement | null;
  nodeDialog.returnFocus = null;
  if (f?.isConnected) f.focus({ preventScroll: true });
}
