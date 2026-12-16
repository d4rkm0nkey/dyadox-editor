// `dyadox check --changed`: only check what an MR touches. Changed .md/.viz files and all pages that refer to
// a changed, moved or deleted file (also embedded code outside the docs).
// If a diagram type in components/ changes, everything is checked, because every page may use it.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { isSpecFile } from '../src/core/typePaths';
import { t } from '../src/core/i18n/index';

// quotepath off: otherwise Git writes "Ver\303\266ffentlichen.md" and no path with an umlaut matches
const git = (cwd: string, args: string[]) =>
  execFileSync('git', ['-c', 'core.quotepath=off', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

export function gitRoot(dir: string): string | null {
  try { return git(dir, ['rev-parse', '--show-toplevel']); } catch { return null; }
}

/** A clone without the full history, as CI makes it by default. */
export const isShallow = (dir: string) => git(dir, ['rev-parse', '--is-shallow-repository']) === 'true';

const exists = (cwd: string, ref: string) => {
  try { git(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]); return true; } catch { return false; }
};

/**
 * Base: given, otherwise from CI (GitLab MR, GitHub PR), otherwise the default branch.
 * Returns the common ancestor with HEAD so that changes on the target branch do not count.
 */
export function resolveBase(cwd: string, base?: string): { ref: string; commit: string } {
  const env = process.env;
  const candidates = base ? [base] : [
    env.CI_MERGE_REQUEST_DIFF_BASE_SHA,
    env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME && `origin/${env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME}`,
    env.GITHUB_BASE_REF && `origin/${env.GITHUB_BASE_REF}`,
    'origin/HEAD', 'origin/main', 'origin/master', 'main', 'master',
  ].filter((x): x is string => !!x);
  const ref = candidates.find((r) => exists(cwd, r));
  if (!ref) {
    throw new Error(base
      ? t('cli.baseMissing', { base, branch: base.replace(/^origin\//, '') })
      : t('cli.baseNotFound'));
  }
  let commit: string;
  try { commit = git(cwd, ['merge-base', ref, 'HEAD']); } catch { commit = git(cwd, ['rev-parse', ref]); }
  return { ref, commit };
}

/** Changed and deleted files since `commit` (also uncommitted ones), relative to `root`. */
export function changedSince(root: string, commit: string): { changed: string[]; gone: string[] } {
  const top = gitRoot(root);
  if (!top) throw new Error(t('cli.changedNeedsGit'));
  const rel = (p: string) => path.relative(root, path.join(top, p)).split(path.sep).join('/');
  const changed: string[] = [], gone: string[] = [];
  for (const line of git(top, ['diff', '--name-status', '-M', commit]).split('\n').filter(Boolean)) {
    const [status, a, b] = line.split('\t');
    if (status.startsWith('R')) { gone.push(rel(a)); changed.push(rel(b)); }
    else if (status === 'D') gone.push(rel(a));
    else changed.push(rel(a));
  }
  for (const p of git(top, ['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean)) changed.push(rel(p));
  return { changed, gone };
}

/** Which files to check; undefined = everything. */
export function selectChanged(texts: Map<string, string>, changed: string[], gone: string[]): string[] | undefined {
  if (changed.some(isSpecFile) || gone.some(isSpecFile)) return undefined;
  const out = new Set(changed.filter((p) => texts.has(p)));
  const touched = [...changed, ...gone].map((p) => path.posix.basename(p)).filter(Boolean);
  // Rough but safe: every page that contains the file name may refer to it
  for (const [file, text] of texts) if (touched.some((n) => text.includes(n))) out.add(file);
  return [...out].sort();
}
