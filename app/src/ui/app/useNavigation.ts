import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { state, hasFile, getCached, getText, createFile, noticeNeedsFolder } from '../../core/store';
import { nav, openFile, pushViz, pushPlugin, pushMermaid, popTo } from '../nav';
import { START_FILE } from '../../core/start';
import { stem } from '../../core/paths';
import { outsideSingle, single } from '../../core/single';
import { suggestTargets } from '../../core/linkCheck';
import { showCodeFile } from '../../plugins/codeFile';
import type { OpenRequest } from '../../core/render';
import { openSection } from '../linkFix';
import { whenFocusLost } from '../regions';
import { t } from '../../core/i18n';

/**
 * Where the app goes: the address (#/path) opens its page, also with the browser's back and forward; `sd-open` events
 * open diagrams and files; links in rendered content (also in shadow DOM) open their target. An address without a
 * file shows the missing view instead of the editor (nav.missing), which offers to create the page.
 *
 * `start()` follows the address and begins listening; call it once the files are loaded.
 */
export function useNavigation() {
  function routeFromHash() {
    const p = decodeURI(location.hash.replace(/^#\/?/, ''));
    nav.missing = null;
    // One file: every other address leads back to it
    const only = single.value?.path;
    if (only && hasFile(only) && p !== only && !p.startsWith(only + '#')) { openFile(only); return; }
    // #/path#anchor opens a section (a hit of a search); a file name with # in it still wins
    const cut = p.lastIndexOf('#');
    if (p && hasFile(p)) openFile(p);
    else if (cut > 0 && hasFile(p.slice(0, cut))) void getText(p.slice(0, cut)).then(() => openSection(p.slice(0, cut), p.slice(cut + 1)));
    else if (p) { popTo(-1); nav.missing = { file: p, deleted: false }; }
    else if (hasFile(START_FILE)) openFile(START_FILE);
  }

  function onOpen(e: Event) {
    const req = (e as CustomEvent<OpenRequest>).detail;
    // A view next to the only file is shown, but only the folder can be edited
    if (outsideSingle(req.file)) { noticeNeedsFolder(); return; }
    if (req.kind === 'viz') pushViz(req.file);
    else if (req.kind === 'plugin') pushPlugin(req.file, req.start);
    else if (req.kind === 'mermaid') pushMermaid(req.file, req.start);
    else openFile(req.file);
  }

  function onClick(e: MouseEvent) {
    const a = e.composedPath().find((x) => x instanceof HTMLAnchorElement && (x.dataset.sdLink || x.dataset.sdCode)) as HTMLAnchorElement | undefined;
    if (!a) return;
    e.preventDefault();
    if (a.dataset.sdCode && outsideSingle(a.dataset.sdCode)) { noticeNeedsFolder(); return; }
    if (a.dataset.sdCode) { void showCodeFile(a.dataset.sdCode, a.dataset.sdLines); return; }
    const target = a.dataset.sdLink!;
    if (outsideSingle(target)) noticeNeedsFolder();
    else if (hasFile(target)) openSection(target, a.dataset.sdAnchor);
    else state.error = t('ui.linkTargetNotFound', { target });
  }

  let started = false;
  function start() {
    routeFromHash();
    if (started) return;
    started = true;
    window.addEventListener('sd-open', onOpen);
    window.addEventListener('popstate', routeFromHash);
    window.addEventListener('click', onClick, true);
  }
  onBeforeUnmount(() => {
    window.removeEventListener('sd-open', onOpen);
    window.removeEventListener('popstate', routeFromHash);
    window.removeEventListener('click', onClick, true);
  });

  // --- The missing view ------------------------------------------------------------------------
  /** Up to three existing pages with a similar address. */
  const missingSimilar = computed(() => (nav.missing ? suggestTargets(nav.missing.file, state.files.filter((f) => f.type === 'file').map((f) => f.path)).slice(0, 3) : []));
  /** Creates the missing page; deleted outside: again with the last text the editor had (the watch below opens it). */
  async function createMissing() {
    const { file, deleted } = nav.missing!;
    await createFile(file, (deleted && getCached(file)) || `# ${stem(file)}\n\n`);
  }
  // The missing file exists (again): created here or from outside (git checkout back and forth)
  watch(() => nav.missing && hasFile(nav.missing.file), (back) => { if (back) openFile(nav.missing!.file); });
  /** Template ref of the missing view: its first action takes the focus (create the page, else a link). */
  const missingView = ref<HTMLElement>();
  watch(() => nav.missing, (m) => m && whenFocusLost(() => (missingView.value?.querySelector<HTMLElement>('.actions button') ?? missingView.value?.querySelector<HTMLElement>('a[href]'))?.focus()));

  return { start, missingView, missingSimilar, createMissing };
}
