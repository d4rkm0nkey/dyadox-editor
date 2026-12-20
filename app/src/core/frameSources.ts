// Origins that web panels (<web-panel>, plugins/webPanel.ts) may show, set by a page that embeds the editor
// (MountOptions.frameSources in lib.ts); the same list as that page's CSP frame-src. null: no list, every https page.
// Without DOM, so that `dyadox check` (server/checkComponents.ts) checks the addresses the same way.
import { t } from './i18n';
let allowed: string[] | null = null;

export function setFrameSources(list: string[] | null | undefined): void {
  allowed = list ? [...list] : null;
}

export function frameSources(): string[] | null {
  return allowed;
}

/** The address if it may be shown at all: https, or http for localhost. */
export function panelUrl(src: string | undefined): URL | null {
  if (!src) return null;
  try {
    const u = new URL(src);
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
    return u.protocol === 'https:' || (u.protocol === 'http:' && local) ? u : null;
  } catch {
    return null;
  }
}

/** Whether the page allows the origin: exact, or `https://*.example.com` for its subdomains. Without a list, all. */
export function originAllowed(url: URL, allowed: string[] | null): boolean {
  if (!allowed) return true;
  const origin = url.origin.toLowerCase();
  return allowed.some((a) => {
    const entry = a.toLowerCase().replace(/\/$/, '');
    if (entry === origin) return true;
    const wild = /^(https?):\/\/\*\.(.+)$/.exec(entry);
    return !!wild && url.protocol === `${wild[1]}:` && url.host.endsWith(`.${wild[2]}`);
  });
}

/** Problems of a <web-panel> for the check and the editor's marks. */
export function webPanelProblems(attrs: Record<string, string>): { line: number; message: string }[] {
  if (!attrs.src) return [{ line: 0, message: t('graph.webPanelSrcMissing') }];
  if (!panelUrl(attrs.src)) return [{ line: 0, message: t('graph.webPanelSrcInvalid', { src: attrs.src }) }];
  return [];
}
