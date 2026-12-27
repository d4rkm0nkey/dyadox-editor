// Properties bar: the front matter as a narrow line above the content (docs/23-entscheidungen.md, section 3).
// Status as a badge, date readable, paths to pages as links, "superseded by" from the backlinks.
// Purely functional: the app (editors/properties.ts), render/build (renderMode.ts) and print (ui/print.ts) use it.
// Labels follow the UI language, dates the document language.
import { readFrontmatter, asList, asText, isPageValue } from './frontmatter';
import { statusBadge, isClosedStatus, canonicalStatus, statusColor } from './status';
import { resolveLink, relativeFrom, encodeLinkPath, withoutPageExt } from './paths';
import { leadingNumber } from './templates';
import { pageTitle } from './printDoc';
import type { Backlink } from './backlinkIndex';
import { t, type MessageKey } from './i18n';
import { formatDate } from './i18n/docLang';
import { canonicalKeyword } from './i18n/keywords';

/** Keys that do not appear in the bar */
export const HIDDEN_PROPERTY_KEYS = new Set(['format', 'order', 'template', 'properties', 'width', 'title']);

export type PageWidth = 'readable' | 'wide' | 'full';

/** Page width from `width:` in the front matter (German forms too); undefined if missing or unknown. */
export function pageWidth(data: Record<string, unknown>): PageWidth | undefined {
  return canonicalKeyword('pageWidth', asText(data.width)) as PageWidth | undefined;
}

/** Known front matter keys (canonical English forms; German aliases like `datum` in i18n/keywords.ts) → catalog key of the label */
const LABELS: Record<string, MessageKey> = {
  status: 'core.propStatus', date: 'core.propDate', deciders: 'core.propDeciders', consulted: 'core.propConsulted',
  informed: 'core.propInformed', supersedes: 'core.propSupersedes', covers: 'core.propCovers', participants: 'core.propParticipants',
  owner: 'core.propOwner', tags: 'core.propTags', author: 'core.propAuthor',
};

export function keyLabel(key: string): string {
  const k = LABELS[canonicalKeyword('frontmatterKey', key) ?? key];
  return k ? t(k) : key.charAt(0).toUpperCase() + key.slice(1).replace(/[-_]/g, ' ');
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface PropertiesOpts {
  /** Title of a page (for links), undefined = page unknown */
  titleOf: (path: string) => string | undefined;
  /** Pages that supersede this one with `supersedes` */
  supersededBy?: Backlink[];
  /** In the app: notice with a button if the page is superseded but its status does not say so yet */
  interactive?: boolean;
}

/** Link text for a page: "3. Pulsar instead of Kafka" (number from the file name if the title does not have it). */
export function pageLabel(path: string, title: string | undefined): string {
  const text = title ?? withoutPageExt(path.slice(path.lastIndexOf('/') + 1));
  const n = leadingNumber(path);
  return n !== null && !new RegExp(`^0*${n}[.:]\\s`).test(text) ? `${n}. ${text}` : text;
}

/**
 * Name of a page in tree, breadcrumbs and quick open: its title. A decision (number at the start of the
 * file name and a status) shows as "2 · Title" and brings its status along for the dot.
 */
export function pageName(path: string, text: string): { label: string; status?: string } {
  const title = pageTitle(path, text);
  const n = leadingNumber(path);
  const status = asText(readFrontmatter(text).data.status);
  if (n === null || !status) return { label: title };
  return { label: `${n} · ${title.replace(new RegExp(`^0*${n}(?:[.:]\\s*|[-_\\s]+)`), '')}`, status };
}

/** Link to a page given as in the front matter (relative to `file`); plain text if it cannot be resolved. */
function pageLink(file: string, raw: string, opts: PropertiesOpts): string {
  const target = resolveLink(file, raw);
  if (!target) return esc(raw);
  return `<a href="${esc(encodeLinkPath(relativeFrom(file, target)))}">${esc(pageLabel(target, opts.titleOf(target)))}</a>`;
}

const supersededByHtml = (file: string, by: Backlink[], opts: PropertiesOpts) => by.map((b) => pageLink(file, relativeFrom(file, b.from), opts)).join(', ');

export interface PropertyItem { key: string; label: string; html: string }

/** Entries of the bar in the order of the front matter, status first. */
export function propertyItems(file: string, text: string, opts: PropertiesOpts): PropertyItem[] {
  const fm = readFrontmatter(text);
  if (fm.data.properties === false) return [];
  const link = (raw: string) => pageLink(file, raw, opts);
  const items: PropertyItem[] = [];
  for (const [key, v] of Object.entries(fm.data)) {
    if (HIDDEN_PROPERTY_KEYS.has(key)) continue;
    const list = asList(v);
    if (!list.length) continue;
    let html: string;
    if (key === 'status') html = list.map(statusBadge).join(' ');
    else if (key === 'covers') html = list.map((p) => `<code>${esc(p)}</code>`).join(', ');
    else if (list.every(isPageValue)) html = list.map(link).join(', ');
    else {
      const text = asText(v);
      const d = DATE_RE.exec(text);
      html = d ? esc(formatDate(new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3])), { day: '2-digit', month: '2-digit', year: 'numeric' })) : esc(text);
    }
    items.push({ key, label: keyLabel(key), html });
  }
  const by = opts.supersededBy ?? [];
  if (by.length) {
    const html = supersededByHtml(file, by, opts);
    items.push({ key: 'superseded-by', label: t('core.propSupersededBy'), html });
  }
  items.sort((a, b) => (a.key === 'status' ? -1 : b.key === 'status' ? 1 : 0));
  return items;
}

