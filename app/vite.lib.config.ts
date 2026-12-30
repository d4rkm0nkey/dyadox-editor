// Library build (src/lib.ts): `npm run build:lib` → dist-lib/dyadox-editor.js. A page mounts the
// whole editor with its own backend. As with the embed bundle a normal build with a script as input, not library
// mode: that one inlines fonts and workers as base64 and leaves ES output unminified. Everything else lies in
// dist-lib/assets/ with a hash in the name, so a page can cache it for good; only the entry changes in place.
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { thirdPartyLicenses } from './scripts/thirdParty';

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith('sd-') } } }), thirdPartyLicenses()],
  build: {
    outDir: 'dist-lib',
    // manifest.json: for tests/size.test.ts
    manifest: true,
    rollupOptions: {
      input: { 'dyadox-editor': 'src/lib.ts' },
      // Keep the exports of the entry (mountEditor): without a page that imports them they would be dropped
      preserveEntrySignatures: 'exports-only',
      output: {
        entryFileNames: '[name].js',
      },
    },
  },
});
