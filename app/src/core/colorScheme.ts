// Light, dark or like the system (setting ui.theme). All dark colors are written as `@media (prefers-color-scheme:
// dark)`: in app.css, theme-default.css, the theme.css of a docs folder and possibly in the CSS of diagram types.
// For a fixed choice those conditions are rewritten in the live style sheets into ones that always or never apply;
// `auto` puts the original conditions back. That way no style sheet needs a second, class-based dark variant.
import type { SettingValue } from './settings';

export type Theme = SettingValue<'ui.theme'>;

const SCHEME = /\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/i;
const original = new WeakMap<CSSMediaRule, string>();
/** Style sheets outside the document (adopted in shadow roots), e.g. the CSS of diagram types. */
const extra = new Set<CSSStyleSheet>();
let current: Theme = 'auto';

/**
 * A page that embeds the editor can take over (lib.ts): the choice then applies to the whole page, also where the editor
 * is not loaded, and only one of the two rewrites the style sheets.
 */
export interface PageColorScheme {
  /** At mounting and with every change of the setting ui.theme. */
  apply(theme: Theme): void;
  /** A style sheet outside the document (in shadow roots) that follows the scheme from now on, also after replaceSync. */
  follow(sheet: CSSStyleSheet): void;
}
let page: PageColorScheme | null = null;
export function setPageColorScheme(p: PageColorScheme | null) { page = p; }

/** Media text for the chosen theme: each query naming the other scheme never applies, the own one always. */
function rewrite(media: string, theme: Theme): string {
  if (theme === 'auto') return media;
  return media.split(',').map((q) => {
    const m = SCHEME.exec(q);
    if (!m) return q;
    return m[1].toLowerCase() === theme ? q.replace(SCHEME, '(min-width: 0px)') : 'not all';
  }).join(',');
}

function applyRules(rules: CSSRuleList) {
  for (const r of Array.from(rules)) {
    if (r instanceof CSSMediaRule) {
      const text = original.get(r) ?? r.media.mediaText;
      if (SCHEME.test(text)) {
        original.set(r, text);
        const next = rewrite(text, current);
        if (r.media.mediaText !== next) r.media.mediaText = next;
      }
    }
    if ('cssRules' in r) applyRules((r as CSSGroupingRule).cssRules);
  }
}

function applySheet(sheet: CSSStyleSheet) {
  let rules: CSSRuleList;
  try { rules = sheet.cssRules; } catch { return; } // other origin: not readable, not ours
  applyRules(rules);
}

function applyAll() {
  for (const s of Array.from(document.styleSheets)) applySheet(s);
  for (const s of document.adoptedStyleSheets) applySheet(s);
  for (const s of extra) applySheet(s);
  // Native parts (scroll bars, form fields) follow color-scheme
  document.documentElement.style.colorScheme = current === 'auto' ? '' : current;
}

/** A style sheet that lives outside the document; it follows the theme from now on (also after replaceSync). */
export function followTheme(sheet: CSSStyleSheet) {
  if (page) return page.follow(sheet);
  extra.add(sheet);
  applySheet(sheet);
}

let watching = false;
/** New <style> and <link> elements (lazily loaded CSS, a changed theme.css) follow the theme as well. */
function watch() {
  if (watching) return;
  watching = true;
  new MutationObserver(() => applyAll()).observe(document.head, { childList: true, subtree: true, characterData: true });
  // A <link> has its rules only once loaded
  document.addEventListener('load', (e) => { if (e.target instanceof HTMLLinkElement) applyAll(); }, true);
}

export function applyTheme(theme: Theme) {
  if (page) return page.apply(theme);
  const changed = theme !== current;
  current = theme;
  watch();
  // A new scheme shows at once: color transitions (hover feedback) would otherwise fade every surface over (app.css)
  const root = document.documentElement;
  if (changed) root.classList.add('sd-scheme-switch');
  applyAll();
  if (changed) {
    // Compute the new colors while transitions are off; with them on again nothing is left to fade
    void getComputedStyle(root).color;
    void root.offsetWidth;
    root.classList.remove('sd-scheme-switch');
  }
}

