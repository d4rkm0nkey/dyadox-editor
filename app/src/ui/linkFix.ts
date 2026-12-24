// Fix broken links (at the link, in the list, by command) and offers in the notice at the bottom:
//   "Did you mean …?", redirect all links to one target, create the page, remove the link.
// The check itself is purely functional in core/linkCheck.ts; here it is attached to the store.
import { outsideSingle } from '../core/single';
import { reactive } from 'vue';
import {
  state, getCached, setText, replaceRange, createFile, transact, hasFile, brokenLinks, noticeNeedsFolder, type LinkRef,
} from '../core/store';
import {
  suggestTarget, suggestAnchor, rawFor, rewriteLinks, headingsOf, lineCol, lineAnchor,
} from '../core/linkCheck';
import { resolveLink, ext, stem, isOutside } from '../core/paths';
import { showCodeFile } from '../plugins/codeFile';
import { openFile } from './nav';
import { openPicker, type PickItem } from '../core/commands';
import { openAt, closeReplacePanel } from './searchJump';
import { t } from '../core/i18n';

// ---------------------------------------------------------------------------------------------
// Side panel "Broken links" (third column like Find & Replace)

export const linkPanel = reactive({ open: false });

export function toggleLinkPanel(open = !linkPanel.open) {
  linkPanel.open = open;
  if (open) closeReplacePanel();
}

// ---------------------------------------------------------------------------------------------
// Offer in the notice at the bottom: text + one button (e.g. "Update links")

export const offer = reactive({ text: '', label: '', seq: 0 });
let offerRun: (() => unknown) | null = null;
let offerDismiss: (() => void) | null = null;

export function showOffer(text: string, label: string, run: () => unknown, onDismiss?: () => void) {
  offerDismiss?.();
  offer.text = text;
  offer.label = label;
  offer.seq++;
  offerRun = run;
  offerDismiss = onDismiss ?? null;
}

export async function acceptOffer() {
  const run = offerRun;
  offerRun = null;
  offerDismiss = null;
  offer.text = '';
  await run?.();
}

export function dismissOffer() {
  const d = offerDismiss;
  offerRun = null;
  offerDismiss = null;
  offer.text = '';
  d?.();
}

// ---------------------------------------------------------------------------------------------
// Queries

const suggestCache = { files: null as unknown, map: new Map<string, string | null>() };
const fileList = () => state.files.filter((f) => f.type === 'file').map((f) => f.path);

/** Broken links of a file (checks only this file, fast enough for every keystroke). */
export function brokenIn(file: string): LinkRef[] {
  return brokenLinks(file);
}

/** Broken link at position `pos` (link range including `[text]`). */
export function brokenAt(file: string, pos: number): LinkRef | null {
  return brokenIn(file).find((l) => pos >= (l.fullStart ?? l.start) && pos <= (l.fullEnd ?? l.end)) ?? null;
}

/** Text for tooltip and list: "Target missing: …" or the problem. */
export function problemText(l: LinkRef): string {
  return l.problem || t('tools.linkTargetMissing', { target: l.target });
}

// For links other than code files, the only non-empty problem is a missing section (core/linkCheck.ts, linkProblem).
// Checked by kind instead of by the (translated) text of the problem.
const isAnchorProblem = (l: LinkRef) => !!l.problem && !!l.anchor && l.kind !== 'code-file';

/** Suggestion: new target (path) or new anchor. */
export function suggestion(l: LinkRef): { target?: string; anchor?: string } | null {
  if (l.kind === 'code-file') return null;
  if (isAnchorProblem(l)) {
    const t = getCached(l.target);
    const a = t !== undefined ? suggestAnchor(l.anchor!, t) : null;
    return a ? { anchor: a } : null;
  }
  if (l.problem) return null;
  // Similarity against all files costs something: remember it per target until the file list changes
  if (suggestCache.files !== state.files) { suggestCache.files = state.files; suggestCache.map.clear(); }
  let s = suggestCache.map.get(l.target);
  if (s === undefined) suggestCache.map.set(l.target, s = suggestTarget(l.target, fileList()));
  return s ? { target: s } : null;
}

/** All links with the same missing target (or the same missing anchor). */
function sameProblem(l: LinkRef, all: LinkRef[] = brokenLinks()): LinkRef[] {
  return all.filter((x) => x.kind !== 'code-file' && x.target === l.target
    && (isAnchorProblem(l) ? isAnchorProblem(x) && x.anchor!.toLowerCase() === l.anchor!.toLowerCase() : !x.problem));
}

// ---------------------------------------------------------------------------------------------
// Repairs

/** Checks whether the link is still there (the text may have changed since the check). */
function still(l: LinkRef): boolean {
  const text = getCached(l.from);
  if (text?.slice(l.start, l.end) === l.raw) return true;
  state.error = t('tools.linkPageChanged');
  return false;
}

function newRaw(fromFile: string, l: LinkRef, s: { target?: string; anchor?: string }): string {
  if (s.anchor) return l.raw.slice(0, l.raw.indexOf('#') + 1) + s.anchor;
  return rawFor(fromFile, s.target!, l.raw, l.kind);
}

export function applySuggestion(l: LinkRef, s: { target?: string; anchor?: string }) {
  if (!still(l)) return;
  replaceRange(l.from, l.start, l.end, newRaw(l.from, l, s), 'linkfix');
}

