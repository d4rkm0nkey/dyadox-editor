// Find in the page (Ctrl+F) for every text editor (cm.ts). Matching, highlighting, jumping and replacing are those of
// @codemirror/search; only the bar is our own. Its counter covers the whole document, also the lines CodeMirror does
// not draw, which the browser's own search cannot see. Read mode only finds: the replace row is hidden there.
// Literal as in the search across pages: without a regular expression \n is a backslash and an n, not a line break.
import { single } from '../core/single';
import { h, render, type Component } from 'vue';
import { EditorView, type Command, type Panel } from '@codemirror/view';
import type { EditorState, Extension } from '@codemirror/state';
import { search, SearchQuery, getSearchQuery, setSearchQuery, openSearchPanel, closeSearchPanel, findNext, findPrevious, replaceNext, replaceAll } from '@codemirror/search';
import { ChevronUp, ChevronDown, X } from 'lucide-vue-next';
import { bindCommand, runCommand } from '../core/commands';
import { t } from '../core/i18n';

/** Counting stops after this many hits, so a frequent word in a long page stays fast. */
export const MAX_COUNT = 1000;

/** Hits of `query` (at most `max + 1`) and which of them is selected (1-based, 0: none). */
export function matchCount(state: EditorState, query: SearchQuery, max = MAX_COUNT): { n: number; current: number } {
  let n = 0, current = 0;
  if (!query.valid) return { n, current };
  const { from, to } = state.selection.main;
  const cursor = query.getCursor(state);
  for (let m = cursor.next(); !m.done && n <= max; m = cursor.next()) {
    n++;
    if (m.value.from === from && m.value.to === to) current = n;
  }
  return { n, current };
}

type Option = 'caseSensitive' | 'wholeWord' | 'regexp';

const scrollTo = (range: { from: number; to: number }) => EditorView.scrollIntoView(range.from, { y: 'center' });

/** Diagrams between the old and the new place are drawn only on the way and then grow: scroll again after layout. */
function jump(view: EditorView, cmd: Command) {
  if (!cmd(view)) return;
  const at = view.state.selection.main;
  const again = () => { if (view.state.selection.main.eq(at)) view.dispatch({ effects: scrollTo(at) }); };
  requestAnimationFrame(again);
  setTimeout(again, 350);
}

function findBar(view: EditorView): Panel {
  const query = () => getSearchQuery(view.state);
  const set = (spec: Partial<Record<Option, boolean>> & { search?: string; replace?: string }) =>
    view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ ...query(), ...spec })) });

  const input = (label: string) => {
    const i = document.createElement('input');
    i.placeholder = label;
    i.ariaLabel = label;
    i.spellcheck = false;
    return i;
  };
  const button = (cls: string, label: string, content: string | Component, run: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.title = label;
    if (typeof content === 'string') b.textContent = content;
    else { b.ariaLabel = label; render(h(content, { size: 15, 'stroke-width': 1.75, 'aria-hidden': 'true' }), b); }
    b.onclick = run;
    return b;
  };
  const row = (...children: HTMLElement[]) => {
    const r = document.createElement('div');
    r.className = 'sd-find-row';
    r.append(...children);
    return r;
  };

  const find = input(t('editor.findPlaceholder'));
  find.setAttribute('main-field', 'true');   // @codemirror/search focuses this field on Ctrl+F
  find.oninput = () => set({ search: find.value });
  const options: [HTMLButtonElement, Option][] = [
    [button('sd-find-opt', t('ui.replaceCase'), 'Aa', () => set({ caseSensitive: !query().caseSensitive })), 'caseSensitive'],
    [button('sd-find-opt', t('ui.replaceWholeWord'), 'ab', () => set({ wholeWord: !query().wholeWord })), 'wholeWord'],
    [button('sd-find-opt', t('ui.replaceRegex'), '.*', () => set({ regexp: !query().regexp })), 'regexp'],
  ];
  const count = document.createElement('span');
  count.className = 'sd-find-count';
  count.ariaLive = 'polite';
  const replace = input(t('ui.replaceWithPlaceholder'));
  replace.oninput = () => set({ replace: replace.value });
  const replaceRow = row(replace,
    button('sd-find-text', t('ui.replaceButton'), t('ui.replaceButton'), () => replaceNext(view)),
    button('sd-find-text', t('ui.replaceAllButton'), t('ui.replaceAllButton'), () => replaceAll(view)));

  const dom = document.createElement('div');
  dom.className = 'sd-find';
  dom.role = 'search';
  dom.ariaLabel = t('editor.findPlaceholder');
  dom.append(
    row(find, ...options.map(([b]) => b), count,
      button('sd-find-icon', t('editor.findPrev'), ChevronUp, () => jump(view, findPrevious)),
      button('sd-find-icon', t('editor.findNext'), ChevronDown, () => jump(view, findNext)),
      button('sd-find-icon', t('ui.closeEsc'), X, () => closeSearchPanel(view))),
    replaceRow,
    // One file (core/single.ts): there are no other pages to search
    ...(single.value ? [] : [button('sd-find-link', t('editor.findAllPages'), t('editor.findAllPages'), () => {
      const { search, caseSensitive, wholeWord, regexp } = query();
      runCommand('app.searchReplace', { find: search, caseSensitive, wholeWord, regex: regexp });
    })]),
  );
  dom.onkeydown = (e) => {
    if (e.key === 'Escape') closeSearchPanel(view);
    else if (e.key === 'Enter' && e.target === find) jump(view, e.shiftKey ? findPrevious : findNext);
    else if (e.key === 'Enter' && e.target === replace) ((e.ctrlKey || e.metaKey) ? replaceAll : replaceNext)(view);
    else return;
    // Esc must not also go up one level in the app
    e.preventDefault();
    e.stopPropagation();
  };

  const sync = (state: EditorState) => {
    const q = getSearchQuery(state);
    if (find.value !== q.search) find.value = q.search;
    if (replace.value !== q.replace) replace.value = q.replace;
    for (const [b, key] of options) b.ariaPressed = String(q[key]);
    find.classList.toggle('sd-find-bad', !!q.search && !q.valid);
    const { n, current } = matchCount(state, q);
    count.textContent = !q.valid ? '' : !n ? t('ui.replaceNoHits') : n > MAX_COUNT ? t('editor.findMany', { n: MAX_COUNT })
      : current ? t('editor.findCount', { i: current, n }) : t('ui.replaceHits', { n });
    replaceRow.hidden = !state.facet(EditorView.editable) || state.readOnly;
  };
  sync(view.state);
  return {
    dom,
    top: true,
    mount() { find.select(); },
    update(u) { if (u.transactions.length) sync(u.state); },
  };
}

