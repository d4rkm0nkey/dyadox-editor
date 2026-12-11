// Starts the actual app. Imported only after the settings are loaded (main.ts),
// because many modules read their settings at load time.
import { createApp } from 'vue';
import './plugins';
import './ui/uiHost';
import { bindPreviewCommands } from './plugins/graph/plugins';
import { bindStepCommands } from './plugins/spotlight';
import { bindCommand, focusedElement } from './core/commands';
import { setupElements } from './core/render';
import { installI18n } from './core/i18n/vue';
import App from './ui/App.vue';

bindPreviewCommands(bindCommand);
bindStepCommands(bindCommand, focusedElement);
setupElements();
const app = createApp(App);
installI18n(app);
app.mount('#app');
