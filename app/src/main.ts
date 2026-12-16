// Ship fonts locally (no CDN, also works on-prem and offline)
import '@fontsource-variable/jetbrains-mono';
// Barlow, the font of the interface and of the docs: only the weights of the design rules (400, 600, 700, 400 italic;
// 700 italic for bold italic text); other weights in doc styles fall on the nearest of them
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/400-italic.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow/700-italic.css';
import './theme/theme-default.css';
import './theme/app.css';
import { loadPrefs } from './core/prefs';
import { initTrust } from './core/trustPrefs';
import { resolveLocale, setLocale, getLocale } from './core/i18n/index';
import { getSetting, initSettings, onSetting } from './core/settings';
import { applyTheme } from './core/colorScheme';

// Load settings first, then the app: modules read them synchronously at import time (getPref).
// The UI language is set before any module that calls t() is imported.
// ?render=<file>: draw only this page, without editor (for `dyadox render`, src/renderMode.ts)
const params = new URLSearchParams(location.search);
const renderOnly = params.has('render');
void loadPrefs().then(() => {
  initSettings();
  // `ui`: language given by `dyadox render` (the headless browser has its own language)
  setLocale(resolveLocale(params.get('ui') ?? getSetting('ui.language'), navigator.language));
  // Light or dark: `dyadox render` chooses itself (--theme), the app follows the setting
  if (!renderOnly) {
    applyTheme(getSetting('ui.theme'));
    onSetting('ui.theme', applyTheme);
  }
  document.documentElement.lang = getLocale();
  initTrust();
  return renderOnly ? import('./renderMode') : import('./boot');
});
