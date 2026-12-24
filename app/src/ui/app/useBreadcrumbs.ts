import { computed, onBeforeUnmount } from 'vue';
import { state, hasFile } from '../../core/store';
import { nav, openFile, popTo, pageNameOf } from '../nav';
import { tip } from '../../core/commands';
import { START_FILE, START_TITLE, isStart } from '../../core/start';
import { dirname, basename, pageOfDir } from '../../core/paths';
import { setRevealKey } from '../treeContext';
import { registerFocuser, focusRegion, keepFocusInEditor } from '../regions';
import { t } from '../../core/i18n';

/** An entry of the path above the open file: a page, or a folder without a page of its own (shown in the tree). */
export interface Ancestor { label: string; file?: string; folder?: string; title: string }

/** Parent page of the open page (a/b/c.md → a/b.md → a.md → README.md). */
export function parentPage(): string | undefined {
  const cur = nav.stack[0] && 'file' in nav.stack[0] ? nav.stack[0].file : '';
  if (!cur || isStart(cur)) return undefined;
  let d = dirname(cur);
  while (d) {
    const page = pageOfDir(d, hasFile);
    if (page) return page;
    d = dirname(d);
  }
  return hasFile(START_FILE) ? START_FILE : undefined;
}

/**
 * The breadcrumbs: the path above the open file (Start › Processes › Returns), then the editor stack (page › diagram).
 * One tab stop (the current level), arrows left and right, Home and End inside. `showTree` makes the hidden tree
 * visible before a folder is shown in it.
 */
export function useBreadcrumbs(o: { showTree: () => Promise<void> }) {
  onBeforeUnmount(registerFocuser('crumbs', () => {
    const b = document.querySelector<HTMLElement>('.crumbs .crumb.cur');
    b?.focus();
    return !!b;
  }));

  function onCrumbKey(e: KeyboardEvent) {
    const list = [...document.querySelectorAll<HTMLElement>('.crumbs .crumb')];
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    const to = e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : -2;
    if (to === -2) return;
    e.preventDefault();
    list[Math.max(0, Math.min(list.length - 1, to))].focus();
  }

  const trail = computed<Ancestor[]>(() => {
    void state.files;
    const b = nav.stack[0];
    if (!b || !('file' in b) || isStart(b.file)) return [];
    const out: Ancestor[] = [];
    const parent = parentPage();
    for (let d = dirname(b.file); d; d = dirname(d)) {
      const page = pageOfDir(d, hasFile);
      out.unshift(page
        ? { label: pageNameOf(page).label, file: page, title: page === parent ? tip('nav.parent', t('ui.crumbParent')) : t('ui.crumbOpenPage') }
        : { label: basename(d), folder: d + '/', title: t('ui.crumbShowFolder') });
    }
    if (hasFile(START_FILE)) out.unshift({ label: START_TITLE, file: START_FILE, title: tip('app.home', t('ui.crumbHome')) });
    return out;
  });

  /** A level of the editor stack: back to it. */
  function goCrumb(i: number) {
    popTo(i);
    keepFocusInEditor();
  }
  async function goAncestor(a: Ancestor) {
    if (a.file) { await openFile(a.file); keepFocusInEditor(); return; }
    setRevealKey(a.folder!);
    await o.showTree();
    focusRegion('tree');
  }
  /** Tooltip of a level of the stack (none for the current one). */
  function crumbTitle(i: number): string | undefined {
    if (i === nav.stack.length - 1) return undefined;
    return i === nav.stack.length - 2 ? tip('nav.back', t('ui.crumbBack')) : t('ui.crumbBackTo');
  }

  return { trail, onCrumbKey, goCrumb, goAncestor, crumbTitle };
}