const theme = EditorView.theme({
  // The bar floats over the top right corner of the text like the command palette, instead of pushing the text down
  '.cm-panels.cm-panels-top': { position: 'absolute', top: '0', left: 'auto', right: '0', zIndex: '20', width: 'min(544px, 100%)', backgroundColor: 'transparent', borderBottom: 'none', color: 'var(--ui-text)', pointerEvents: 'none' },
  '.sd-find': { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '6px', margin: '8px 12px', padding: '8px', pointerEvents: 'auto',
    fontFamily: 'var(--ui-font)', fontSize: '13px', background: 'var(--ui-raised)', borderRadius: 'var(--ui-r-l)', boxShadow: 'var(--ui-shadow-2)' },
  '.sd-find-row': { display: 'flex', alignItems: 'center', gap: '2px', alignSelf: 'stretch' },
  '.sd-find-row[hidden]': { display: 'none' },
  '.sd-find input': { flex: '1', minWidth: '0', padding: '4px 8px', fontSize: '13px', marginRight: '4px' },
  '.sd-find input.sd-find-bad': { borderColor: 'var(--ui-danger)' },
  '.sd-find button': { border: '1px solid transparent', background: 'none', color: 'var(--ui-muted)', cursor: 'pointer', borderRadius: 'var(--ui-r-s)', flex: 'none' },
  '.sd-find button:hover': { background: 'var(--ui-hover)', color: 'var(--ui-text)' },
  '.sd-find-opt': { padding: '2px 5px', fontSize: '12px', fontFamily: 'var(--ui-font-mono)' },
  '.sd-find-opt[aria-pressed=true]': { background: 'var(--ui-well)', color: 'var(--ui-text)', borderColor: 'transparent', fontWeight: '600' },
  '.sd-find-icon': { display: 'inline-grid', placeItems: 'center', width: '26px', height: '26px', padding: '0' },
  '.sd-find-text': { padding: '3px 8px', fontSize: '13px' },
  '.sd-find-count': { minWidth: '72px', padding: '0 6px', textAlign: 'right', color: 'var(--ui-muted)', fontSize: '12px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  '.sd-find .sd-find-link': { color: 'var(--ui-accent)', fontSize: '12px', padding: '0 4px' },
  '.cm-searchMatch': { backgroundColor: 'var(--ui-badge, #fff3c4)', borderRadius: '2px' },
  '.cm-searchMatch-selected, .cm-searchMatch-selected *': { backgroundColor: 'color-mix(in srgb, var(--ui-warn, #b45309) 45%, transparent)' },
});

/** The find in the page for an editor. */
export function findInPage(): Extension {
  return [search({ literal: true, createPanel: findBar, scrollToMatch: scrollTo }), theme];
}

/** The editor with the focus, otherwise the one of the open page. */
function targetView(): EditorView | null {
  const el = document.activeElement?.closest('.cm-editor') ?? document.querySelector('[data-editor-root] .cm-editor');
  return el instanceof HTMLElement ? EditorView.findFromDOM(el) : null;
}

// Without a text editor Ctrl+F stays with the browser
bindCommand('editor.find', () => {
  const view = targetView();
  if (!view) return;
  openSearchPanel(view);
  view.dom.querySelector<HTMLInputElement>('[main-field]')?.select();
}, () => !!targetView());
