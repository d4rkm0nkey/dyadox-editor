// Hint `covers-missing` of `dyadox check`: a page names code files of the repo, but only as text
// (`Modules/Indexing/HealthQuery.cs`). `dyadox drift` cannot compare such a page (docs/22-ki-entwickler.md,
// section 6). One hint per page, with the finished `covers:` line as the suggestion.
//
// Quiet when the page refers to code already, and when it has a `covers:` key at all: an empty `covers: []`
// says that the page only mentions the code. No --fix for the same reason: whoever keeps the page decides.
import { isPage } from '../src/core/paths';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { driftRefs } from './drift';
import { gitRoot } from './changed';
import type { CheckIssue } from './check';
import { readFrontmatter, asText } from '../src/core/frontmatter';
import { isClosedStatus } from '../src/core/status';
import { isTemplateFile } from '../src/core/templates';
import { findFences } from '../src/core/codeInfo';
import { isLinkSource, lineCol } from '../src/core/linkCheck';
import { t } from '../src/core/i18n/index';

/** A page that names a single file mostly mentions it in passing. */
const NAMED_FROM = 2;

/** From this many named files in one folder on, and at least half of its files, the suggestion is the folder. */
const FOLDER_FROM = 3;

/** `path/to/File.ext` in inline code, also with a leading ./ or ../ and a line number behind it. At least one folder. */
const CODE_PATH = /(?<!`)`(?:\.{1,2}\/)*((?:[\p{L}\p{N}_@.-]+\/)+[\p{L}\p{N}_@.-]*\.[\p{L}\p{N}]+)(?::\d+(?:-\d+)?)?`(?!`)/gu;

/** Code files a page names in inline code (not in code blocks), with the position of the first mention. */
export function namedPaths(text: string): Map<string, number> {
  const fences = findFences(text);
  const out = new Map<string, number>();
  for (const m of text.matchAll(CODE_PATH)) {
    if (fences.some((f) => m.index >= f.from && m.index <= f.to) || out.has(m[1])) continue;
    out.set(m[1], m.index);
  }
  return out;
}

/** The one file whose path ends with `named`; undefined if there is none or more than one. */
export function findFile(byName: Map<string, string[]>, named: string): string | undefined {
  const hits = (byName.get(path.posix.basename(named)) ?? []).filter((f) => f === named || f.endsWith(`/${named}`));
  return hits.length === 1 ? hits[0] : undefined;
}

/** The `covers:` line for these files; most files of a folder become the folder. `inDir`: how many files lie directly in it. */
export function coversLine(files: string[], inDir: (dir: string) => number): string {
  const byDir = new Map<string, string[]>();
  for (const f of [...files].sort()) byDir.set(path.posix.dirname(f), [...byDir.get(path.posix.dirname(f)) ?? [], f]);
  const patterns = [...byDir].flatMap(([dir, list]) => list.length >= FOLDER_FROM && list.length * 2 >= inDir(dir) && dir !== '.' ? [`${dir}/**`] : list);
  // A folder may lie inside another one
  const kept = patterns.filter((p) => !patterns.some((q) => q !== p && q.endsWith('/**') && p.startsWith(q.slice(0, -2))));
  const yaml = kept.map((p) => /^[\p{L}\p{N}_./*-]+$/u.test(p) ? p : JSON.stringify(p));
  return `covers: ${yaml.length === 1 ? yaml[0] : `[${yaml.join(', ')}]`}`;
}

/** Files of the repo outside the docs by their name; null outside a Git repo. */
function codeFiles(top: string, docRel: string): Map<string, string[]> | null {
  let list: string;
  try { list = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: top, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
  const out = new Map<string, string[]>();
  for (const f of new Set(list.split('\0'))) {
    if (!f || f.startsWith(`${docRel}/`)) continue;
    const name = path.posix.basename(f);
    const same = out.get(name);
    if (same) same.push(f); else out.set(name, [f]);
  }
  return out;
}

export function checkCovers(root: string, texts: Map<string, string>, only?: string[]): CheckIssue[] {
  // Docs that are the whole repo have no code beside them
  const top = gitRoot(root);
  const docRel = top ? path.relative(top, root).split(path.sep).join('/') : '';
  if (!top || !docRel) return [];
  const toTop = (p: string) => path.posix.normalize(`${docRel}/${p}`);
  const issues: CheckIssue[] = [];
  let files: Map<string, string[]> | null | undefined;   // only read when a page names a path
  for (const [file, text] of texts) {
    if (!isPage(file) || (only && !only.includes(file)) || isTemplateFile(file)) continue;
    const named = namedPaths(text);
    if (!named.size) continue;
    const { data } = readFrontmatter(text);
    if ('covers' in data || isClosedStatus(asText(data.status))) continue;
    if (driftRefs(file, text, toTop, isLinkSource).some((r) => !r.code!.startsWith(`${docRel}/`))) continue;
    files = files === undefined ? codeFiles(top, docRel) : files;
    if (!files) return [];
    const found = new Map<string, number>();
    for (const [name, pos] of named) {
      const f = findFile(files, name);
      if (f && !found.has(f)) found.set(f, pos);
    }
    if (found.size < NAMED_FROM) continue;
    issues.push({ file, ...lineCol(text, Math.min(...found.values())), severity: 'info', code: 'covers-missing',
      message: t('cli.coversMissing', { n: found.size, file: [...found.keys()][0] }), suggestion: coversLine([...found.keys()], (dir) => [...files!.values()].flat().filter((f) => path.posix.dirname(f) === dir).length) });
  }
  return issues;
}
