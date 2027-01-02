// Categories of view types, shared by the diagram picker and the board palette.
// Category = subfolder of the type file in components/; without a file (built in, custom HTML) → "Other", last.
import type { PluginDef } from '../core/registry';
import { fileOf } from '../core/components';
import { typeFolder, folderLabel, compareFolders } from '../core/typePaths';
import { graphPlugins } from '../plugins';
import { t, getLocale } from '../core/i18n';

export const OTHER = '\u0000other';
/** Mermaid blocks (core/mermaidKinds.ts), after all diagram types */
export const MERMAID = '\u0000mermaid';
export const groupOf = (d: PluginDef) => { const f = fileOf(d.alias); return f ? typeFolder(f) : OTHER; };
export const groupLabel = (g: string) => (g === OTHER ? t('ui.pickerOther') : g === MERMAID ? t('mermaid.group') : folderLabel(g));
const compareGroups = (a: string, b: string) => (a === b ? 0 : a === OTHER ? 1 : b === OTHER ? -1 : compareFolders(a, b));

/** By category; within it diagrams before building blocks, then alphabetically. */
export const comparePlugins = (a: PluginDef, b: PluginDef) =>
  compareGroups(groupOf(a), groupOf(b)) || Number(graphPlugins.has(b.name)) - Number(graphPlugins.has(a.name)) || a.title.localeCompare(b.title, getLocale());