/** Is the page superseded without its status saying so? */
export function needsSupersededStatus(text: string, supersededBy: Backlink[] | undefined): boolean {
  if (!supersededBy?.length) return false;
  return !isClosedStatus(asText(readFrontmatter(text).data.status));
}

/** HTML of the bar; empty if there is nothing to show. */
export function propertiesHtml(file: string, text: string, opts: PropertiesOpts): string {
  const items = propertyItems(file, text, opts);
  if (!items.length) return '';
  const parts = items.map((i) => (i.key === 'status'
    ? `<span class="sd-prop sd-prop-status" data-key="status">${i.html}</span>`
    : `<span class="sd-prop" data-key="${esc(i.key)}"><span class="sd-prop-k">${esc(i.label)}</span> ${i.html}</span>`));
  if (opts.interactive && needsSupersededStatus(text, opts.supersededBy)) {
    parts.push(`<button type="button" class="sd-prop-fix" data-act="superseded" title="${esc(t('core.propFixSupersededTitle'))}">${esc(t('core.propFixSuperseded'))}</button>`);
  }
  return `<div class="sd-props">${parts.join('')}</div>`;
}

/** Band above a superseded or rejected page (with links to the successors); empty for any other page. */
export function statusBandHtml(file: string, text: string, opts: PropertiesOpts): string {
  const fm = readFrontmatter(text).data;
  if (fm.properties === false) return '';
  const by = opts.supersededBy ?? [];
  const c = canonicalStatus(asText(fm.status));
  const superseded = by.length > 0 || c === 'superseded';
  if (!superseded && c !== 'rejected') return '';
  const html = by.length ? `${esc(t('core.propSupersededBy'))} ${supersededByHtml(file, by, opts)}` : esc(t(superseded ? 'core.bandSuperseded' : 'core.bandRejected'));
  return `<div class="sd-band" role="note" style="--sd-st: ${statusColor(superseded ? 'superseded' : 'rejected')}">${html}</div>`;
}

/** Section "Linked from" for the end of the page (static build) as Markdown. */
export function backlinksMarkdown(file: string, list: Backlink[]): string {
  if (!list.length) return '';
  const pages = new Map<string, Backlink[]>();
  for (const b of list) pages.set(b.from, [...(pages.get(b.from) ?? []), b]);
  const lines = [...pages.entries()].map(([from, bs]) => {
    const where = bs.map((b) => (b.key ? keyLabel(b.key) : b.heading)).filter(Boolean);
    const rel = encodeLinkPath(relativeFrom(file, from));
    return `- [${bs[0].title.replace(/[[\]\\]/g, '\\$&')}](${rel})${where.length ? ` – ${[...new Set(where)].join(', ')}` : ''}`;
  });
  return `<details class="sd-backlinks">\n<summary>${esc(t('core.backlinksSummary', { n: pages.size }))}</summary>\n\n${lines.join('\n')}\n\n</details>\n`;
}
