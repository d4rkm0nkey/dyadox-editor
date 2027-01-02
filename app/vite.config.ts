import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import path from 'node:path';
import { docsApi } from './server/docsApi';
import { fsStorage } from './server/storage/fsStorage';
import { aiApi } from './server/aiApi';
import { prefsApi } from './server/prefsApi';
import { folderTrusted, initServerLocale } from './server/prefs';
import { thirdPartyLicenses } from './scripts/thirdParty';

initServerLocale();

const docs = process.env.DOCS ?? path.resolve(__dirname, '../examples/de/beispiel-doku');

export default defineConfig({
  // Relative paths: the same frontend runs in the daemon under /p/<project>/
  base: './',
  plugins: [
    vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith('sd-') } } }),
    docsApi(fsStorage(docs), () => folderTrusted(docs)),
    aiApi(),
    prefsApi(docs),
    thirdPartyLicenses(),
  ],
  // manifest.json: dependencies of the chunks, for tests/size.test.ts (start size)
  build: { manifest: true },
  server: { port: 5180, watch: { ignored: [docs + '/**'] } },
});
