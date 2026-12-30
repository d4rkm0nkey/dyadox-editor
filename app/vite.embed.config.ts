// Embed bundle (src/embed.ts): `npm run build:embed` → dist-embed/dyadox-embed.js. Rarely needed parts (ELK,
// languages for code blocks) stay separate files in dist-embed/assets/ and load on first use.
// A normal build with a script as input, not library mode: that one leaves ES output unminified.
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { thirdPartyLicenses } from './scripts/thirdParty';

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [vue(), thirdPartyLicenses()],   // <code-file> uses an icon component
  build: {
    outDir: 'dist-embed',
    rollupOptions: { input: 'src/embed.ts', output: { entryFileNames: 'dyadox-embed.js' } },
  },
});
