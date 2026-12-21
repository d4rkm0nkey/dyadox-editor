// Starts the local app. Imported only after the settings are loaded (main.ts).
import { startApp } from './app';
import { askWritingOnce } from './core/writing';

startApp('#app');
// Once, at the first start: visual mode or Markdown (docs/30-editor-ohne-markdown.md)
askWritingOnce();
