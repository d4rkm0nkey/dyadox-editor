// `dyadox drift`: which doc pages refer to code that changed in the MR without the page being
// adjusted? (docs/22-ki-entwickler.md, section 2). Basis for "the AI changes the docs in the same MR":
// an agent gets the list and works through it.
//
// Mapping code → page:
//   <code-file src="…" lines="…">   embedded code; with lines exact to the line (unchanged, shifted, changed)
//   [Text](../src/X.cs)              links to files outside the docs
//   covers: src/Returns/**           front matter, pattern relative to the Git root (also as a list)
// With --all every page is compared with the code as it was when the page itself was last changed. That
// also finds what was overlooked in an earlier MR and never shows up in a comparison with the target branch.
//
// Files that Git sees as renamed or moved (`git diff -M`) are followed; --fix rewrites the path.
//
// Result in the same format as `dyadox check`, so that Code Quality, SARIF and JUnit work the same.
import { readFrontmatter, asText } from '../src/core/frontmatter';
import { isClosedStatus } from '../src/core/status';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parse as parseYaml } from 'yaml';
import { walk, type CheckIssue, type CheckResult } from './check';
import { gitRoot } from './changed';
import { linksIn, lineCol, isLinkSource } from '../src/core/linkCheck';
import { parseLineRange } from '../src/core/codeInfo';
import { resolveLink, isPage } from '../src/core/paths';
import { maskCode } from './checkComponents';
import { t } from '../src/core/i18n/index';

export interface DriftRef {
  page: string;                 // relative to the docs folder
  pos: number;                  // position in the text (for line/column)
  kind: 'code-file' | 'link' | 'covers';
  code?: string;                // file relative to the Git root (code-file, link)
  raw?: string;                 // the path as written at pos (code-file, link)
  pattern?: string;             // covers pattern
  lines?: { from: number; to: number; raw: string; at: number };   // lines="…" and position of the value
}

export interface Hunk { oldStart: number; oldLines: number; newStart: number; newLines: number }

/** The commit that last changed a page (date as yyyy-mm-dd). */
export interface PageCommit { commit: string; date: string }

export interface DriftResult extends CheckResult {
  base: string; commit: string;
  /** Pages that were adjusted in the MR as well (for information only) */
  adjusted: { page: string; code: string }[];
  /** Pages changed with --fix */
  fixed: string[];
  /** Only with --all: how many of the pages refer to code at all, and the last change of every reported page */
  all?: { pages: number; withRefs: number; since: Record<string, PageCommit> };
}

const FRONTMATTER = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;

/** Glob pattern (**, *, ?) as a regular expression; paths with "/". */
export function globRe(pattern: string): RegExp {
  let re = '';
  const p = pattern.replace(/^\.?\//, '');
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '*' && p[i + 1] === '*') { re += p[i + 2] === '/' ? '(?:.*/)?' : '.*'; i += p[i + 2] === '/' ? 2 : 1; }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  // A folder without a pattern means everything below it
  if (!/[*?]/.test(p)) re += p.endsWith('/') ? '.*' : '(?:/.*)?';
  return new RegExp(`^${re}$`);
}

/** All references of a page to code. `toTop` converts paths relative to the docs folder into paths relative to the Git root. */
export function driftRefs(page: string, text: string, toTop: (p: string) => string, isDoc: (p: string) => boolean): DriftRef[] {
  text = text.replace(/\r\n/g, '\n');
  const out: DriftRef[] = [];
  for (const l of linksIn(page, text)) {
    // Markdown links to code come below as 'link'
    if (l.kind === 'code-file' && l.fullStart === undefined) {
      const r: DriftRef = { page, pos: l.start, kind: 'code-file', code: toTop(l.target), raw: l.raw };
      if (l.lines) {
        const range = parseLineRange(l.lines);
        // Find the position of the lines value in the tag (for --fix)
        const tagStart = text.lastIndexOf('<code-file', l.start);
        const tagEnd = text.indexOf('>', l.start);
        const m = /\blines\s*=\s*"([^"]*)"/.exec(text.slice(tagStart, tagEnd));
        if (range && m) r.lines = { from: range.from, to: range.to, raw: l.lines, at: tagStart + m.index + m[0].indexOf('"') + 1 };
      }
      out.push(r);
    }
  }
  // Markdown links to files that are not pages – also out of the docs ("../../src/X.cs")
  const masked = maskCode(text);
  for (const m of masked.matchAll(/(!?)\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?/g)) {
    if (m[1]) continue;
    const target = resolveLink(page, m[2], true);
    if (!target || isDoc(target)) continue;
    out.push({ page, pos: m.index! + m[0].indexOf(m[2]), kind: 'link', code: toTop(target), raw: m[2] });
  }
  const fm = FRONTMATTER.exec(text);
  if (fm) {
    let covers: unknown;
    try { covers = (parseYaml(fm[1]) ?? {}).covers; } catch { covers = undefined; }
    const list = typeof covers === 'string' ? [covers] : Array.isArray(covers) ? covers.filter((c) => typeof c === 'string') : [];
    for (const pattern of list) out.push({ page, pos: Math.max(0, text.indexOf('covers')), kind: 'covers', pattern });
  }
  return out;
}

