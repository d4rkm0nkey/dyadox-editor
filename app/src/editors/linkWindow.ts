// The link window of the visual mode (docs/30-editor-ohne-markdown.md): a link shows only its text. A click on it opens a
// small window with the target as a path in the space, "Open", "Change" and "Remove". "Change", and a new link, give a
// linkWindowField with a page search; a URL can be typed there too. The link text is edited in the page itself.
import { EditorView, keymap, showTooltip, ViewPlugin, type Tooltip, type ViewUpdate } from '@codemirror/view';
import { Facet, Prec, StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { linkAt, makeLink, removeLink } from './visualFormat';
import { t, translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';

interface Open { pos: number; edit: boolean }

/** Opens the window for the link at `pos` (a position in its text), or closes it with null. */
export const openLinkWindow = StateEffect.define<Open | null>();

export const linkWindowField = StateField.define<Open | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(openLinkWindow)) return e.value;
    if (!v) return v;
    const pos = tr.changes.mapPos(v.pos);
    const link = linkAt(tr.state, pos);
    const head = tr.state.selection.main.head;
    if (!link || (tr.selection && (head < link.from || head > link.to))) return null;
    return pos === v.pos ? v : { ...v, pos };
  },
  provide: (f) => showTooltip.compute([f], (s) => windowFor(s, s.field(f))),
});

export const close = (view: EditorView) => view.dispatch({ effects: openLinkWindow.of(null) });

// The content of the window is a module of its own, not needed to open the editor (tests/size.test.ts)
type ViewModule = typeof import('./linkWindowView');
let viewModule: ViewModule | null = null;
const loadView = () => import('./linkWindowView').then((m) => (viewModule = m));
const preload = ViewPlugin.define(() => {
  if (!viewModule) setTimeout(() => void loadView(), 1000);
  return {};
});

function windowFor(state: EditorState, open: Open | null): Tooltip | null {
  const link = open && linkAt(state, open.pos);
  if (!open || !link) return null;
  return {
    pos: link.from,
    above: false,
    strictSide: false,
    arrow: false,
    create: (view) => {
      const dom = document.createElement('div');
      dom.className = 'cm-sd-linkwin';
      dom.setAttribute('role', 'dialog');
      dom.setAttribute('aria-label', t('editor.linkWindow'));
      const current = () => linkAt(view.state, view.state.field(linkWindowField)?.pos ?? link.text.from) ?? link;
      const fill = (m: ViewModule) => m.fill(view, dom, view.state.facet(linkFile), current, open.edit || !link.href);
      // Normally loaded already (preload above); then the window is complete at once and typing lands in its field
      const ready = !!viewModule;
      if (viewModule) fill(viewModule);
      const focus = () => { const input = dom.querySelector<HTMLInputElement>('input'); input?.focus(); input?.select(); };
      return {
        dom,
        // The old target is selected: typing replaces it, the arrow keys keep it
        mount: () => (ready ? focus() : void loadView().then((m) => { fill(m); focus(); })),
      };
    },
  };
}

/** A link still without a target goes again when its window closes, its text stays. */
export function dropEmpty(view: EditorView) {
  const pos = view.state.field(linkWindowField)?.pos;
  const link = pos === undefined ? null : linkAt(view.state, pos);
  if (link && !link.href) view.dispatch(removeLink(view.state, link));
}

/** The file the links are relative to, and how one opens. */
const linkFile = Facet.define<string, string>({ combine: (v) => v[0] ?? '' });
export const linkOpener = Facet.define<(href: string) => void, (href: string) => void>({ combine: (v) => v[0] ?? (() => {}) });

/** Makes a link of the selection (or the word at the cursor), or opens the window of the link at the cursor to change it. */
export function editLink(view: EditorView) {
  const { state } = view;
  const at = linkAt(state, state.selection.main.head);
  if (at) {
    view.dispatch({ effects: openLinkWindow.of({ pos: at.text.from, edit: true }) });
    return;
  }
  const made = makeLink(state, translate(docLang(), 'editor.docLinkText'));
  view.dispatch(made.spec);
  view.dispatch({ effects: openLinkWindow.of({ pos: made.at + 1, edit: true }) });
}

