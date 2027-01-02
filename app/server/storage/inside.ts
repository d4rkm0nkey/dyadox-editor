// Symbolic links must not lead out of the docs: a repo from someone else can contain a link to any file of the computer.
// Reading may follow a link up to the Git root (like <code-file>), writing only inside the docs folder. `.git` is off
// limits for both, because its hooks and settings can start programs. Everything in server/ that gets a path from a
// page, a request or an agent goes through here. The desktop app has its own version of these rules
// (desktop/src-tauri/src/workspace.rs).
import { existsSync, lstatSync, readlinkSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { StorageError } from './storage';
import { t } from '../../src/core/i18n/index';

/** Nearest folder with .git above (or `from` itself), otherwise null. */
export function gitRoot(from: string): string | null {
  for (let d = path.resolve(from); ; d = path.dirname(d)) {
    if (existsSync(path.join(d, '.git'))) return d;
    if (path.dirname(d) === d) return null;
  }
}

export const within = (dir: string, p: string) => {
  const r = path.relative(dir, p);
  return r === '' || (r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r));
};

/**
 * Is this part of a path `.git`, in any spelling a file system takes for it? Upper case (macOS, Windows), `.git.`,
 * `.git::$INDEX_ALLOCATION` and the short name `git~1` (Windows), invisible characters (macOS).
 */
function isGit(part: string): boolean {
  const s = part.replace(/[\u200c-\u200f\u202a-\u202e\u206a-\u206f\ufeff]/g, '').split(':')[0].replace(/[. ]+$/, '').toLowerCase();
  return s === '.git' || /^git~\d+$/.test(s);
}
const gitParts = (p: string) => p.split(/[\\/]/).filter(isGit).length;

const allowed = (dir: string, p: string) => within(dir, p) && gitParts(path.relative(dir, p)) === 0;

const outside = (rel: string) => new StorageError('invalid-path', t(gitParts(rel) ? 'cli.storageOutsideSpace' : 'cli.storageLinkOutside', { path: rel }));

/** The real path of `p`, links followed. What does not exist yet counts from its nearest existing folder. */
function realPath(p: string): string {
  try {
    return realpathSync.native(p);
  } catch (e) {
    const up = path.dirname(p);
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT' || up === p) throw e;
    // A link to something that does not exist yet: writing would create its target
    if (lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) return realPath(path.resolve(realPath(up), readlinkSync(p)));
    return path.join(realPath(up), path.basename(p));
  }
}

/** All links on the way to `p`, also those a link leads to, each at the place where it really is. */
function linksTo(p: string): string[] {
  const links: string[] = [];
  const split = (abs: string) => { const { root } = path.parse(abs); return { root, parts: abs.slice(root.length).split(path.sep).filter(Boolean) }; };
  let { root: at, parts } = split(path.resolve(p));
  while (parts.length) {
    const next = path.join(at, parts[0]);
    parts = parts.slice(1);
    if (!lstatSync(next, { throwIfNoEntry: false })?.isSymbolicLink()) { at = next; continue; }
    links.push(next);
    const target = split(path.resolve(at, readlinkSync(next)));
    at = target.root;
    parts = [...target.parts, ...parts];
  }
  return links;
}

/**
 * The real docs folder. It may be a link that the user made, but a repo can also bring `docs` as a link: a link in a repo
 * must stay in that repo and out of `.git`, otherwise everything behind it would count as docs.
 */
export function docsRoot(root: string): string {
  const abs = path.resolve(root);
  const real = realPath(abs);   // throws for links in a circle
  if (real === abs) return real;
  if (gitParts(real) > gitParts(abs)) throw new StorageError('invalid-path', t('cli.storageRootGit', { path: abs }));
  for (const link of linksTo(abs)) {
    for (let d = path.dirname(link); ; d = path.dirname(d)) {
      if (existsSync(path.join(d, '.git')) && !within(realpathSync.native(d), real)) throw new StorageError('invalid-path', t('cli.storageRootLink', { path: abs, target: real }));
      if (path.dirname(d) === d) break;
    }
  }
  return real;
}

/** Real path for reading `rel` (relative to `root`, may contain ".."). Throws ENOENT if there is nothing. */
export function pathToRead(root: string, rel: string): string {
  const base = docsRoot(root);
  const real = realpathSync.native(path.resolve(base, rel));
  if (allowed(base, real) || allowed(gitRoot(base) ?? base, real)) return real;
  throw outside(rel);
}

/** Real path for writing the content of `rel`: a link stays, and its target changes. */
export function pathToWrite(root: string, rel: string): string {
  const base = docsRoot(root);
  const real = realPath(path.join(base, rel));
  if (!allowed(base, real)) throw outside(rel);
  return real;
}

/** Path of the entry itself, for deleting and renaming: a link with this name is not followed, links in its folder are. */
export function pathOfEntry(root: string, rel: string): string {
  const base = docsRoot(root);
  const p = path.join(base, rel);
  const entry = path.join(realPath(path.dirname(p)), path.basename(p));
  // `up/docs` with a link `up -> ..` is the docs folder itself
  if (!allowed(base, entry) || entry === base) throw outside(rel);
  // The name may be another spelling of something else
  const st = lstatSync(entry, { throwIfNoEntry: false });
  if (st && !st.isSymbolicLink() && !allowed(base, realPath(entry))) throw outside(rel);
  return entry;
}