/** Hunks from `git diff -U0` per file. */
export function parseHunks(diff: string): Map<string, Hunk[]> {
  const out = new Map<string, Hunk[]>();
  let file: string | null = null, oldFile: string | null = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('--- ')) { oldFile = line === '--- /dev/null' ? null : line.slice(6); continue; }
    if (line.startsWith('+++ ')) {
      file = line === '+++ /dev/null' ? oldFile : line.slice(6);
      if (file && !out.has(file)) out.set(file, []);
      continue;
    }
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (m && file) out.get(file)!.push({ oldStart: +m[1], oldLines: m[2] === undefined ? 1 : +m[2], newStart: +m[3], newLines: m[4] === undefined ? 1 : +m[4] });
  }
  return out;
}

/**
 * What a line range (old numbers) looks like after the changes: unchanged, only shifted
 * (lines before it were added or removed) or changed in content.
 */
export function mapRange(r: { from: number; to: number }, hunks: Hunk[]): { status: 'same' | 'shifted' | 'changed'; from: number; to: number } {
  let delta = 0;
  for (const h of hunks) {
    // An insertion (oldLines 0) comes after line oldStart
    const first = h.oldLines === 0 ? h.oldStart + 0.5 : h.oldStart;
    const last = h.oldLines === 0 ? h.oldStart + 0.5 : h.oldStart + h.oldLines - 1;
    if (last < r.from) delta += h.newLines - h.oldLines;
    else if (first <= r.to) return { status: 'changed', from: r.from, to: r.to };
  }
  return delta ? { status: 'shifted', from: r.from + delta, to: r.to === Infinity ? Infinity : r.to + delta } : { status: 'same', from: r.from, to: r.to };
}

