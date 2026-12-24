// <page-list>: draws the page list (computed in model.ts). Built-in behavior, available through
// a description with `extends: page-list` in components/ (src/plugins/examples/layout/page-list.plugin.yaml).
// No DOM and no store on import: `dyadox check` loads this file via plugins/behaviors.ts.
import { isPage, pageOfDir } from '../../core/paths';
import { registerPlugin, type PluginCtx, type PluginDef } from '../../core/registry';
import { t, translate } from '../../core/i18n';
import { docLang } from '../../core/i18n/docLang';
import { buildPageList, pageListHtml, parseWhere, VIEWS } from './model';

const CSS = `
:host { display: block; }
.pl { font: var(--doc-font-size, 15px)/1.5 var(--doc-font); color: var(--doc-text); }
.pl-table { width: 100%; border-collapse: collapse; margin: 0; }
.pl-table th, .pl-table td { text-align: left; padding: 7px 10px; border-bottom: 1px solid var(--doc-border); vertical-align: top; }
.pl-table thead th { font-size: .82em; font-weight: 650; color: var(--doc-muted); text-transform: uppercase; letter-spacing: .03em; border-bottom-width: 2px; }
.pl-table td.c-number, .pl-table th.c-number { width: 1%; white-space: nowrap; text-align: right; color: var(--doc-muted); font-variant-numeric: tabular-nums; }
.pl-table td.c-date, .pl-table td.c-datum { white-space: nowrap; font-variant-numeric: tabular-nums; }
.pl-table tr.pl-group th { background: var(--doc-surface); font-size: .9em; padding-top: 10px; }
.pl-n { color: var(--doc-muted); font-weight: 400; font-size: .9em; margin-left: 4px; }
.pl-list { margin: 0; padding-left: 1.2em; }
.pl-list li { margin: 3px 0; }
.pl-meta { color: var(--doc-muted); font-size: .88em; }
.pl-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: var(--doc-space-m, 12px); }
.pl-card { border: 1px solid var(--doc-border); border-radius: var(--doc-radius, 8px); padding: 10px 12px; background: var(--doc-surface); }
.pl-card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; font-weight: 600; }
.pl-card .pl-meta { margin-top: 4px; }
div.pl-group { font-weight: 650; margin: 12px 0 6px; }
.pl-board { display: flex; gap: var(--doc-space-m, 12px); overflow-x: auto; align-items: flex-start; }
.pl-column { flex: 1 0 200px; max-width: 320px; background: var(--doc-surface); border-radius: var(--doc-radius, 8px); padding: 0 8px 8px; }
.pl-column .pl-cards { grid-template-columns: 1fr; gap: 8px; }
.pl-column .pl-card { background: var(--doc-bg); }
.pl-empty { color: var(--doc-muted); margin: 0; }
.pl-problem { color: var(--doc-danger); font: 13px var(--doc-font-mono); border: 1px dashed var(--doc-danger); border-radius: var(--doc-radius); padding: 8px; margin-bottom: 8px; }
`;

/** Subscription to changes per element: redraw when a page in one of the folders changes. */
const watched = new WeakMap<HTMLElement, () => void>();