/** Redirects all links with the same problem to the new target (one step in the history). */
export async function applyToAll(l: LinkRef, s: { target?: string; anchor?: string }) {
  const byFile = new Map<string, LinkRef[]>();
  for (const x of sameProblem(l)) byFile.set(x.from, [...(byFile.get(x.from) ?? []), x]);
  let n = 0;
  await transact(() => {
    for (const [file, list] of byFile) {
      const text = getCached(file);
      if (text === undefined) continue;
      const starts = new Set(list.map((x) => x.start));
      const out = rewriteLinks(file, text, (x) => (starts.has(x.start) ? (n++, newRaw(file, x, s)) : null), { selfAnchors: true });
      setText(file, out, 'linkfix');
    }
  });
  state.notice = t('tools.linkRedirected', { n });
}

/** Creates the missing page, with the link text as heading. */
export async function createTarget(l: LinkRef) {
  if (hasFile(l.target)) return;
  const title = (l.label ?? '').replace(/[*_`~]/g, '').trim() || stem(l.target);
  await transact(() => createFile(l.target, `# ${title}\n\n`));
  state.notice = t('tools.linkPageCreated', { path: l.target });
}

/** Removes the link, the text stays. */
export function removeLink(l: LinkRef) {
  if (l.fullStart === undefined || l.fullEnd === undefined || !still(l)) return;
  replaceRange(l.from, l.fullStart, l.fullEnd, l.label ?? '', 'linkfix');
}

export interface LinkFixAction { key: string; label: string; detail?: string; icon: string; run: () => unknown }

/** What can be done with a broken link, the most likely first. */
export function fixesFor(l: LinkRef, all?: LinkRef[]): LinkFixAction[] {
  const out: LinkFixAction[] = [];
  const s = suggestion(l);
  if (s) {
    const shown = s.anchor ? `#${s.anchor}` : s.target!;
    out.push({ key: 'suggest', icon: 'check', label: t('tools.linkDidYouMean', { target: shown }), detail: t('tools.linkChange'), run: () => applySuggestion(l, s) });
    const n = sameProblem(l, all).length;
    if (n > 1) out.push({ key: 'all', icon: 'link', label: t('tools.linkRedirectAll', { n, target: shown }), detail: s.anchor ? `${l.target}#${l.anchor}` : l.target, run: () => applyToAll(l, s) });
  }
  if (!l.problem && l.kind !== 'code-file' && ext(l.target) === '.md') {
    out.push({ key: 'create', icon: 'file-plus', label: t('tools.linkCreatePage'), detail: l.target, run: () => createTarget(l) });
  }
  if (l.fullStart !== undefined && !l.image) out.push({ key: 'unlink', icon: 'minus', label: t('tools.linkRemove'), detail: t('tools.linkRemoveDetail'), run: () => removeLink(l) });
  return out;
}

/** Repair choice in the palette. */
export function openFixPicker(l: LinkRef) {
  const items: PickItem[] = fixesFor(l).map((f) => ({ key: f.key, label: f.label, detail: f.detail, icon: f.icon, run: f.run }));
  if (!items.length) { state.error = problemText(l); return; }
  openPicker(t('tools.linkFixTitle', { problem: problemText(l) }), items);
}

/** Jumps to the location (line, link highlighted). */
export function openLinkAt(l: LinkRef) {
  const text = getCached(l.from) ?? '';
  const { line } = lineCol(text, l.start);
  openAt(l.from, line, (t, offset) => {
    const at = t.indexOf(l.raw, Math.max(0, l.start - offset - 200));
    return at >= 0 && offset + at <= l.start + 200 ? [[offset + at, offset + at + l.raw.length]] : [];
  });
}

/**
 * Opens a link (Ctrl/⌘ + click, Ctrl+Enter): a target with an anchor jumps to the heading, a broken link
 * offers the repair right away.
 */
export function openLinkFrom(file: string, href: string) {
  const self = href.startsWith('#');
  const i = href.indexOf('#');
  const anchor = i < 0 ? undefined : href.slice(i + 1);
  // Code out of the space ("../src/X.cs#L42"): the file with the lines marked
  const up = resolveLink(file, href, true);
  if (up && outsideSingle(up)) { noticeNeedsFolder(); return; }
  if (up && isOutside(up)) { void showCodeFile(up, lineAnchor(anchor)); return; }
  const target = self ? file : resolveLink(file, href);
  if (!target) { window.open(href, '_blank', 'noopener'); return; }
  const broken = brokenIn(file).find((l) => l.raw === href);
  if (broken) { openFixPicker(broken); return; }
  if (!hasFile(target)) { state.error = t('tools.linkTargetNotFound', { target }); return; }
  let a = anchor;
  try { if (a) a = decodeURIComponent(a); } catch { /* leave as is */ }
  openSection(target, a);
}

/** Opens a page at the section `anchor` (slug or heading text, decoded); also for links in diagrams (App.vue). */
export function openSection(target: string, anchor?: string) {
  if (!anchor || ext(target) !== '.md') { void openFile(target); return; }
  const a = anchor.toLowerCase();
  const h = headingsOf(getCached(target) ?? '').find((x) => x.slug === a || x.text.toLowerCase() === a);
  void openAt(target, h?.line ?? 1, null);
}
