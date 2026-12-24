// Images and attachments in rendered HTML (reading, print, tables, HTML blocks) and in Live Preview:
// connects the pure markup from core/media.ts with the file list (size, present?) and the server address.
import { backend } from './backend';
import { state } from './store';
import { outsideSingle } from './single';
import { mediaHtml, parseMediaTitle, isCardTarget } from './media';
import { parseVideoUrl, embedHtml } from './videoEmbed';

/** Server address of a file of the space. */
export function fileUrl(path: string): string {
  return backend().fileUrl(path);
}

function entry(path: string) {
  return state.files.find((f) => f.path === path && f.type === 'file');
}

/**
 * Markup for ![alt](path "title"): image (with width), video or audio player, embedded PDF or card.
 * `card`: for [text](file) – a link becomes a card, never a player.
 */
export function mediaFor(path: string, alt: string, title: string | null | undefined, inline = false, card = false): string {
  const t = parseMediaTitle(title);
  const f = entry(path);
  // As long as the file list is not loaded yet, do not report "missing"
  const exists = !!f || !state.files.length;
  return mediaHtml({ path, url: fileUrl(path), alt, title: t.title, width: t.width, size: f?.size, exists, unknown: !f && outsideSingle(path), inline, card });
}

/**
 * Paragraphs that consist of a single link: to an attachment (Office, ZIP …) → card, to a video on YouTube
 * or Vimeo → card with play button (core/videoEmbed.ts).
 */
export function mediaCards(root: ParentNode) {
  root.querySelectorAll('p').forEach((p) => {
    const nodes = Array.from(p.childNodes).filter((n) => !(n.nodeType === Node.TEXT_NODE && !n.textContent?.trim()));
    if (nodes.length !== 1) return;
    const a = nodes[0];
    if (!(a instanceof HTMLAnchorElement) || a.classList.contains('sd-embed')) return;
    const target = a.getAttribute('data-sd-link');
    const video = target ? null : parseVideoUrl(a.getAttribute('href') ?? '');
    if (!video && (!target || !isCardTarget(target))) return;
    const div = document.createElement('div');
    const width = parseMediaTitle(a.getAttribute('title')).width;
    div.innerHTML = video ? embedHtml(video, a.textContent ?? '', width) : mediaFor(target!, a.textContent ?? '', null, false, true);
    p.replaceWith(...div.childNodes);
  });
}
