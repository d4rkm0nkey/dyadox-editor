// Shipped diagram types and page templates for docs opened without `dyadox init`: the app offers to add them
// (it never writes into the docs by itself). Only what is missing as a whole: once components/ or templates/
// exists, it belongs to the team, and what the team deleted stays deleted (docs/28-diagrammtypen-aktualisieren.md).
import { state, hasFile, createFile, transact } from './store';
import { COMPONENTS_DIR } from './typePaths';
import { TEMPLATES_DIR } from './templates';
import { docLang } from './i18n/docLang';
import { addShippedTypes } from './components';

// The templates of the bundled handbooks, loaded on demand: German for German docs, otherwise English
const templateTexts = import.meta.glob('../../fixtures/{handbuch,handbook-en}/templates/*.md', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;

const hasDir = (dir: string) => state.files.some((f) => f.path === dir && f.type === 'dir');

/** What the docs lack: no components/ folder (no types), no templates/ folder (no templates). */
export function missingShipped(): { types: boolean; templates: boolean } {
  return { types: !hasDir(COMPONENTS_DIR), templates: !hasDir(TEMPLATES_DIR) };
}

async function addShippedTemplates(): Promise<string[]> {
  const book = docLang() === 'de' ? 'handbuch' : 'handbook-en';
  const out: string[] = [];
  for (const [key, load] of Object.entries(templateTexts)) {
    if (!key.includes(`/${book}/templates/`)) continue;
    const file = `${TEMPLATES_DIR}/${key.slice(key.lastIndexOf('/') + 1)}`;
    if (hasFile(file)) continue;
    await createFile(file, await load());
    out.push(file);
  }
  return out;
}

/** Adds the shipped types and templates where the docs have none yet, as one undo step. Returns the created files. */
export async function addShipped(): Promise<string[]> {
  const missing = missingShipped();
  return transact(async () => [
    ...(missing.types ? await addShippedTypes() : []),
    ...(missing.templates ? await addShippedTemplates() : []),
  ]);
}
