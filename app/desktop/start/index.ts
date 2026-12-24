// The start window: open or create something, or go on with what was open before.
import { createApp } from 'vue';
import '../../src/libStyles';
import { applyTheme, type Theme } from '../../src/core/colorScheme';
import { installI18n } from '../../src/core/i18n/vue';
import type { Prefs } from '../../src/core/backend';
import { bridge, type Boot } from '../bridge';
import StartWindow from './StartWindow.vue';

export async function showStart(el: HTMLElement, boot: Boot): Promise<void> {
  const { data } = await bridge.invoke<{ data: { settings?: Prefs } }>('load_prefs');
  const theme = data.settings?.['ui.theme'];
  const language = data.settings?.['ui.language'];
  applyTheme(theme === 'light' || theme === 'dark' ? theme : 'auto' satisfies Theme);
  const app = createApp(StartWindow, { boot, theme: theme ?? 'auto', language: language ?? 'auto' });
  installI18n(app);
  app.mount(el);
}
