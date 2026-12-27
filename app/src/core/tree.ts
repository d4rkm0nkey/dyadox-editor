// Builds the app's file tree: X.md and the folder X/ are merged into one entry.
import { state, getCached, hasFile } from './store';
import { readOrder } from './order';
import { COMPONENTS_DIR, isSpecFile, specFileName, folderTree, type FolderTree } from './typePaths';
import { types } from './components';
import { pluginFor } from './registry';
import { dirname, basename, stem, ext, join, isPage, pageOfDir } from './paths';
import { AI_GUIDES, HIDDEN_ROOT, START_FILE } from './start';
import { lockedFileOnly, readOnly } from './lock';
import { TEMPLATES_DIR } from './templates';
import { t, getLocale } from './i18n';
import { compareText } from './i18n/docLang';

export type NodeKind = 'page' | 'folder' | 'viz' | 'file';

export interface TreeNode {
  key: string;
  name: string;
  kind: NodeKind;
  file?: string;        // X.md / X.viz / other file
  dir?: string;         // companion folder (X/) or the folder itself
  children: TreeNode[];
  /** Page elements (views, images, files in the folder of a page). Only set for pages;
   *  `children` then contains only subpages and folders. */
  elements?: TreeNode[];
  warn?: string;
  icon?: string;
  special?: 'types' | 'type' | 'templates';
}

const HIDDEN_ANY = new Set(['layout.json']);

/** Page whose front matter holds the order of the entries of `dir`: X.md for the folder X/,
 *  at the top level README.md (the home page). Plain folders without a page have none. */
export function orderOwner(dir: string): string | undefined {
  return dir ? pageOfDir(dir, hasFile) : hasFile(START_FILE) ? START_FILE : undefined;
}

