// What diagram types (src/plugins) take from the app's interface: icons for DOM they build themselves and the full
// screen view. Plugins must not import src/ui (that would pull Vue components and commands into every bundle that
// draws diagrams), so the interface hands both over at start: ui/uiHost.ts, imported by boot.ts, renderMode.ts and
// embed.ts next to './plugins'.

export interface UiHost {
  /** An icon (Lucide name or diagram type) as a <span>, see ui/iconDom.ts. */
  iconEl(name: string, size?: number): HTMLElement;
  /** Full screen view of drawn content, see ui/fullscreen.ts. */
  showFullscreen(title: string, render: (root: ShadowRoot) => void, opts?: { fluid?: boolean; exportable?: boolean }): void;
}

let host: UiHost | null = null;

export function provideUiHost(h: UiHost) {
  host = h;
}

export function uiHost(): UiHost {
  if (!host) throw new Error('No UI host: import ui/uiHost.ts at start (next to ./plugins)');
  return host;
}
