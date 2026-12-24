// What a page that embeds the editor (lib.ts) puts into the editor's frame. Without such a page (the local editor)
// everything here stays empty and the editor looks as it always does.
import { shallowReactive } from 'vue';

/** A hit of the page in the search (quick open, Ctrl+K), e.g. another documentation the page offers. */
export interface HostSearchHit {
  /** Unique among the page's hits. */
  id: string;
  label: string;
  detail?: string;
  /** Name of an editor icon (ui/Icon.vue), e.g. `book`. */
  icon?: string;
  /** Heading of the group in the results. */
  section?: string;
  /** Excerpt with marked matches, as parts `[text, marked?]`. */
  excerpt?: [string, boolean][];
  run(): unknown;
}

/** The page's search: synchronous, or a promise for a search on a server (the palette waits a moment between keystrokes). */
export type HostSearch = (query: string) => HostSearchHit[] | Promise<HostSearchHit[]>;

export interface HostFrame {
  /** A narrow column left of the sidebar, e.g. the page's own navigation. Stays when the sidebar is hidden; on
   *  phones it opens with the sidebar in the drawer. */
  rail?: HTMLElement;
  /** Width of the rail in px (needed for the drawer on phones). */
  railWidth?: number;
  /** Top of the sidebar, in place of the editor's name and mark. */
  sideHeader?: HTMLElement;
  /** Below the file tree. */
  sideFooter?: HTMLElement;
}

/** An action of the page for the open file, in the "…" menu of the header bar (since EDITOR_API 6). */
export interface HostPageAction {
  id: string;
  title: string;
  /** Name of an editor icon (ui/Icon.vue). */
  icon?: string;
  /** Something waits here (e.g. an open report): the menu's button gets a dot, the entry stands out. */
  mark?: boolean;
  run(path: string): unknown;
}

/** An entry of the file tree: a file, a folder, or a page with the folder that belongs to it. */
export interface HostTreeEntry { name: string; file?: string; dir?: string }

/** An action of the page for entries of the tree: in the menu of an entry and for the selected ones (since EDITOR_API 6).
 *  Offered only while the files can be changed. */
export interface HostTreeAction {
  id: string;
  title: string;
  icon?: string;
  /** Entries inside another chosen one are left out. */
  run(entries: HostTreeEntry[]): unknown;
}

export interface HostActions { page?: HostPageAction[]; tree?: HostTreeAction[] }

/** A side panel of the page, right of the sheet like the editor's own; opening one of those closes it. */
export interface HostPanel {
  title: string;
  el: HTMLElement;
  /** The person closed it (or opened another panel). */
  onClose?(): void;
}

export const host = shallowReactive<HostFrame & {
  search: HostSearch | null; pageActions: HostPageAction[]; treeActions: HostTreeAction[]; panel: HostPanel | null; deleteHint: string;
  /** In place of "saved" in the header bar, e.g. that the changes are not in the file yet. */
  saveNote: string;
  /** false: the page has no assistant and none can be set up, so nothing offers it. */
  assistant: boolean;
}>({ search: null, pageActions: [], treeActions: [], panel: null, deleteHint: '', saveNote: '', assistant: true });

export function setHostActions(actions: HostActions | undefined): void {
  host.pageActions = actions?.page ?? [];
  host.treeActions = actions?.tree ?? [];
}

export function closeHostPanel(): void {
  const p = host.panel;
  host.panel = null;
  p?.onClose?.();
}

export function setHost(frame: HostFrame | undefined, search: HostSearch | undefined): void {
  host.rail = frame?.rail;
  host.railWidth = frame?.railWidth;
  host.sideHeader = frame?.sideHeader;
  host.sideFooter = frame?.sideFooter;
  host.search = search ?? null;
}