async function render(ctx: PluginCtx) {
  const { single } = await import('../../core/single');
  if (single.value) {
    const p = document.createElement('p');
    p.className = 'pl-host pl-empty';
    p.textContent = t('views.pageListNeedsFolder');
    ctx.root.querySelector('.pl-host')?.remove();
    ctx.root.append(p);
    return;
  }
  const store = await import('../../core/store');
  const { readOrder } = await import('../../core/order');
  const { backlinkCount } = await import('../../core/backlinks');
  const pages = store.state.files
    .filter((f) => f.type === 'file' && isPage(f.path))
    .map((f) => ({ path: f.path, text: store.getCached(f.path) ?? '' }));
  const list = buildPageList({
    file: ctx.file,
    attrs: ctx.attrs,
    pages,
    dirExists: (d) => store.hasDir(d),
    orderOf: (d) => {
      const owner = d ? pageOfDir(d, store.hasFile) : 'README.md';
      return owner && store.hasFile(owner) ? readOrder(store.getCached(owner)) : null;
    },
    backlinks: (p) => backlinkCount(p),
  });
  const host = document.createElement('div');
  // remove the previous output (`:scope` does not work in the shadow root, hence via the children)
  Array.from(ctx.root.children).filter((x) => x.classList.contains('pl-host')).forEach((x) => x.remove());
  host.className = 'pl-host';
  ctx.root.appendChild(host);
  // via the Markdown rendering, so that links work like page links (also in the static build)
  ctx.renderFragment(host, pageListHtml(list), 0);

  if (!watched.has(ctx.el)) {
    let timer = 0;
    const unsub = store.subscribeAny((changed) => {
      if (!ctx.el.isConnected) { unsub(); watched.delete(ctx.el); return; }
      if (!isPage(changed) || changed === ctx.file) return;
      clearTimeout(timer);
      timer = window.setTimeout(() => (ctx.el as HTMLElement & { scheduleRender?: () => void }).scheduleRender?.(), 150);
    });
    watched.set(ctx.el, unsub);
  }
}

const pageListPlugin: PluginDef = {
  name: 'sd-page-list',
  alias: 'page-list',
  get title() { return t('views.pageListTitle'); },
  icon: 'page-list',
  editor: 'properties',
  get description() { return t('views.pageListDescription'); },
  get useWhen() { return t('views.pageListUseWhen'); },
  get attributes() {
    return {
      from: { label: t('views.pageListAttrFrom'), type: 'text' as const, help: t('views.pageListAttrFromHelp') },
      columns: { label: t('views.pageListAttrColumns'), type: 'text' as const, help: t('views.pageListAttrColumnsHelp') },
      sort: { label: t('views.pageListAttrSort'), type: 'text' as const, help: t('views.pageListAttrSortHelp') },
      where: { label: t('views.pageListAttrWhere'), type: 'text' as const, help: t('views.pageListAttrWhereHelp') },
      group: { label: t('views.pageListAttrGroup'), type: 'text' as const, help: t('views.pageListAttrGroupHelp') },
      view: { label: t('views.pageListAttrView'), type: 'enum' as const, values: [...VIEWS], default: 'table' },
      depth: { label: t('views.pageListAttrDepth'), type: 'number' as const, default: '1', help: t('views.pageListAttrDepthHelp') },
      // the default text appears in the page: document language
      empty: { label: t('views.pageListAttrEmpty'), type: 'text' as const, default: translate(docLang(), 'views.pageListEmpty') },
    };
  },
  get syntax() {
    return [
      { code: t('views.pageListSyntaxFrom'), text: t('views.pageListSyntaxFromText') },
      { code: t('views.pageListSyntaxColumns'), text: t('views.pageListSyntaxColumnsText') },
      { code: t('views.pageListSyntaxSort'), text: t('views.pageListSyntaxSortText') },
      { code: t('views.pageListSyntaxWhere'), text: t('views.pageListSyntaxWhereText') },
      { code: 'group="status" view="cards"', text: t('views.pageListSyntaxGroupText') },
      { code: 'view="board"', text: t('views.pageListSyntaxBoardText') },
    ];
  },
  /** Example to insert: in the document language, because it ends up in the page. */
  get template() { return translate(docLang(), 'views.pageListTemplate'); },
  css: CSS,
  render,
  validate(_raw, attrs) {
    const out: { line: number; message: string }[] = [];
    if (attrs.view && !(VIEWS as readonly string[]).includes(attrs.view)) out.push({ line: 0, message: t('views.pageListBadView', { view: attrs.view }) });
    if (attrs.depth && !/^[1-9]$/.test(attrs.depth)) out.push({ line: 0, message: t('views.pageListBadDepth') });
    for (const w of parseWhere(attrs.where)) if (!w.key) out.push({ line: 0, message: t('views.pageListBadWhere', { where: attrs.where ?? '' }) });
    return out;
  },
};
registerPlugin(pageListPlugin);
