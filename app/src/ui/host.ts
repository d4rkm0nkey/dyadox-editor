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

export const host = shallowReactive<HostFrame & { search: HostSearch | null }>({ search: null });

export function setHost(frame: HostFrame | undefined, search: HostSearch | undefined): void {
  host.rail = frame?.rail;
  host.railWidth = frame?.railWidth;
  host.sideHeader = frame?.sideHeader;
  host.sideFooter = frame?.sideFooter;
  host.search = search ?? null;
}
