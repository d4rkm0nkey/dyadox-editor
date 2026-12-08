// Status of pages (`status:` in the front matter): free words, some with a built-in look.
// Shared by the properties bar, <page-list>, `dyadox check` and `dyadox drift` (docs/23-entscheidungen.md).
// The status words are keywords of the format: English canonical form, German aliases (i18n/keywords.ts, group `status`).
// Every form is recognized in every language.
import { canonicalKeyword, keywordLang, spellKeyword } from './i18n/keywords';
import { docLang } from './i18n/docLang';

export type StatusLook = 'open' | 'active' | 'rejected' | 'closed' | 'other';

/** Look per canonical status word. */
const LOOKS: Record<Exclude<StatusLook, 'other'>, string[]> = {
  open: ['proposed', 'draft', 'open', 'idea'],
  active: ['accepted', 'active'],
  rejected: ['rejected'],
  closed: ['deprecated', 'superseded', 'obsolete', 'closed'],
};

/** Normal form for comparing: lower case, only the first word ("Superseded by 3" → superseded). */
export function statusWord(status: string): string {
  return status.trim().toLowerCase().split(/[\s,(]/)[0] ?? '';
}

/** Canonical status word ("Angenommen" → accepted), or the normal form if it is no known status. */
export function canonicalStatus(status: string): string {
  const w = statusWord(status);
  return canonicalKeyword('status', w) ?? w;
}

export function statusLook(status: string): StatusLook {
  const c = canonicalStatus(status);
  for (const [look, words] of Object.entries(LOOKS)) if (words.includes(c)) return look as StatusLook;
  return 'other';
}

/** Closed: rejected or no longer valid. `drift` reports nothing for such pages. */
export function isClosedStatus(status: string | undefined | null): boolean {
  if (!status) return false;
  const l = statusLook(status);
  return l === 'closed' || l === 'rejected';
}

/** Language to write status words in: the one of the current status, otherwise `lang` (default: the document language). */
function statusLang(current: string | undefined, lang?: string): string {
  return keywordLang('status', statusWord(current ?? '')) ?? lang ?? docLang();
}

/** Status set when superseding, in the language of the current status (without a known status: `lang`, default the document language). */
export function supersededWord(current: string | undefined, lang?: string): string {
  return spellKeyword('status', 'superseded', statusLang(current, lang));
}

/** Suggestions for the status menu (properties bar), in the language of the current value (like supersededWord). */
export function statusChoices(current: string | undefined, lang?: string): string[] {
  const l = statusLang(current, lang);
  return ['proposed', 'accepted', 'rejected', 'deprecated', 'superseded'].map((w) => spellKeyword('status', w, l));
}

/**
 * CSS class per status: look (s-open …) and the word itself (s-waiting) for custom CSS in theme.css.
 * For a known status both the written word and the canonical one (s-angenommen s-accepted).
 */
export function statusClass(status: string): string {
  const clean = (w: string) => w.replace(/[^\p{L}\p{N}-]/gu, '');
  const words = [...new Set([clean(statusWord(status)), clean(canonicalStatus(status))])].filter(Boolean);
  return `sd-status s-${statusLook(status)}${words.map((w) => ` s-${w}`).join('')}`;
}

/** Color per look: one source for the badge, the band above a closed page and the dot in the status menu. */
const COLORS: Record<StatusLook, string> = {
  open: 'var(--doc-muted)', active: 'var(--doc-success)', rejected: 'var(--doc-danger)', closed: 'var(--doc-warning)', other: 'var(--doc-muted)',
};

export function statusColor(status: string): string {
  return COLORS[statusLook(status)];
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Badge as HTML. */
export function statusBadge(status: string): string {
  return `<span class="${statusClass(status)}" style="--sd-st: ${statusColor(status)}">${esc(status)}</span>`;
}
