// Makes t() available in all Vue templates as `t('area.key', params)`.
// The UI language does not change while the app runs (switching reloads the window), so no reactivity is needed.
import type { App } from 'vue';
import { t } from './index';

export function installI18n(app: App) {
  app.config.globalProperties.t = t;
}

declare module 'vue' {
  interface ComponentCustomProperties {
    t: typeof t;
  }
}
