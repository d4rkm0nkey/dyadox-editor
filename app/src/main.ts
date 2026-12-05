// Ship fonts locally (no CDN, also works on-prem and offline)
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './theme/theme-default.css';
import './theme/app.css';
import { loadPrefs } from './core/prefs';
import { initTrust } from './core/trustPrefs';
import { resolveLocale, setLocale, getLocale } from './core/i18n/index';
import { getSetting, initSettings, onSetting } from './core/settings';
import { applyTheme } from './core/colorScheme';

// Load settings first, then the app: modules read them synchronously at import time (getPref).
// The UI language is set before any module that calls t() is imported.
// ?render=<file>: draw only this page, without editor (for `superdoc render`, src/renderMode.ts)
const params = new URLSearchParams(location.search);
const renderOnly = params.has('render');
void loadPrefs().then(() => {
  initSettings();
  // `ui`: language given by `superdoc render` (the headless browser has its own language)
  setLocale(resolveLocale(params.get('ui') ?? getSetting('ui.language'), navigator.language));
  // Light or dark: `superdoc render` chooses itself (--theme), the app follows the setting
  if (!renderOnly) {
    applyTheme(getSetting('ui.theme'));
    onSetting('ui.theme', applyTheme);
  }
  document.documentElement.lang = getLocale();
  initTrust();
  return renderOnly ? import('./renderMode') : import('./boot');
});
