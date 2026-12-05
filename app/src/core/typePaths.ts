// Paths of the diagram types: components/[folder/]<name>.plugin.yaml.
// A subfolder is a category (tree, picker dialog), not a namespace: the tag stays globally
// unique, so a document does not break when a type moves to another folder.
// Without dependency on the store, so it also runs in tests.
import { t, getLocale, type MessageKey } from './i18n';

export const COMPONENTS_DIR = 'components';
export const SPEC_EXT = '.plugin.yaml';

/** Heading for types directly in components/ (without subfolder), in the UI language. */
export function rootCategory(): string {
  return t('core.categoryRoot');
}

/**
 * Known category folders → catalog key of their display name. The examples use the English folder names;
 * documentations created earlier still have the German ones, so both are known.
 */
const CATEGORIES: Record<string, MessageKey> = {
  architecture: 'core.categoryArchitecture', architektur: 'core.categoryArchitecture',
  models: 'core.categoryModels', modelle: 'core.categoryModels',
  planning: 'core.categoryPlanning', planung: 'core.categoryPlanning',
  processes: 'core.categoryProcesses', prozesse: 'core.categoryProcesses',
  numbers: 'core.categoryNumbers', zahlen: 'core.categoryNumbers',
  organization: 'core.categoryOrganization', organisation: 'core.categoryOrganization',
  layout: 'core.categoryLayout',
};

export function isSpecFile(path: string): boolean {
  return path.startsWith(COMPONENTS_DIR + '/') && path.endsWith(SPEC_EXT);
}

/** File name without folder and extension: components/architecture/erd.plugin.yaml → erd */
export function specFileName(file: string): string {
  const base = file.slice(file.lastIndexOf('/') + 1);
  return base.endsWith(SPEC_EXT) ? base.slice(0, -SPEC_EXT.length) : base;
}

/** Subfolder relative to components/: components/architecture/erd.plugin.yaml → architecture, without → '' */
export function typeFolder(file: string): string {
  const rel = file.startsWith(COMPONENTS_DIR + '/') ? file.slice(COMPONENTS_DIR.length + 1) : file;
  const i = rel.lastIndexOf('/');
  return i < 0 ? '' : rel.slice(0, i);
}

/**
 * Display name of a folder in the UI language: known categories translated (architecture and architektur →
 * "Architecture"), other folders as written with a capital letter (team-a/intern → "Team a / Intern").
 */
export function folderLabel(folder: string): string {
  if (!folder) return rootCategory();
  return folder.split('/').map((s) => {
    const key = CATEGORIES[s.toLowerCase()];
    return key ? t(key) : s.charAt(0).toUpperCase() + s.slice(1).replace(/[-_]/g, ' ');
  }).join(' / ');
}

/** File of a type: specPath('erd', 'models') → components/models/erd.plugin.yaml */
export function specPath(name: string, folder = ''): string {
  return `${COMPONENTS_DIR}/${folder ? folder.replace(/^\/+|\/+$/g, '') + '/' : ''}${name}${SPEC_EXT}`;
}

/**
 * Order of the categories: alphabetical by display name in the UI language, "General" (root) last.
 * English and German folder names of a category have the same display name and thus the same place.
 */
export function compareFolders(a: string, b: string): number {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return folderLabel(a).localeCompare(folderLabel(b), getLocale());
}

export interface FolderTree<T> { folder: string; name: string; items: T[]; children: FolderTree<T>[] }

/** Arranges entries by their folder into a tree (for the sidebar). */
export function folderTree<T>(entries: { file: string; item: T }[]): FolderTree<T> {
  const root: FolderTree<T> = { folder: '', name: '', items: [], children: [] };
  const at = (folder: string): FolderTree<T> => {
    if (!folder) return root;
    let node = root;
    let path = '';
    for (const seg of folder.split('/')) {
      path = path ? `${path}/${seg}` : seg;
      let next = node.children.find((c) => c.folder === path);
      if (!next) { next = { folder: path, name: folderLabel(seg), items: [], children: [] }; node.children.push(next); }
      node = next;
    }
    return node;
  };
  for (const e of entries) at(typeFolder(e.file)).items.push(e.item);
  const sort = (n: FolderTree<T>) => { n.children.sort((a, b) => a.name.localeCompare(b.name, getLocale())); n.children.forEach(sort); };
  sort(root);
  return root;
}
