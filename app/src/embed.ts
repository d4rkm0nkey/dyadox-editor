// Embed bundle (`npm run build:embed` → dist-embed/dyadox-embed.js): diagrams on any page, e.g. a developer portal,
// without editor and server. Registers the shipped diagram types (src/plugins/examples) and <dyadox-diagram>:
//
//   <script type="module" src="…/dyadox-embed.js"></script>
//   <dyadox-diagram src="architecture.viz"></dyadox-diagram>        a .viz file; its layout.json is used if present
//   <dyadox-diagram><script type="text/plain">                       shorthand in the page (in a script, so that
//     <flow>A -> B</flow>                                            the browser leaves < and > alone)
//   </script></dyadox-diagram>
//
// Drawn with the same mount() as the app, so step player and tag chips work. A link to a page of the docs leads to
// that page in the built site (dyadox build: page.md → page.html), relative to the .viz file.
import './plugins';
import './ui/uiHost';
import themeCss from './theme/theme-default.css?inline';
import { setupElements, mount, docSheet } from './core/render';
import { loadExampleTypes } from './core/components';
import { cacheText, layoutPath } from './core/store';
import { setLocale, resolveLocale } from './core/i18n';
import { setDocLang } from './core/i18n/docLang';

// Variables of the default theme; the page can override them after this
const theme = document.createElement('style');
theme.textContent = themeCss;
document.head.prepend(theme);
setLocale(resolveLocale(undefined, navigator.language));
setDocLang(document.documentElement.lang);
setupElements();
/** The shipped types, loaded once; every diagram waits for them before it is drawn. */
const typesReady = loadExampleTypes();

const fetchText = (url: URL) => fetch(url).then((r) => (r.ok ? r.text() : null), () => null);

class DyadoxDiagram extends HTMLElement {
  async connectedCallback() {
    if (this.shadowRoot) return;
    await typesReady;
    if (this.shadowRoot) return;
    const sr = this.attachShadow({ mode: 'open' });
    sr.adoptedStyleSheets = [docSheet];
    const src = this.getAttribute('src');
    const url = new URL(src ?? location.href, location.href);
    // Path of the file on its server: links and layout.json resolve against it
    const file = decodeURI(url.pathname).replace(/^\//, '');
    let text = this.textContent ?? '';
    if (src) {
      const layout = layoutPath(file);
      const [viz, positions] = await Promise.all([fetchText(url), fetchText(new URL(`/${layout}`, url))]);
      if (positions) cacheText(layout, positions);
      text = viz ?? '';
      cacheText(file, text);
    }
    const body = document.createElement('div');
    sr.replaceChildren(body);
    mount(body, text, { file, base: src ? 0 : -1, depth: 0, editable: false });
    sr.addEventListener('click', (e) => {
      const a = e.composedPath().find((n): n is HTMLAnchorElement => n instanceof HTMLAnchorElement && !!n.dataset.sdLink);
      if (!a) return;
      e.preventDefault();
      const anchor = a.dataset.sdAnchor;
      location.assign(new URL(`/${a.dataset.sdLink!.replace(/\.md$/, '.html')}${anchor ? `#${encodeURIComponent(anchor)}` : ''}`, url));
    });
  }
}
if (!customElements.get('dyadox-diagram')) customElements.define('dyadox-diagram', DyadoxDiagram);
