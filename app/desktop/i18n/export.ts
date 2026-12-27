// Writes the texts of the native menu and dialogs for Rust (src-tauri/messages.json): npm run desktop:messages.
// tests/desktop.test.ts checks that the file is up to date.
import fs from 'node:fs';
import { de, en } from './messages';

const native = (texts: Record<string, unknown>) => Object.fromEntries(Object.entries(texts).filter(([key]) => /^(menu|native)[A-Z]/.test(key)));

export const nativeMessages = () => JSON.stringify({ en: native(en), de: native(de) }, null, 2) + '\n';
export const nativeFile = new URL('../src-tauri/messages.json', import.meta.url);

if (process.argv.includes('--write')) fs.writeFileSync(nativeFile, nativeMessages());