const theme = EditorView.baseTheme({
  // The window is the CodeMirror tooltip itself: .cm-tooltip in the selector, so its own colours and border give way
  '.cm-tooltip.cm-sd-linkwin': { border: 'none', display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 4px 4px 10px', background: 'var(--ui-raised)', color: 'var(--ui-text)',
    borderRadius: 'var(--ui-r-l)', boxShadow: 'var(--ui-shadow-2)', font: '13px var(--ui-font)', marginTop: '6px', maxWidth: 'min(560px, 90vw)' },
  '.cm-sd-linkwin .target': { flex: '1', minWidth: '0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--ui-muted)', margin: '0 6px' },
  '.cm-sd-linkwin button': { display: 'inline-flex', alignItems: 'center', gap: '5px', height: '28px', padding: '0 8px', border: '0', background: 'transparent',
    color: 'var(--ui-text)', borderRadius: 'var(--ui-r-m)', cursor: 'pointer', font: 'inherit', whiteSpace: 'nowrap' },
  '.cm-sd-linkwin button:hover': { background: 'var(--ui-hover)' },
  '.cm-sd-linkwin.edit': { flexDirection: 'column', alignItems: 'stretch', padding: '6px', width: '360px' },
  '.cm-sd-linkwin input': { height: '30px', padding: '0 8px', border: '1px solid var(--ui-border-strong)', borderRadius: 'var(--ui-r-m)', background: 'var(--ui-bg)',
    color: 'var(--ui-text)', font: 'inherit', outline: 'none' },
  '.cm-sd-linkwin input:focus': { borderColor: 'var(--ui-accent)' },
  '.cm-sd-linkwin .results': { display: 'flex', flexDirection: 'column', marginTop: '4px' },
  '.cm-sd-linkwin .results button': { justifyContent: 'space-between', height: 'auto', minHeight: '28px' },
  '.cm-sd-linkwin .results button[aria-selected="true"]': { background: 'var(--ui-active)' },
  '.cm-sd-linkwin .results small': { color: 'var(--ui-muted)', marginLeft: '12px' },
});

/** Closes a window of a link without target when the cursor leaves it, and removes that link. */
const cleanup = ViewPlugin.fromClass(class {
  update(u: ViewUpdate) {
    const was = u.startState.field(linkWindowField), now = u.state.field(linkWindowField);
    if (!was || now || u.transactions.some((tr) => tr.effects.some((e) => e.is(openLinkWindow)))) return;
    const link = linkAt(u.startState, was.pos);
    if (!link || link.href) return;
    const mapped = u.changes.mapPos(was.pos);
    queueMicrotask(() => {
      const still = linkAt(u.view.state, mapped);
      if (still && !still.href) u.view.dispatch(removeLink(u.view.state, still));
    });
  }
});

/** The link window for the page `file`; `onOpen` opens a target as the page does. */
export function linkWindow(file: string, onOpen: (href: string) => void): Extension {
  return [
    linkFile.of(file),
    linkOpener.of(onOpen),
    linkWindowField,
    cleanup,
    preload,
    theme,
    Prec.high(keymap.of([{ key: 'Escape', run: (view) => (view.state.field(linkWindowField) ? (dropEmpty(view), close(view), true) : false) }])),
    EditorView.domEventHandlers({
      click(e, view) {
        if (e.ctrlKey || e.metaKey || e.button !== 0) return false;
        const el = (e.target as HTMLElement).closest('.cm-lp-link');
        if (!el) return false;
        const link = linkAt(view.state, view.posAtDOM(el) + 1);
        if (!link) return false;
        view.dispatch({ effects: openLinkWindow.of({ pos: link.text.from, edit: false }) });
        return false;
      },
    }),
  ];
}
