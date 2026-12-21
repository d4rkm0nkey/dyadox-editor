// The content of the link window (editors/linkWindow.ts), loaded on first use: the target with "Open", "Change" and
// "Remove", or a field with a page search.
import type { EditorView } from '@codemirror/view';
import { removeLink, setLinkTarget, type LinkAt } from './visualFormat';
import { close, dropEmpty, linkOpener, openLinkWindow } from './linkWindow';
import { state as store } from '../core/store';
import { rawFor } from '../core/linkCheck';
import { dirname, resolveLink, stem } from '../core/paths';
import { t } from '../core/i18n';
import { iconEl } from '../ui/iconDom';

/** Fills the window: the target with its buttons, or (`edit`) the search field. */
export function fill(view: EditorView, dom: HTMLElement, file: string, current: () => LinkAt, edit: boolean) {
  if (edit) editView(view, dom, file, current);
  else showView(view, dom, file, current);
}

function button(icon: string, label: string, run: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.append(iconEl(icon, 15), label);
  b.onmousedown = (e) => e.preventDefault();
  b.onclick = (e) => { e.preventDefault(); run(); };
  return b;
}

/** Pages and files whose name or folder contains the query, as link targets from `file`. */
function candidates(file: string, query: string): { label: string; detail: string; href: string }[] {
  const q = query.trim().toLowerCase();
  if (/^[a-z][a-z0-9+.-]*:/i.test(q)) return [];
  return store.files
    .filter((f) => f.type === 'file' && f.path !== file && !f.path.endsWith('/layout.json') && (!q || f.path.toLowerCase().includes(q)))
    .sort((a, b) => Number(!a.path.endsWith('.md')) - Number(!b.path.endsWith('.md')) || a.path.localeCompare(b.path))
    .slice(0, 8)
    .map((f) => ({ label: stem(f.path), detail: dirname(f.path), href: rawFor(file, f.path) }));
}

function showView(view: EditorView, dom: HTMLElement, file: string, current: () => LinkAt) {
  const link = current();
  const target = document.createElement('span');
  target.className = 'target';
  const resolved = /^[a-z][a-z0-9+.-]*:/i.test(link.href) ? null : resolveLink(file, link.href.split('#')[0] || file);
  target.textContent = resolved ?? link.href;
  target.title = link.href;
  dom.append(iconEl('link', 15), target,
    button('arrow-up-right', t('editor.linkOpen'), () => { close(view); view.state.facet(linkOpener)(current().href); }),
    button('pencil', t('editor.linkChange'), () => view.dispatch({ effects: openLinkWindow.of({ pos: current().text.from, edit: true }) })),
    button('trash', t('editor.linkRemove'), () => { view.dispatch(removeLink(view.state, current())); close(view); view.focus(); }));
}

function editView(view: EditorView, dom: HTMLElement, file: string, current: () => LinkAt) {
  dom.classList.add('edit');
  const input = document.createElement('input');
  input.type = 'text';
  input.value = current().href;
  input.placeholder = t('editor.linkSearch');
  input.setAttribute('aria-label', t('editor.linkSearch'));
  const list = document.createElement('div');
  list.className = 'results';
  list.setAttribute('role', 'listbox');
  let items: { label: string; detail: string; href: string }[] = [];
  let index = 0;
  const apply = (href: string) => {
    if (!href.trim()) return;
    view.dispatch({ ...setLinkTarget(current(), href), effects: openLinkWindow.of(null) });
    view.focus();
  };
  const draw = () => {
    items = candidates(file, input.value);
    index = Math.min(index, Math.max(0, items.length - 1));
    list.replaceChildren(...items.map((it, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(i === index));
      const name = document.createElement('span');
      name.textContent = it.label;
      const where = document.createElement('small');
      where.textContent = it.detail;
      b.append(name, where);
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => apply(it.href);
      return b;
    }));
  };
  input.oninput = () => { index = 0; draw(); };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      index = (index + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % Math.max(1, items.length);
      draw();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // A typed address or path wins over the list once it differs from the current target
      apply(items.length && input.value !== current().href && !/^[a-z][a-z0-9+.-]*:|\//i.test(input.value) ? items[index].href : input.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      dropEmpty(view);
      close(view);
      view.focus();
    }
  };
  dom.append(input, list);
  draw();
}
