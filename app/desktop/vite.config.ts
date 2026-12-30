// Interface of the desktop app: `npm run desktop:web` → desktop/dist, which the binary carries inside.
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import path from 'node:path';
import { thirdPartyLicenses } from '../scripts/thirdParty';

export default defineConfig({
  root: __dirname,
  base: './',
  publicDir: false,
  plugins: [vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith('sd-') } } }), thirdPartyLicenses()],
  // The oldest web views: WebKitGTK 2.50 (Ubuntu 22.04 with updates), Safari 16.4 (macOS 13), WebView2 (always current)
  build: { outDir: 'dist', emptyOutDir: true, target: ['es2022', 'safari16.4', 'chrome120'] },
  server: { port: 5190, strictPort: true, fs: { allow: [path.resolve(__dirname, '..')] }, watch: { ignored: ['**/src-tauri/**'] } },
  clearScreen: false,
});
