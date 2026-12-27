// Creates the app. Imported only after the settings are loaded (main.ts via boot.ts, lib.ts), because many modules
// read their settings at load time.
import { createApp, type App as VueApp } from 'vue';
import './plugins';
import './ui/uiHost';
import { bindPreviewCommands } from './plugins/graph/plugins';
import { bindStepCommands } from './plugins/spotlight';
import { bindCommand, focusedElement } from './core/commands';
import { setupElements } from './core/render';
import { installI18n } from './core/i18n/vue';
import App from './ui/App.vue';

export { resetStore, startLive, state, flushAll, getCached, hasPending, pendingFiles, dropUnsaved, setConflictSink } from './core/store';
export { setShippedTypes } from './core/components';
export { nav, entryFile } from './ui/nav';
export { setHostAssistant } from './ai/assistant';
export { refreshHostStatus } from './ai/host';
export { defineCommands, bindCommand, runCommand } from './core/commands';

let setUp = false;

/** Mounts the app into `el`; the global parts (commands of diagrams, custom elements) are set up only once. */
export function startApp(el: Element | string): VueApp {
  if (!setUp) {
    setUp = true;
    bindPreviewCommands(bindCommand);
    bindStepCommands(bindCommand, focusedElement);
    setupElements();
  }
  const app = createApp(App);
  installI18n(app);
  app.mount(el);
  return app;
}
