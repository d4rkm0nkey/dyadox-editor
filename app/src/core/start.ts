// The home page: README.md in the root folder is the page of the root folder.
// The only place that defines which file is the home page, what it is called and where its attachments
// are. Tree, navigation, search, print and attachments ask here instead of having rules of their own.
//
// Why README.md: GitLab and GitHub show it automatically when the repo is opened.
// Its folder is the root folder itself (all top-level pages are its subpages).
// For its own files (images, views) it therefore has a folder of its own, README/, which like
// components/ does not appear in the tree.
import { companionDir, stem } from './paths';
import { PROJECT_CONFIG_FILE } from './i18n/docLang';

/** File of the home page, relative to the space. */
export const START_FILE = 'README.md';
/** Folder for attachments and views of the home page. */
export const START_DIR = 'README';
/** Name of the home page in the app (the same word in English and German). */
export const START_TITLE = 'Start';

export function isStart(file: string | undefined | null): boolean {
  return file === START_FILE;
}

/** Is the path inside the folder of the home page (README/…)? */
export function inStartDir(path: string): boolean {
  return path === START_DIR || path.startsWith(START_DIR + '/');
}

/** Folder for a page's own files: X.md → X/, the home page → README/. */
export function pageDir(file: string): string {
  return isStart(file) ? START_DIR : companionDir(file);
}

/** Display name of a page: file name without extension, the home page is called "Start". */
export function pageTitle(file: string): string {
  return isStart(file) ? START_TITLE : stem(file);
}

/** Rules for AI tools (dyadox docs), not for people: read only, the tree leaves them out, and the search puts them last. */
export const AI_GUIDES: ReadonlySet<string> = new Set(['AGENTS.md', 'CLAUDE.md']);

/** Entries in the root folder that the tree does not show. The project settings (dyadox.yaml) are edited in the settings dialog. */
export const HIDDEN_ROOT: ReadonlySet<string> = new Set(['components', 'theme.css', PROJECT_CONFIG_FILE, START_FILE, START_DIR]);