export function buildTree(): TreeNode[] {
  const byDir = new Map<string, { files: string[]; dirs: string[] }>();
  const slot = (d: string) => {
    if (!byDir.has(d)) byDir.set(d, { files: [], dirs: [] });
    return byDir.get(d)!;
  };
  slot('');
  for (const f of state.files) {
    const d = dirname(f.path);
    if (f.type === 'dir') { slot(d).dirs.push(f.path); slot(f.path); }
    else slot(d).files.push(f.path);
  }

  const build = (dir: string, ownerMd?: string): TreeNode[] => {
    const s = byDir.get(dir) ?? { files: [], dirs: [] };
    const dirSet = new Set(s.dirs);
    const lowerDirs = new Map(s.dirs.map((d) => [basename(d).toLowerCase(), d]));
    const used = new Set<string>();
    const nodes: TreeNode[] = [];

    for (const f of s.files) {
      const b = basename(f);
      if (dir === '' && HIDDEN_ROOT.has(b)) continue;
      if (HIDDEN_ANY.has(b)) continue;
      if (readOnly.value !== null && !lockedFileOnly.value && AI_GUIDES.has(b)) continue;
      const e = ext(f);
      const companion = join(dir, stem(f));
      const hasDir = dirSet.has(companion);
      let warn: string | undefined;
      if (!hasDir && (e === '.md' || e === '.viz')) {
        const other = lowerDirs.get(stem(f).toLowerCase());
        if (other) warn = t('core.treeCaseMismatch', { folder: basename(other) });
      }
      if (e === '.md') {
        if (hasDir) used.add(companion);
        const all = hasDir ? build(companion, f) : [];
        const isSub = (n: TreeNode) => n.kind === 'page' || n.kind === 'folder';
        nodes.push({ key: f, name: stem(f), kind: 'page', file: f, dir: hasDir ? companion : undefined,
          children: all.filter(isSub), elements: all.filter((n) => !isSub(n)), warn });
      } else if (e === '.viz') {
        // conflict X.md + X.viz: the folder belongs to the page
        const pageTwin = !!pageOfDir(companion, (p) => s.files.includes(p));
        const own = hasDir && !pageTwin;
        if (own) used.add(companion);
        nodes.push({ key: f, name: stem(f), kind: 'viz', file: f, dir: own ? companion : undefined, children: own ? build(companion) : [],
          warn: pageTwin ? t('core.treePageTwin', { name: stem(f) }) : warn });
      } else {
        nodes.push({ key: f, name: b, kind: 'file', file: f, children: [] });
      }
    }
    for (const d of s.dirs) {
      if (used.has(d)) continue;
      if (dir === '' && HIDDEN_ROOT.has(basename(d))) continue;
      // page templates are a section of their own at the end (see below)
      if (d === TEMPLATES_DIR) continue;
      nodes.push({ key: d + '/', name: basename(d), kind: 'folder', dir: d, children: build(d) });
    }

    const rank = (n: TreeNode) => (n.kind === 'page' || n.kind === 'folder' ? 0 : n.kind === 'viz' ? 1 : 2);
    const order = ownerMd ? readOrder(getCached(ownerMd)) : null;
    nodes.sort((a, b) => {
      if (order) {
        const ia = order.indexOf(a.name), ib = order.indexOf(b.name);
        if (ia >= 0 || ib >= 0) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      }
      return rank(a) - rank(b) || compareText(a.name, b.name);
    });
    return nodes;
  };

  const root = build('', orderOwner(''));
  // page templates (templates/) as a section of their own at the end: pages like others, but not documentation pages.
  // Always there, also before the first template: its "+" is the way to create one (the folder comes with it)
  const hasTemplatesDir = state.files.some((f) => f.path === TEMPLATES_DIR && f.type === 'dir');
  root.push({ key: TEMPLATES_DIR + '/', name: t('core.treeTemplates'), kind: 'folder', dir: TEMPLATES_DIR, icon: 'file-plus', special: 'templates', children: hasTemplatesDir ? build(TEMPLATES_DIR) : [] });
  // diagram types of the documentation as a section of their own at the end; always there like the templates,
  // its "+" creates the first type
  void types.version;
  const specs = state.files.filter((f) => f.type === 'file' && isSpecFile(f.path));
  {
    const typeNode = (file: string): TreeNode => {
      const name = specFileName(file);
      const def = pluginFor(name);
      const err = types.errors[file];
      return { key: file, name: def?.title ?? name, kind: 'file', file, icon: def?.icon ?? 'diamond', special: 'type', children: [],
        warn: err ? (err.line ? t('core.treeTypeErrorLine', { line: err.line, message: err.message }) : t('core.treeTypeError', { message: err.message })) : undefined };
    };
    // subfolders of components/ are categories: first the folders, below them types without a folder
    const toNodes = (tree: FolderTree<TreeNode>): TreeNode[] => [
      ...tree.children.map((c) => ({ key: `${COMPONENTS_DIR}/${c.folder}/`, name: c.name, kind: 'folder' as const, dir: `${COMPONENTS_DIR}/${c.folder}`,
        icon: 'folder', special: 'types' as const, children: toNodes(c) })),
      ...[...tree.items].sort((a, b) => a.name.localeCompare(b.name, getLocale())),
    ];
    root.push({
      key: COMPONENTS_DIR + '/', name: t('core.treeTypes'), kind: 'folder', dir: COMPONENTS_DIR, icon: 'blocks', special: 'types',
      children: toNodes(folderTree(specs.map((f) => ({ file: f.path, item: typeNode(f.path) })))),
    });
  }
  return root;
}

/** Folder that new child elements of a node go into. */
export function childDirOf(n: TreeNode | null): string {
  if (!n) return '';
  if (n.kind === 'folder') return n.dir!;
  if (n.file) return join(dirname(n.file), stem(n.file));
  return '';
}

/** Page a file belongs to: the page itself or the nearest page in whose folder it lies. */
export function ownerPage(file: string): string {
  if (!file || isPage(file)) return file;
  let d = dirname(file);
  while (d) {
    const page = pageOfDir(d, hasFile);
    if (page) return page;
    d = dirname(d);
  }
  return '';
}