// quotepath off: otherwise Git writes "Ver\303\266ffentlichen.md" and no path with an umlaut matches
const git = (cwd: string, args: string[]) => execFileSync('git', ['-c', 'core.quotepath=off', ...args], { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

/** Text of a file (relative to the Git root) at `commit`, or null. */
function showAt(top: string, commit: string, file: string): string | null {
  try { return git(top, ['show', `${commit}:${file}`]); } catch { return null; }
}

/** `all`: compare each page with its own last change instead of `commit` */
export interface DriftOptions { commit: string; base: string; fix?: boolean; all?: boolean }

/** How many files under one covers pattern a finding names */
const COVERED_SHOWN = 5;

/** What changed in the repo between a commit and the working tree. */
interface Changes {
  status: Map<string, 'changed' | 'added' | 'deleted'>;
  /** Renamed or moved files: old path → new path, and whether the content changed as well */
  renamed: Map<string, { to: string; changed: boolean }>;
  hunks: Map<string, Hunk[]>;
}

function changesSince(top: string, commit: string): Changes {
  const status: Changes['status'] = new Map();
  for (const line of git(top, ['diff', '--name-status', '--no-renames', commit]).split('\n').filter(Boolean)) {
    const [s, f] = line.split('\t');
    status.set(f, s === 'A' ? 'added' : s === 'D' ? 'deleted' : 'changed');
  }
  for (const f of git(top, ['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean)) status.set(f, 'added');
  const renamed: Changes['renamed'] = new Map();
  for (const line of git(top, ['diff', '--name-status', '-M', '--diff-filter=R', commit]).split('\n').filter(Boolean)) {
    const [s, from, to] = line.split('\t');
    renamed.set(from, { to, changed: s !== 'R100' });
  }
  // With -M the hunks of a renamed file are stored under its new path and compare with the old content.
  // New, not yet committed files have no hunks: treat them as entirely new
  return { status, renamed, hunks: parseHunks(git(top, ['diff', '-U0', '-M', '--no-color', commit])) };
}

/**
 * The last commit that changed the content of each page (paths relative to the Git root).
 * Only moving a page does not count. One walk through the history instead of one `git log` per page.
 */
export function lastChanges(top: string, pages: string[]): Map<string, PageCommit> {
  const out = new Map<string, PageCommit>();
  const open = new Map(pages.map((p) => [p, p]));   // name at this point of the history → name today
  if (!open.size) return out;
  let at: PageCommit = { commit: '', date: '' };
  for (const line of git(top, ['log', '--topo-order', '--name-status', '-M', '--format=%x00%H %cs']).split('\n')) {
    if (line.startsWith('\0')) {
      if (!open.size) break;
      const [commit, date] = line.slice(1).split(' ');
      at = { commit, date };
      continue;
    }
    const [s, a, b] = line.split('\t');
    const name = b ?? a;
    const page = name && s !== 'D' ? open.get(name) : undefined;
    if (!page) continue;
    open.delete(name);
    if (s === 'R100') open.set(a, page);
    else out.set(page, at);
  }
  return out;
}

export function runDrift(root: string, o: DriftOptions): DriftResult {
  const top = gitRoot(root);
  if (!top) throw new Error(t('cli.driftNeedsGit'));
  const docRel = path.relative(top, root).split(path.sep).join('/');
  const toTop = (p: string) => path.posix.normalize(docRel ? `${docRel}/${p}` : p);

  // Changed files in the whole repo (code usually lies outside the docs)
  const cache = new Map<string, Changes>();
  const changesOf = (commit: string) => {
    let c = cache.get(commit);
    if (!c) cache.set(commit, c = changesSince(top, commit));
    return c;
  };
  const inDocs = (f: string) => !docRel || f.startsWith(docRel + '/');

  const paths = walk(root);
  const isDoc = (p: string) => isLinkSource(p) && !p.startsWith('..');
  const issues: CheckIssue[] = [];
  const adjusted: DriftResult['adjusted'] = [];
  const fixes = new Map<string, { at: number; len: number; text: string }[]>();
  const texts = new Map<string, string>();
  // --all: a page with uncommitted changes is being worked on, so it counts from HEAD
  const dirty = o.all ? changesOf('HEAD').status : undefined;
  const last = o.all ? lastChanges(top, paths.filter(isLinkSource).map(toTop)) : undefined;
  const since: Record<string, PageCommit> = {};
  let withRefs = 0;

  for (const page of paths.filter(isLinkSource)) {
    const text = fs.readFileSync(path.join(root, page), 'utf8').replace(/\r\n/g, '\n');
    texts.set(page, text);
    // Closed pages (superseded or rejected decisions) no longer describe current code
    const pageStatus = isPage(page) ? asText(readFrontmatter(text).data.status) : '';
    if (isClosedStatus(pageStatus)) continue;
    const refs = driftRefs(page, text, toTop, (p) => paths.includes(p) && isDoc(p));
    if (!refs.length) continue;
    withRefs++;
    const own = dirty?.has(toTop(page)) ? undefined : last?.get(toTop(page));
    const commit = o.all ? own?.commit ?? 'HEAD' : o.commit;
    const when = own ? t('cli.driftSince', { date: own.date }) : t('cli.driftInMr');
    const { status, renamed, hunks } = changesOf(commit);
    const found = issues.length;
    const at = (pos: number) => lineCol(text, pos);
    const push = (r: DriftRef, severity: CheckIssue['severity'], code: string, message: string, suggestion?: string) =>
      issues.push({ file: page, ...at(r.pos), severity, code, message, suggestion });
    // Measured from its own last change a page is never adjusted; a moved one would look new
    const changedPage = !own && status.has(toTop(page));
    // State of the page before the MR: was lines already adjusted at this reference?
    let before: DriftRef[] | null = null;
    const beforeRefs = () => {
      if (before) return before;
      const t = showAt(top, commit, toTop(page));
      return (before = t ? driftRefs(page, t, toTop, () => false) : []);
    };

    const fix = (at: number, len: number, text: string) => {
      if (o.fix) fixes.set(page, [...fixes.get(page) ?? [], { at, len, text }]);
    };

    // Pages with a status (e.g. decisions) are not adjusted; one checks whether they still apply
    const todo = () => pageStatus ? t('cli.driftStillValid', { status: pageStatus }) : t('cli.driftNotAdjusted', { when });

    for (const r of refs) {
      // Renamed or moved: point the reference to the new path, then check the content there
      const moved = r.kind !== 'covers' ? renamed.get(r.code!) : undefined;
      if (moved) {
        const raw = r.raw!, hash = raw.indexOf('#');
        const now = path.posix.relative(path.posix.dirname(toTop(page)), moved.to) + (hash < 0 ? '' : raw.slice(hash));
        push(r, 'warning', 'drift-moved', t('cli.driftMoved', { file: r.code!, now: moved.to, when }), now);
        fix(r.pos, raw.length, now);
      }
      const files = r.kind === 'covers'
        ? [...status.keys()].filter((f) => globRe(r.pattern!).test(f) && !inDocs(f))
        : moved ? (moved.changed ? [moved.to] : [])
        : r.code && status.has(r.code) ? [r.code] : [];
      // Over a longer time a pattern collects many files: one finding for all of them
      if (o.all && r.kind === 'covers' && files.length > 1 && !changedPage) {
        const names = files.slice(0, COVERED_SHOWN).join(', ') + (files.length > COVERED_SHOWN ? ', …' : '');
        push(r, 'warning', 'drift-file-changed', t('cli.driftCoveredMany', { n: files.length, pattern: r.pattern!, files: names, todo: todo() }));
        continue;
      }
      for (const f of files) {
        const st = moved ? 'changed' : status.get(f)!;
        const shown = path.posix.relative(path.posix.dirname(toTop(page)), f);
        if (st === 'deleted' && r.kind !== 'covers') {
          push(r, 'error', 'drift-deleted', t('cli.driftDeleted', { file: f, page, when }));
          continue;
        }
        if (r.kind === 'code-file' && r.lines && st === 'changed') {
          const m = mapRange(r.lines, hunks.get(f) ?? []);
          if (m.status === 'same') continue;
          const touched = beforeRefs().some((b) => b.kind === 'code-file' && b.code === r.code && b.lines?.raw !== r.lines!.raw);
          if (m.status === 'shifted' && !touched) {
            const raw = `${m.from}${r.lines.to === r.lines.from ? '' : m.to === Infinity ? '-' : `-${m.to}`}`;
            push(r, 'warning', 'drift-lines-shifted', t('cli.driftLinesShifted', { lines: r.lines.raw, file: shown, now: raw }), `lines="${raw}"`);
            fix(r.lines.at, r.lines.raw.length, raw);
            continue;
          }
          if (m.status === 'changed') {
            if (changedPage) { adjusted.push({ page, code: f }); continue; }
            push(r, 'warning', 'drift-code-changed', t('cli.driftCodeChanged', { file: shown, lines: r.lines.raw, when }));
          }
          continue;
        }
        if (changedPage) { adjusted.push({ page, code: f }); continue; }
        const what = st === 'added' ? t('cli.driftIsNew') : t('cli.driftHasChanged');
        const why = r.kind === 'covers' ? t('cli.driftCovered', { pattern: r.pattern! }) : r.kind === 'link' ? t('cli.driftLinked') : t('cli.driftEmbedded');
        push(r, 'warning', st === 'added' ? 'drift-new-file' : 'drift-file-changed', t('cli.driftFile', { file: f, what, why, todo: todo() }));
      }
    }
    if (own && issues.length > found) since[page] = own;
  }

  // --fix: write moved paths and shifted line ranges (from the back, so that the positions stay right)
  const fixed: string[] = [];
  for (const [page, list] of fixes) {
    let t = texts.get(page)!;
    for (const f of list.sort((a, b) => b.at - a.at)) t = t.slice(0, f.at) + f.text + t.slice(f.at + f.len);
    fs.writeFileSync(path.join(root, page), t);
    fixed.push(page);
  }
  if (o.fix) for (let i = issues.length - 1; i >= 0; i--) if (['drift-lines-shifted', 'drift-moved'].includes(issues[i].code) && fixed.includes(issues[i].file)) issues.splice(i, 1);

  issues.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return { root, files: texts.size, issues, base: o.base, commit: o.commit, adjusted, fixed,
    ...(o.all ? { all: { pages: texts.size, withRefs, since } } : {}) };
}

/** Text output: per page, what to check. */
export function formatDrift(r: DriftResult): string {
  const lines: string[] = [];
  let page = '';
  const width = Math.max(t('cli.driftLabelError').length, t('cli.driftLabelCheck').length) + 1;
  for (const i of r.issues) {
    if (i.file !== page) {
      page = i.file;
      const own = r.all?.since[page];
      lines.push(own ? `${page}  (${t('cli.driftPageSince', { date: own.date, commit: own.commit.slice(0, 8) })})` : page);
    }
    lines.push(`  ${String(i.line).padStart(4)}  ${(i.severity === 'error' ? t('cli.driftLabelError') : t('cli.driftLabelCheck')).padEnd(width)}  ${i.message}${i.suggestion ? ` → ${i.suggestion}` : ''}`);
  }
  if (r.fixed.length) lines.push('', t('cli.driftFixed', { pages: r.fixed.join(', ') }));
  if (r.adjusted.length && !r.all) {
    const pages = [...new Set(r.adjusted.map((a) => a.page))];
    lines.push('', t('cli.driftAdjusted', { pages: pages.join(', ') }));
  }
  if (r.all) {
    lines.push('', r.issues.length ? t('cli.driftSummaryAll', { n: r.issues.length }) : t('cli.driftAllGoodAll'));
    // Without this, "all good" would also sound good for docs that refer to no code at all
    lines.push(t('cli.driftWithRefs', { n: r.all.withRefs, pages: r.all.pages }));
  } else lines.push('', r.issues.length
    ? t('cli.driftSummary', { n: r.issues.length, base: r.base })
    : t('cli.driftAllGood', { base: r.base }));
  return lines.join('\n').replace(/^\n/, '') + '\n';
}
