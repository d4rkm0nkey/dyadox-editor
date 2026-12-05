// Videos from YouTube and Vimeo (FORMAT.md, "Videos"). A link alone on a line becomes a card with a
// play button. Until the click the page loads nothing from YouTube or Vimeo (no thumbnail, no cookies);
// only the click inserts the player (youtube-nocookie.com or Vimeo with dnt=1). The card itself is a link
// to the video: without JavaScript (static build) and in print it simply leads there.
// GitLab and GitHub show the link at the same place.
//
// Without DOM and store, so testable (tests/videoEmbed.test.ts).
import { t } from './i18n';

export interface VideoRef {
  provider: 'youtube' | 'vimeo';
  id: string;
  /** start time in seconds */
  start?: number;
  /** Vimeo: key of unlisted videos (vimeo.com/123/abc) */
  hash?: string;
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);

/** "90", "90s", "1m30s", "1h2m3s" → seconds */
export function parseTime(t: string | null): number | undefined {
  if (!t) return undefined;
  if (/^\d+s?$/.test(t)) return Number.parseInt(t, 10) || undefined;
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (!m || !(m[1] || m[2] || m[3])) return undefined;
  return (Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)) || undefined;
}

/** Recognizes YouTube and Vimeo addresses; anything else null. */
export function parseVideoUrl(href: string): VideoRef | null {
  let u: URL;
  try { u = new URL(href.trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split('/').filter(Boolean);
  const start = parseTime(u.searchParams.get('t') ?? u.searchParams.get('start') ?? (/^#?t=(\w+)$/.exec(u.hash)?.[1] ?? null));
  const yt = (id: string | undefined | null): VideoRef | null => (id && YT_ID.test(id) ? { provider: 'youtube', id, ...(start ? { start } : {}) } : null);
  if (host === 'youtu.be') return yt(parts[0]);
  if (YT_HOSTS.has(host)) {
    if (parts[0] === 'watch') return yt(u.searchParams.get('v'));
    if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) return yt(parts[1]);
    return null;
  }
  if (host === 'vimeo.com' || host === 'www.vimeo.com' || host === 'player.vimeo.com') {
    // vimeo.com/123, vimeo.com/123/abcdef (unlisted), vimeo.com/channels/x/123, player.vimeo.com/video/123?h=abc
    const i = parts.findIndex((p) => /^\d{3,12}$/.test(p));
    if (i < 0) return null;
    const hash = u.searchParams.get('h') ?? (/^[0-9a-f]{6,20}$/i.test(parts[i + 1] ?? '') ? parts[i + 1] : undefined);
    return { provider: 'vimeo', id: parts[i], ...(start ? { start } : {}), ...(hash && /^[0-9a-f]+$/i.test(hash) ? { hash } : {}) };
  }
  return null;
}

/** Address of the player (loaded only after the click). Built only from the checked ID, never from the link itself. */
export function playerUrl(v: VideoRef): string {
  if (v.provider === 'youtube') return `https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&rel=0${v.start ? `&start=${v.start}` : ''}`;
  return `https://player.vimeo.com/video/${v.id}?autoplay=1&dnt=1${v.hash ? `&h=${v.hash}` : ''}${v.start ? `#t=${v.start}s` : ''}`;
}

/** Address of the video's page (for the link of the card). */
export function pageUrl(v: VideoRef): string {
  if (v.provider === 'youtube') return `https://www.youtube.com/watch?v=${v.id}${v.start ? `&t=${v.start}s` : ''}`;
  return `https://vimeo.com/${v.id}${v.hash ? `/${v.hash}` : ''}${v.start ? `#t=${v.start}s` : ''}`;
}

export const providerName = (v: VideoRef) => (v.provider === 'youtube' ? 'YouTube' : 'Vimeo');
const playerHost = (v: VideoRef) => (v.provider === 'youtube' ? 'youtube-nocookie.com' : 'vimeo.com');

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Card for a video. `title` is the link text; if it is the address itself (bare link), "YouTube video" is shown.
 * `width` as for images ("640px", "50%").
 */
export function embedHtml(v: VideoRef, title: string, width?: string): string {
  const text = title.trim() && !/^https?:\/\//i.test(title.trim()) ? title.trim() : t('core.videoTitle', { provider: providerName(v) });
  const page = pageUrl(v);
  const style = width ? ` style="width:${esc(width)}"` : '';
  return `<a class="sd-embed" href="${esc(page)}" target="_blank" rel="noopener"${style} data-sd-embed="${esc(playerUrl(v))}" data-sd-title="${esc(text)}"`
    + ` title="${esc(t('core.videoPlay', { host: playerHost(v) }))}">`
    + `<span class="sd-embed-play" aria-hidden="true"></span>`
    + `<span class="sd-embed-text"><span class="sd-embed-title">${esc(text)}</span>`
    + `<span class="sd-embed-meta">${esc(t('core.videoLoadsOnPlay', { provider: providerName(v) }))}</span>`
    + `<span class="sd-embed-url">${esc(page)}</span></span></a>`;
}

/** Replaces a card with the player (click). Not used by tests without a browser: needs the DOM. */
export function startEmbed(card: HTMLElement): void {
  const src = card.dataset.sdEmbed;
  if (!src || !/^https:\/\/(www\.youtube-nocookie\.com|player\.vimeo\.com)\//.test(src)) return;
  const box = document.createElement('div');
  box.className = 'sd-embed sd-embed-live';
  if (card.style.width) box.style.width = card.style.width;
  const f = document.createElement('iframe');
  f.src = src;
  f.title = card.dataset.sdTitle ?? 'Video';
  f.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
  f.allowFullscreen = true;
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  box.append(f);
  card.replaceWith(box);
}

/** Line that consists only of an address (bare link or <https://…>). */
export function bareUrlLine(line: string): string | null {
  const m = /^\s*<?(https?:\/\/[^\s<>]+?)>?\s*$/.exec(line);
  return m ? m[1] : null;
}
