// <web-panel src="https://grafana.example.com/d/abc?kiosk" title="Orders" height="420">: a web page in a frame
// within the page (Grafana, a ticket board, a status page). The frame is sandboxed and sends no referrer. A page that
// embeds the editor names the origins it allows (MountOptions.frameSources, the same as its CSP frame-src); others
// show a note with a link instead of an empty frame. In print and export the panel is a link.
import { registerPlugin } from '../core/registry';
import { frameSources, originAllowed, panelUrl, webPanelProblems } from '../core/frameSources';
import { uiHost } from '../core/uiHost';
import { t, translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';

const CSS = `
:host { display: block; margin: 1em 0; }
.wp { border-radius: var(--doc-radius); background: var(--doc-surface); overflow: hidden; }
.wp-head { display: flex; align-items: center; gap: 8px; padding: 5px 6px 5px 12px; border-bottom: 1px solid var(--doc-border);
  font: 12.5px/1.4 var(--doc-font); color: var(--doc-muted); white-space: nowrap; }
.wp-name { display: inline-flex; align-items: center; gap: 6px; color: var(--doc-text); font-weight: 550; overflow: hidden; text-overflow: ellipsis; }
.wp-head a { margin-left: auto; display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 8px; border-radius: var(--doc-radius-s);
  color: var(--doc-muted); text-decoration: none; font: 500 12px var(--doc-font); }
.wp-head a:hover { background: color-mix(in srgb, var(--doc-text) 7%, transparent); color: var(--doc-text); }
iframe { display: block; width: 100%; border: 0; background: var(--doc-bg); }
.wp-note { margin: 0; padding: 14px 12px; font: 13px/1.5 var(--doc-font); color: var(--doc-muted); }
@media print { iframe { display: none; } }
`;

export const MIN_HEIGHT = 120;
export const MAX_HEIGHT = 2000;
const DEFAULT_HEIGHT = 420;

registerPlugin({
  name: 'sd-web-panel',
  alias: 'web-panel',
  get title() { return t('graph.webPanelTitle'); },
  icon: 'globe',
  get description() { return t('graph.webPanelDescription'); },
  get useWhen() { return t('graph.webPanelUseWhen'); },
  editor: 'properties',
  core: true,
  attributes: {
    src: { get label() { return 'URL'; }, type: 'text', get help() { return t('graph.webPanelSrcHelp'); } },
    title: { get label() { return t('graph.codeFileTitleAttr'); }, type: 'text', get help() { return t('graph.webPanelTitleHelp'); } },
    height: { get label() { return t('graph.webPanelHeight'); }, type: 'text', get help() { return t('graph.webPanelHeightHelp'); } },
  },
  syntax: [
    { code: '<web-panel src="https://…"></web-panel>', get text() { return t('graph.webPanelSyntaxSrc'); } },
    { code: 'title="…"', get text() { return t('graph.webPanelSyntaxTitle'); } },
    { code: 'height="600"', get text() { return t('graph.webPanelSyntaxHeight'); } },
  ],
  get template() { return translate(docLang(), 'graph.webPanelTemplate'); },
  css: CSS,
  validate: (_raw, attrs) => webPanelProblems(attrs),
  render(ctx) {
    const url = panelUrl(ctx.attrs.src);
    const box = document.createElement('div');
    box.className = 'wp';
    const head = document.createElement('div');
    head.className = 'wp-head';
    const name = document.createElement('span');
    name.className = 'wp-name';
    name.replaceChildren(uiHost().iconEl('globe', 14), ctx.attrs.title || url?.host || t('graph.webPanelTitle'));
    head.append(name);
    box.append(head);
    ctx.root.replaceChildren(box);
    const note = (text: string) => {
      const p = document.createElement('p');
      p.className = 'wp-note';
      p.textContent = text;
      box.append(p);
    };
    if (!url) {
      note(ctx.attrs.src ? t('graph.webPanelSrcInvalid', { src: ctx.attrs.src }) : t('graph.webPanelSrcMissing'));
      return;
    }
    const open = document.createElement('a');
    open.href = url.href;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    open.replaceChildren(uiHost().iconEl('arrow-up-right', 14), t('graph.webPanelOpen'));
    head.append(open);
    if (!originAllowed(url, frameSources())) {
      note(t('graph.webPanelNotAllowed', { origin: url.origin }));
      return;
    }
    const height = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Number.parseInt(ctx.attrs.height ?? '', 10) || DEFAULT_HEIGHT));
    const frame = document.createElement('iframe');
    frame.src = url.href;
    frame.title = ctx.attrs.title || url.host;
    frame.loading = 'lazy';
    frame.referrerPolicy = 'no-referrer';
    // Scripts and its own login work, but it cannot reach the page around it, open dialogs or navigate it
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox');
    frame.style.height = `${height}px`;
    box.append(frame);
  },
});
