<script setup lang="ts">
import { isTrusted } from '../core/trust';
import { setTrusted } from '../core/trustPrefs';
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { state, loadFiles, loadAllTexts, connectEvents, hasFile, getText, getCached, subscribe, flushAll, brokenLinks, undo, redo, createFile } from '../core/store';
import { nav, top, openFile, hashOf, pushViz, pushPlugin, popTo, backIndex, hasMoreThanDiagram, entryLabel, entryFile, validateStack, pageNameOf } from './nav';
import { useCommands, runCommand, canRun, installKeyDispatcher, openPalette, openShortcuts, openSettings, setLayout, setPreset, setVim, setVimDeleteToClipboard, vimSettings, setTips, setTipSink, tips, ui, tip, bindingsOf } from '../core/commands';
import { setRevealKey } from './treeContext';
import JumpOverlay from './JumpOverlay.vue';
import { dirname, basename, ext, stem } from '../core/paths';
import { START_FILE, START_TITLE, isStart, pageTitle } from '../core/start';
import { suggestTargets } from '../core/linkCheck';
import { buildTree } from '../core/tree';
import CmdButton from './CmdButton.vue';
import { askPrint } from './print';
import Kbd from './Kbd.vue';
import Icon from './Icon.vue';
import StatusDot from './StatusDot.vue';
import CommandPalette from './CommandPalette.vue';
import ShortcutsOverlay from './ShortcutsOverlay.vue';
import SettingsDialog from './SettingsDialog.vue';
import HintBar from './HintBar.vue';
import { registerFocuser, focusRegion, cycleRegion, canFocusRegion, currentRegion } from './regions';
import type { OpenRequest } from '../core/render';
import FileTree from './FileTree.vue';
import DialogHost from './DialogHost.vue';
import TemplateDialog from './TemplateDialog.vue';
import NodeDialog from './NodeDialog.vue';
import MarkdownEditor from '../editors/MarkdownEditor.vue';
import HtmlEditor from '../editors/HtmlEditor.vue';
import GraphEditor from '../editors/GraphEditor.vue';
import BoardEditor from '../editors/BoardEditor.vue';
import PropsEditor from '../editors/PropsEditor.vue';
import TimelineEditor from '../editors/TimelineEditor.vue';
import FileView from '../editors/FileView.vue';
import { pluginFor } from '../core/registry';
import { showCodeFile } from '../plugins/codeFile';
import { loadComponents, isSpecFile } from '../core/components';
import PluginWorkshop from '../editors/PluginWorkshop.vue';
import ChatPanel from './ChatPanel.vue';
import SearchReplacePanel from './SearchReplacePanel.vue';
import { replacePanel, openReplacePanel } from './searchJump';
import type { FindOptions } from '../core/search';
import BrokenLinksPanel from './BrokenLinksPanel.vue';
import { linkPanel, toggleLinkPanel, offer, acceptOffer, dismissOffer, problemText, openSection } from './linkFix';
import { installLinkWatch } from './linkWatch';
import { warmUp } from '../core/liveSearch';
import { getPref, setPref } from '../core/prefs';
import { getSetting, setSetting } from '../core/settings';
import { t } from '../core/i18n';

/** Saves the UI language and reloads the window: texts are resolved once at load time (see core/i18n). */
function setUiLanguage(lang: 'auto' | 'en' | 'de') {
  setSetting('ui.language', lang);
}
const chatOpen = ref(getPref('state', 'chat.open', false));
function setChat(open: boolean) {
  chatOpen.value = open;
  setPref('state', 'chat.open', open);
  if (!open) focusRegion('editor');
}

const ready = ref(false);
const current = computed(() => top());

// Diagram editor of a viz file that holds more than the diagram: the way to the file editor (one level up)
const fileLevel = computed(() => {
  void state.version;
  const e = current.value;
  if (e?.kind !== 'plugin') return -1;
  const i = nav.stack.findIndex((x) => x.kind === 'viz' && x.file === e.ref.file);
  return i >= 0 && hasMoreThanDiagram(getCached(e.ref.file) ?? '') ? i : -1;
});

// Narrow screens (phones): the sidebar becomes a drawer over the page, opened from the bar
const narrowQuery = window.matchMedia('(max-width: 760px)');
const narrow = ref(narrowQuery.matches);
const sideOpen = ref(false);
const onNarrowChange = (e: MediaQueryListEvent) => { narrow.value = e.matches; if (!e.matches) sideOpen.value = false; };
narrowQuery.addEventListener('change', onNarrowChange);
onBeforeUnmount(() => narrowQuery.removeEventListener('change', onNarrowChange));
// Opening a page closes the drawer, so the page is visible right away
watch(() => current.value?.id, () => { sideOpen.value = false; });
// So does opening a side panel, which would otherwise open below the scrim. Closing it shows the page again
// (hidden behind the panel on phones), which then takes the focus.
watch(() => [chatOpen.value, linkPanel.open, replacePanel.open, replacePanel.seq], () => {
  if (chatOpen.value || linkPanel.open || replacePanel.open) sideOpen.value = false;
  else keepFocusInEditor();
});
function closeSide() {
  sideOpen.value = false;
  document.querySelector<HTMLElement>('.menu-btn')?.focus();
}
// Wider windows: the tree can be hidden and its width dragged at its right edge (both remembered)
const TREE_W = { min: 200, def: 252, max: 420 };
const treeHidden = ref(getPref('state', 'tree.hidden', false));
const treeWidth = ref(clampTree(getPref('state', 'tree.width', TREE_W.def)));
const treeOff = computed(() => !narrow.value && treeHidden.value);
const treeShown = computed(() => (narrow.value ? sideOpen.value : !treeHidden.value));
function clampTree(w: number) { return Math.round(Math.min(TREE_W.max, Math.max(TREE_W.min, w))); }
/** Columns of the app, also for the placeholder while loading */
const frame = computed(() => ({
  class: { 'with-chat': chatOpen.value || replacePanel.open || linkPanel.open, narrow: narrow.value, 'side-open': sideOpen.value, 'tree-off': treeOff.value },
  style: { '--tree-w': treeOff.value ? '0px' : treeWidth.value + 'px' },
}));
function setTreeWidth(w: number) {
  treeWidth.value = clampTree(w);
  setPref('state', 'tree.width', treeWidth.value);
}
function toggleTree() {
  if (narrow.value) { sideOpen.value = !sideOpen.value; return; }
  treeHidden.value = !treeHidden.value;
  setPref('state', 'tree.hidden', treeHidden.value);
  if (treeHidden.value && document.activeElement?.closest('#sd-side')) focusRegion('editor');
}
/** Commands that lead into the tree show it first. */
async function showTree() {
  if (!treeOff.value) return;
  toggleTree();
  await nextTick();
}
function onGripDown(e: PointerEvent) {
  const grip = e.currentTarget as HTMLElement;
  e.preventDefault();
  const start = e.clientX - treeWidth.value;
  grip.setPointerCapture(e.pointerId);
  const move = (m: PointerEvent) => setTreeWidth(m.clientX - start);
  grip.addEventListener('pointermove', move);
  grip.addEventListener('lostpointercapture', () => grip.removeEventListener('pointermove', move), { once: true });
}
function onGripKey(e: KeyboardEvent) {
  const w = { ArrowLeft: treeWidth.value - 16, ArrowRight: treeWidth.value + 16, Home: TREE_W.min, End: TREE_W.max }[e.key];
  if (w === undefined) return;
  e.preventDefault();
  setTreeWidth(w);
}
const editorKind = computed(() => {
  const e = current.value;
  if (!e) return null;
  if (e.kind === 'plugin') return pluginFor(e.tag)?.editor ?? null;
  if (e.kind === 'file' && isSpecFile(e.file)) return 'workshop';
  return e.kind;
});
const docName = computed(() => (state.root || '').split(/[\\/]/).filter(Boolean).pop() ?? t('ui.docNameFallback'));
// Notices disappear by themselves after a while, errors stay until clicked
let noticeTimer = 0;
watch(() => state.notice, (n) => {
  clearTimeout(noticeTimer);
  // Notices with a button (e.g. "Delete") stay longer
  if (n) noticeTimer = window.setTimeout(() => { if (state.notice === n) state.notice = ''; }, state.noticeAction?.text === n ? 12000 : 6000);
});
const broken = computed(() => { void state.version; void state.files; return brokenLinks(); });

// Load the documentation's company theme (theme.css) into the page
const themeEl = document.createElement('style');
themeEl.id = 'sd-doc-theme';
document.head.appendChild(themeEl);
async function loadTheme() {
  if (hasFile('theme.css')) themeEl.textContent = await getText('theme.css');
}
subscribe('theme.css', (text) => { themeEl.textContent = text; });

function onOpen(e: Event) {
  const req = (e as CustomEvent<OpenRequest>).detail;
  if (req.kind === 'viz') pushViz(req.file);
  else if (req.kind === 'plugin') pushPlugin(req.file, req.start);
  else openFile(req.file);
}

/** Address of a file that does not exist (nav.missing): shown instead of the editor, the address stays so it can be corrected. */
const missingSimilar = computed(() => (nav.missing ? suggestTargets(nav.missing.file, state.files.filter((f) => f.type === 'file').map((f) => f.path)).slice(0, 3) : []));
/** Documentation without pages (templates and types do not count): offer the first one */
const noPages = computed(() => !buildTree().some((n) => !n.special));

function routeFromHash() {
  const p = decodeURI(location.hash.replace(/^#\/?/, ''));
  nav.missing = null;
  if (p && hasFile(p)) openFile(p);
  else if (p) { popTo(-1); nav.missing = { file: p, deleted: false }; }
  else if (hasFile(START_FILE)) openFile(START_FILE);
}
/** Deleted outside: create it again with the last text the editor had (the watch below opens it). */
async function createMissing() {
  const { file, deleted } = nav.missing!;
  await createFile(file, (deleted && getCached(file)) || `# ${stem(file)}\n\n`);
}
// The missing file exists (again): created here or from outside (git checkout back and forth)
watch(() => nav.missing && hasFile(nav.missing.file), (back) => { if (back) openFile(nav.missing!.file); });
// The view replaces the editor: its first action takes the focus (create the page, else a link)
const missingView = ref<HTMLElement>();
watch(() => nav.missing, (m) => m && whenFocusLost(() => (missingView.value?.querySelector<HTMLElement>('.actions button') ?? missingView.value?.querySelector<HTMLElement>('a[href]'))?.focus()));

// Links in rendered content (also in shadow DOM)
function onClick(e: MouseEvent) {
  const a = e.composedPath().find((x) => x instanceof HTMLAnchorElement && (x.dataset.sdLink || x.dataset.sdCode)) as HTMLAnchorElement | undefined;
  if (!a) return;
  e.preventDefault();
  if (a.dataset.sdCode) { void showCodeFile(a.dataset.sdCode, a.dataset.sdLines); return; }
  const target = a.dataset.sdLink!;
  if (hasFile(target)) openSection(target, a.dataset.sdAnchor);
  else state.error = t('ui.linkTargetNotFound', { target });
}

// App commands (definitions and shortcuts: core/commandDefs.ts)
useCommands({
  'app.quickOpen': () => openPalette(''),
  'app.commandPalette': () => openPalette('>'),
  'app.gotoHeading': { run: () => openPalette('@'), enabled: () => nav.stack[0]?.kind === 'page' },
  'app.shortcuts': () => openShortcuts(),
  'app.settings': () => openSettings(),
  'settings.theme.auto': () => setSetting('ui.theme', 'auto'),
  'settings.theme.light': () => setSetting('ui.theme', 'light'),
  'settings.theme.dark': () => setSetting('ui.theme', 'dark'),
  'settings.lineNumbers.off': () => setSetting('editor.lineNumbers', 'off'),
  'settings.lineNumbers.on': () => setSetting('editor.lineNumbers', 'on'),
  'settings.lineNumbers.relative': () => setSetting('editor.lineNumbers', 'relative'),
  'app.save': () => flushAll(),
  'viz.editFile': { run: () => { popTo(fileLevel.value); keepFocusInEditor(); }, enabled: () => fileLevel.value >= 0 },
  // In regular form fields the browser's undo stays (see forms: false in the definitions)
  'app.undo': { run: () => undo().then(validateStack), enabled: () => state.canUndo },
  'app.redo': { run: () => redo().then(validateStack), enabled: () => state.canRedo },
  // Esc: one level out. On the page itself the next level is the navigation (open page in the tree).
  'nav.back': {
    run: () => {
      // A viz file only passed through on the way to its diagram is skipped (backIndex)
      const i = backIndex();
      if (i >= 0) { popTo(i); keepFocusInEditor(); return; }
      if (!runCommand('page.reveal')) focusRegion('tree');
    },
    // With the tree hidden (writing without distraction) Esc on the page does not bring it back
    enabled: () => !nav.dialog && (backIndex() >= 0 || (nav.stack.length > 0 && !treeOff.value && currentRegion()?.dataset.region !== 'tree')),
  },
  'nav.historyBack': () => history.back(),
  'nav.historyForward': () => history.forward(),
  'app.focusTree': () => void showTree().then(() => focusRegion('tree')),
  'app.toggleTree': toggleTree,
  'app.nextRegion': () => cycleRegion(1),
  'app.prevRegion': () => cycleRegion(-1),
  'panel.leave': { run: () => focusRegion('editor'), enabled: () => canFocusRegion('editor') },
  // Esc in the source of a rendering: straight back, like on the canvas (Mod+J switches to the canvas)
  'source.leave': { run: () => runCommand('nav.back'), enabled: () => canRun('nav.back') },
  'nav.parent': { run: () => openFile(parentPage()!), enabled: () => !!parentPage() },
  'app.focusEditor': () => focusRegion('editor'),
  'app.jump': () => { ui.palette = null; ui.shortcuts = null; ui.jump = true; },
  'settings.preset.standard': () => setPreset('standard'),
  'settings.preset.vim': () => setPreset('vim'),
  'settings.vim.toggle': () => { setVim(!vimSettings.on); state.notice = vimSettings.on ? t('ui.vimOn') : t('ui.vimOff'); },
  'settings.vim.deleteClipboard': () => { setVimDeleteToClipboard(!vimSettings.deleteToClipboard); state.notice = vimSettings.deleteToClipboard ? t('ui.vimDeleteClipboardOn') : t('ui.vimDeleteClipboardOff'); },
  'settings.media.removeLocation': () => {
    const on = !getSetting('media.removeLocation');
    setSetting('media.removeLocation', on);
    state.notice = on ? t('ui.removeLocationOn') : t('ui.removeLocationOff');
  },
  'app.toggleTips': () => { setTips(!tips.on); state.notice = tips.on ? t('ui.tipsOn') : t('ui.tipsOff'); },
  'app.home': { run: () => openFile(START_FILE), enabled: () => hasFile(START_FILE) },
  'settings.layout.auto': () => setLayout('auto'),
  'settings.layout.de': () => setLayout('de'),
  'settings.layout.us': () => setLayout('us'),
  'settings.language.auto': () => void setUiLanguage('auto'),
  'settings.language.en': () => void setUiLanguage('en'),
  'settings.language.de': () => void setUiLanguage('de'),
  'ai.toggleChat': () => setChat(!chatOpen.value),
  'app.brokenLinks': () => toggleLinkPanel(true),
  'app.trust': { run: () => void setTrusted(true), enabled: () => !isTrusted() },
  'app.untrust': { run: () => void setTrusted(false), enabled: () => isTrusted() },
  'app.print': { run: () => { const e = nav.stack[0]; if (e?.kind === 'page') askPrint({ file: e.file, name: e.file }); }, enabled: () => nav.stack[0]?.kind === 'page' },
  // The find in the page (editors/find.ts) hands over its search term and options
  'app.searchReplace': (arg) => {
    const from = typeof (arg as { find?: unknown } | undefined)?.find === 'string' ? arg as { find: string } & FindOptions : null;
    openReplacePanel(from?.find ?? window.getSelection()?.toString().split('\n')[0] ?? '', from);
  },
});
let uninstallKeys: (() => void) | null = null;
setTipSink((text) => { state.notice = text; });

/** Parent page of the open page (a/b/c.md → a/b.md → a.md → README.md). */
function parentPage(): string | undefined {
  const cur = nav.stack[0] && 'file' in nav.stack[0] ? nav.stack[0].file : '';
  if (!cur || isStart(cur)) return undefined;
  let d = dirname(cur);
  while (d) {
    if (hasFile(d + '.md')) return d + '.md';
    d = dirname(d);
  }
  return hasFile(START_FILE) ? START_FILE : undefined;
}

/** After a view change: do not leave the focus nowhere, but keep it where it is (dialog, palette, side panel, the page editor that took it by itself). */
async function whenFocusLost(focus: () => void) {
  await nextTick();
  await nextTick();
  const a = document.activeElement;
  if (!a || a === document.body || !a.isConnected) focus();
}
function keepFocusInEditor() {
  return whenFocusLost(() => focusRegion('editor'));
}

// Breadcrumbs: one tab stop (the current level), arrows left/right inside
const offCrumbs = registerFocuser('crumbs', () => {
  const b = document.querySelector<HTMLElement>('.crumbs .crumb.cur');
  b?.focus();
  return !!b;
});
onBeforeUnmount(offCrumbs);
function onCrumbKey(e: KeyboardEvent) {
  const list = [...document.querySelectorAll<HTMLElement>('.crumbs .crumb')];
  const i = list.indexOf(document.activeElement as HTMLElement);
  if (i < 0) return;
  const to = e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : -2;
  if (to === -2) return;
  e.preventDefault();
  list[Math.max(0, Math.min(list.length - 1, to))].focus();
}
async function goCrumb(i: number) {
  popTo(i);
  keepFocusInEditor();
}

/** Path above the open file: Start › Processes › Returns. Folders without their own page show up in the file tree. */
interface Ancestor { label: string; file?: string; folder?: string; title: string }
const trail = computed<Ancestor[]>(() => {
  void state.files;
  const b = nav.stack[0];
  if (!b || !('file' in b) || isStart(b.file)) return [];
  const out: Ancestor[] = [];
  const parent = parentPage();
  for (let d = dirname(b.file); d; d = dirname(d)) {
    const page = d + '.md';
    out.unshift(hasFile(page)
      ? { label: pageNameOf(page).label, file: page, title: page === parent ? tip('nav.parent', t('ui.crumbParent')) : t('ui.crumbOpenPage') }
      : { label: basename(d), folder: d + '/', title: t('ui.crumbShowFolder') });
  }
  if (hasFile(START_FILE)) out.unshift({ label: START_TITLE, file: START_FILE, title: tip('app.home', t('ui.crumbHome')) });
  return out;
});
async function goAncestor(a: Ancestor) {
  if (a.file) { await openFile(a.file); keepFocusInEditor(); return; }
  setRevealKey(a.folder!);
  await showTree();
  focusRegion('tree');
}
function crumbTitle(i: number): string | undefined {
  if (i === nav.stack.length - 1) return undefined;
  return i === nav.stack.length - 2 ? tip('nav.back', t('ui.crumbBack')) : t('ui.crumbBackTo');
}

onMounted(async () => {
  await loadFiles();
  await loadAllTexts();
  await loadComponents();
  warmUp();   // build the search index in the background
  await loadTheme();
  connectEvents((p) => nav.stack.some((e) => entryFile(e) === p));
  installLinkWatch();
  ready.value = true;
  routeFromHash();
  window.addEventListener('sd-open', onOpen);
  window.addEventListener('popstate', routeFromHash);
  window.addEventListener('click', onClick, true);
  uninstallKeys = installKeyDispatcher();
  window.addEventListener('beforeunload', () => { flushAll(); });
});
onBeforeUnmount(() => {
  window.removeEventListener('sd-open', onOpen);
  window.removeEventListener('popstate', routeFromHash);
  window.removeEventListener('click', onClick, true);
  uninstallKeys?.();
});
</script>

<template>
  <div class="app" v-bind="frame" v-if="ready">
    <div v-if="narrow && sideOpen" class="scrim" aria-hidden="true" @click="closeSide" />
    <aside id="sd-side" class="side" data-region="tree" :aria-label="t('ui.sidebarLabel')" @keydown.esc="narrow && sideOpen && (closeSide(), $event.stopPropagation())">
      <div class="brand" :title="state.root">
        <span class="mark" aria-hidden="true"><svg width="18" height="12" viewBox="0 0 720 480" fill="currentColor"><rect width="336" height="72" rx="24"/><rect x="36" y="180" width="264" height="264" rx="48" fill="none" stroke="currentColor" stroke-width="72"/><path d="M468 0H696a24 24 0 0 1 24 24V48a24 24 0 0 1-24 24H468a12 12 0 0 0-12 12V192a12 12 0 0 0 12 12H648a24 24 0 0 1 24 24V252a24 24 0 0 1-24 24H468a12 12 0 0 0-12 12V396a12 12 0 0 0 12 12H696a24 24 0 0 1 24 24V456a24 24 0 0 1-24 24H468a84 84 0 0 1-84-84V84a84 84 0 0 1 84-84Z"/></svg></span>
        <span class="brand-text"><b>{{ docName }}</b><small>Dyadox</small></span>
      </div>
      <button class="search" :title="tip('app.quickOpen')" @click="openPalette('')">
        <Icon name="search" :size="15" />
        <span class="search-label">{{ t('common.search') }}</span>
        <Kbd cmd="app.quickOpen" class="search-key" />
      </button>
      <FileTree />
      <button v-if="broken.length" class="broken" :class="{ on: linkPanel.open }" :title="broken.slice(0, 30).map((b) => `${b.from} → ${b.raw}: ${problemText(b)}`).join('\n') + '\n\n' + t('ui.brokenLinksClickHint')" @click="toggleLinkPanel()">
        <Icon name="warn" :size="15" />
        {{ t('ui.brokenLinks', { n: broken.length }) }}
      </button>
      <div v-if="!narrow" class="grip" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="sd-side" :aria-label="t('ui.sidebarWidth')"
        :aria-valuenow="treeWidth" :aria-valuemin="TREE_W.min" :aria-valuemax="TREE_W.max" @pointerdown="onGripDown" @keydown="onGripKey" />
    </aside>
    <main class="main">
      <nav class="crumbs" data-region="crumbs" :aria-label="t('ui.crumbsLabel')" @keydown="onCrumbKey">
        <CmdButton cmd="app.toggleTree" class="icon-btn menu-btn" :class="{ on: narrow && sideOpen }" aria-controls="sd-side" :aria-expanded="treeShown"
          :label="treeShown ? t('ui.sidebarClose') : t('ui.sidebarOpen')"><Icon name="panel-left" /></CmdButton>
        <div class="trail">
          <template v-for="a in trail" :key="a.file ?? a.folder">
            <button class="crumb anc" :class="{ folder: !!a.folder }" tabindex="-1" :title="a.title" @click="goAncestor(a)">{{ a.label }}</button>
            <span class="sep">/</span>
          </template>
          <template v-for="(e, i) in nav.stack" :key="e.id">
            <span v-if="i > 0" class="sep">/</span>
            <button class="crumb" :class="{ cur: i === nav.stack.length - 1 }" :tabindex="i === nav.stack.length - 1 ? 0 : -1"
              :title="crumbTitle(i) ?? (e.kind === 'page' ? e.file : undefined)" :aria-current="i === nav.stack.length - 1 ? 'location' : undefined" @click="goCrumb(i)"><StatusDot
                v-if="e.kind === 'page' && pageNameOf(e.file).status" :status="pageNameOf(e.file).status!" /> {{ entryLabel(e) }}</button>
          </template>
        </div>
        <span class="spacer" />
        <span class="save" :class="{ busy: state.saving > 0 }" role="status">{{ state.saving > 0 ? t('ui.saving') : t('ui.saved') }}</span>
        <CmdButton cmd="app.undo" class="icon-btn phone-moved"><Icon name="undo" /></CmdButton>
        <CmdButton cmd="app.redo" class="icon-btn phone-moved"><Icon name="redo" /></CmdButton>
        <div id="sd-bar-tools" class="bar-tools" />
        <div class="app-tools">
          <CmdButton cmd="app.shortcuts" class="icon-btn shortcuts-btn" :label="t('ui.shortcutsButton')"><Icon name="keyboard" /></CmdButton>
          <CmdButton cmd="app.settings" class="icon-btn settings-btn" :label="t('settings.title')"><Icon name="settings" /></CmdButton>
          <CmdButton cmd="ai.toggleChat" class="icon-btn labeled phone-moved" :class="{ on: chatOpen }" :label="t('ui.aiAssistant')"><Icon name="message" /><span>{{ t('ui.aiShort') }}</span></CmdButton>
        </div>
      </nav>
      <div class="editor" v-if="current" data-editor-root data-region="editor">
        <div v-if="fileLevel >= 0" class="file-bar">
          <span>{{ t('ui.fileBarText', { file: entryLabel(nav.stack[fileLevel]) }) }}</span>
          <CmdButton cmd="viz.editFile" class="btn">{{ t('ui.fileBarButton') }}</CmdButton>
        </div>
        <MarkdownEditor v-if="editorKind === 'page'" :key="current.id" :entry="current" />
        <HtmlEditor v-else-if="editorKind === 'viz' || editorKind === 'fragment'" :key="current.id" :entry="current" />
        <GraphEditor v-else-if="editorKind === 'graph'" :key="current.id" :entry="current" />
        <BoardEditor v-else-if="editorKind === 'board'" :key="current.id" :entry="current" />
        <PropsEditor v-else-if="editorKind === 'properties'" :key="current.id" :entry="current" />
        <TimelineEditor v-else-if="editorKind === 'timeline'" :key="current.id" :entry="current" />
        <PluginWorkshop v-else-if="editorKind === 'workshop'" :key="current.id" :entry="current" />
        <FileView v-else :key="current.id" :entry="current" />
      </div>
      <div v-else-if="nav.missing" ref="missingView" class="empty">
        <Icon name="warn" :size="28" />
        <h2>{{ t('ui.notFoundTitle') }}</h2>
        <p>{{ t('ui.notFoundText', { path: nav.missing.file }) }}</p>
        <p v-if="nav.missing.deleted">{{ t('ui.notFoundDeleted') }}</p>
        <p v-if="missingSimilar.length">{{ t('ui.notFoundSimilar') }}
          <template v-for="(f, i) in missingSimilar" :key="f">{{ i ? ' · ' : '' }}<a :href="hashOf(f)" :title="f">{{ pageTitle(f) }}</a></template>
        </p>
        <p class="actions">
          <button v-if="nav.missing.deleted || ext(nav.missing.file) === '.md'" class="btn primary" @click="createMissing">{{ nav.missing.deleted ? t('ui.notFoundRestore') : t('tools.linkCreatePage') }}</button>
          <a v-if="hasFile(START_FILE)" :href="hashOf(START_FILE)">{{ t('ui.crumbHome') }}</a>
        </p>
      </div>
      <div v-else-if="noPages" class="empty">
        <Icon name="file-plus" :size="28" />
        <h2>{{ t('ui.emptyNoPagesTitle') }}</h2>
        <p>{{ t('ui.emptyNoPagesText') }}</p>
        <p class="actions"><button class="btn primary" @click="nav.dialog = { kind: 'newPage', node: null }">{{ t('ui.treeCreateFirst') }}</button></p>
      </div>
      <div v-else class="empty">
        <Icon name="book" :size="28" />
        <h2>{{ t('ui.emptyTitle') }}</h2>
        <p>{{ t('ui.emptyChoose') }}</p>
        <p class="actions"><CmdButton cmd="app.quickOpen" class="btn primary" /></p>
      </div>
      <HintBar />
    </main>
    <SearchReplacePanel v-if="replacePanel.open" />
    <BrokenLinksPanel v-else-if="linkPanel.open" />
    <ChatPanel v-else-if="chatOpen" @close="setChat(false)" />
    <div class="toasts" aria-live="polite">
      <TransitionGroup name="toast">
        <div v-if="state.error" key="err" class="toast err" role="alert" @click="state.error = ''">
          <Icon name="warn" :size="15" /><span>{{ state.error }}</span><button class="icon-btn x" :title="t('common.close')"><Icon name="x" :size="14" /></button>
        </div>
        <div v-if="offer.text" key="offer" class="toast offer">
          <Icon name="link" :size="15" /><span>{{ offer.text }}</span>
          <button class="act" @click="acceptOffer()">{{ offer.label }}</button>
          <button class="icon-btn x" :title="t('ui.toastNoThanks')" @click="dismissOffer()"><Icon name="x" :size="14" /></button>
        </div>
        <div v-if="state.notice" key="notice" class="toast" @click="state.notice = ''">
          <Icon name="info" :size="15" /><span>{{ state.notice }}</span>
          <button v-if="state.noticeAction?.text === state.notice && (!state.noticeAction.step || state.noticeAction.step === state.undoStep)" class="act" @click.stop="state.notice = ''; state.noticeAction!.run()">{{ state.noticeAction!.label }}</button>
          <button class="icon-btn x" :title="t('common.close')"><Icon name="x" :size="14" /></button>
        </div>
      </TransitionGroup>
    </div>
    <DialogHost />
    <TemplateDialog />
    <NodeDialog />
    <CommandPalette v-if="ui.palette" :key="ui.palette.id" />
    <JumpOverlay v-if="ui.jump" />
    <div v-if="ui.pending" class="which" role="status" aria-live="polite">
      <div class="which-head"><kbd>{{ ui.pending.prefix }}</kbd> {{ t('ui.whichContinue') }}</div>
      <div v-for="it in ui.pending.items" :key="it.keys" class="which-row"><Kbd :binding="it.keys" /> {{ it.title }}</div>
    </div>
    <ShortcutsOverlay v-if="ui.shortcuts" />
    <SettingsDialog v-if="ui.settings" />
  </div>
  <!-- While loading: the frame with placeholders in the shape of tree and page -->
  <div v-else class="app" v-bind="frame" aria-busy="true">
    <div class="side"><span v-for="w in [70, 55, 80, 60, 75, 50]" :key="w" class="ph" :style="{ width: `${w}%` }" /></div>
    <div class="main"><div class="crumbs" /><div class="ph-page"><span class="ph title" /><span v-for="w in [100, 96, 100, 70]" :key="w" class="ph" :style="{ width: `${w}%` }" /></div></div>
  </div>
</template>

<style scoped>
.app { display: grid; grid-template-columns: var(--tree-w) 1fr; height: 100%; }
/* The page column never gets narrower than 420px; below that the window scrolls instead of squeezing it */
/* A wide tree gives way first, so the three columns fit from 1100px on (420 + 320 for page and panel) */
.app.with-chat { grid-template-columns: min(var(--tree-w), 100vw - 740px) minmax(420px, 1fr) minmax(320px, 400px); }
/* Hidden tree: its column shrinks to nothing (--tree-w is 0), the page and the panel keep their columns */
.app.tree-off > .side { display: none; }
.app.tree-off > .main { grid-column: 2; }
.grip { position: absolute; top: 0; bottom: 0; right: -4px; width: 7px; z-index: 5; cursor: col-resize; touch-action: none; }
.grip:hover, .grip:focus-visible, .grip:active { background: var(--ui-accent); opacity: .5; outline: none; }
.icon-btn.on { background: var(--ui-active); color: var(--ui-accent); }
.side { position: relative; background: var(--ui-side); border-right: 1px solid var(--ui-border); display: flex; flex-direction: column; min-height: 0; padding: 10px 8px 8px; }
.brand { display: flex; align-items: center; gap: 10px; padding: 4px 8px 10px; min-width: 0; }
.mark { width: 26px; height: 26px; border-radius: var(--ui-r-m); background: var(--ui-accent); color: var(--ui-on-accent); display: grid; place-items: center; flex: none;
  box-shadow: inset 0 -1px 0 rgba(0,0,0,.15); }
.brand-text { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
.brand-text b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.brand-text small { font-size: 11.5px; color: var(--ui-faint); }
.search { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; padding: 6px 9px; border: 1px solid var(--ui-border); border-radius: var(--ui-r-m);
  background: var(--ui-raised); color: var(--ui-faint); cursor: pointer; text-align: left; box-shadow: var(--ui-shadow-1); transition: border-color var(--ui-fast), color var(--ui-fast); }
.search:hover { border-color: var(--ui-border-strong); color: var(--ui-muted); }
.search-label { flex: 1; }
.broken { display: flex; align-items: center; gap: 8px; margin-top: 6px; padding: 7px 8px; font-size: 12.5px; color: var(--ui-warn); border: 0; background: none;
  border-radius: var(--ui-r-s); cursor: pointer; text-align: left; }
.broken:hover, .broken.on { background: var(--ui-hover); }
.main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.crumbs { display: flex; align-items: center; gap: 2px; padding: 0 10px 0 14px; border-bottom: 1px solid var(--ui-border); height: 46px; flex: none;
  min-width: 0; overflow-x: clip; container: sd-bar / inline-size; }
.trail { display: flex; align-items: center; gap: 0; min-width: 0; overflow: hidden; white-space: nowrap; }
.trail > .crumb { flex: 0 1 auto; min-width: 2.5em; }
/* Ancestors give way first, the current page only when they are as short as they get */
.trail > .crumb.anc { flex-shrink: 1000; }
.crumb { border: 0; background: none; padding: 4px 6px; border-radius: var(--ui-r-s); cursor: pointer; color: var(--ui-muted); max-width: 220px;
  overflow: hidden; text-overflow: ellipsis; transition: background var(--ui-fast), color var(--ui-fast); }
.crumb:hover { background: var(--ui-hover); color: var(--ui-text); }
.crumb.cur { color: var(--ui-text); font-weight: 500; }
.crumb.folder { color: var(--ui-faint); }
.crumb:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: -2px; }
.sep { color: var(--ui-faint); padding: 0 1px; }
.spacer { flex: 1; }
.save { display: inline-flex; align-items: center; gap: 6px; margin-right: 8px; font-size: 12px; color: var(--ui-faint); white-space: nowrap; }
.save::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--ui-success); transition: background var(--ui-fast); }
.save.busy { color: var(--ui-muted); }
.save.busy::before { background: var(--ui-accent); animation: pulse 1s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .3; } }
.bar-tools { display: contents; }
.app-tools { display: flex; align-items: center; gap: 2px; margin-left: 12px; }
/* Tight bar (window with a side panel, not phones): the save state keeps only its dot, only the current page stays in
   the trail, and where the page editor has its "…" menu, shortcuts and settings move into it (MarkdownEditor.vue) */
@container sd-bar (max-width: 600px) {
  @media (min-width: 761px) {
    .save { font-size: 0; margin: 0 4px; }
    .crumbs .anc, .crumbs .anc + .sep { display: none; }
    .crumbs:has(.more-wrap) :is(.shortcuts-btn, .settings-btn) { display: none; }
  }
}
.editor { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.editor > * { min-height: 0; }
.file-bar { flex: none; display: flex; align-items: center; gap: 10px; padding: 4px 12px; font-size: 12.5px; color: var(--ui-muted); background: var(--ui-side); border-bottom: 1px solid var(--ui-border); }
.file-bar .btn { padding: 2px 10px; font-size: 12.5px; }
.empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; color: var(--ui-muted); text-align: center; padding: 40px; }
.empty h2 { margin: 10px 0 2px; font-size: 17px; font-weight: 600; color: var(--ui-text); }
.empty p { margin: 2px 0; }
.empty a { color: var(--ui-accent); }
.empty .actions { display: flex; align-items: center; gap: 14px; margin-top: 12px; }
.ph { display: block; height: 12px; margin: 12px 8px; border-radius: var(--ui-r-s); background: var(--ui-hover); }
.ph-page { width: min(660px, 100% - 64px); margin: 40px auto; }
.ph-page .ph { margin: 0 0 16px; }
.ph-page .ph.title { width: 45%; height: 32px; margin-bottom: 40px; }
.toasts { position: fixed; left: 50%; bottom: 44px; transform: translateX(-50%); z-index: 940; display: flex; flex-direction: column; gap: 8px; align-items: center; pointer-events: none; }
.toast { pointer-events: auto; display: flex; align-items: center; gap: 10px; max-width: min(560px, 90vw); padding: 8px 8px 8px 14px; border-radius: var(--ui-r-l);
  background: var(--ui-text); color: var(--ui-bg); box-shadow: var(--ui-shadow-3); font-size: 13px; cursor: pointer; }
.toast.err { background: var(--ui-danger); color: #fff; }
.toast.offer { cursor: default; }
.toast .act { border: 0; border-radius: var(--ui-r-s); background: var(--ui-accent); color: var(--ui-on-accent); padding: 4px 10px; cursor: pointer; font: inherit; font-weight: 500; white-space: nowrap; }
.toast .act { border: 1px solid currentColor; background: none; color: inherit; border-radius: var(--ui-r-s); padding: 2px 10px; cursor: pointer; font: inherit; white-space: nowrap; }
.toast .act:hover { background: rgba(255,255,255,.15); }
.toast .x { width: 24px; height: 24px; color: inherit; opacity: .7; }
.toast .x:hover { background: rgba(255,255,255,.15); color: inherit; opacity: 1; }
.toast-enter-active, .toast-leave-active { transition: opacity var(--ui-med), transform var(--ui-med); }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateY(8px); }
.which { position: fixed; bottom: 40px; right: 20px; z-index: 950; background: var(--ui-raised); border-radius: var(--ui-r-l);
  box-shadow: var(--ui-shadow-2); padding: 10px 12px; font-size: 13px; min-width: 220px; animation: sd-pop var(--ui-med); }
.which-head { color: var(--ui-muted); font-size: 12px; margin-bottom: 6px; }
.which-row { display: flex; gap: 8px; align-items: center; padding: 3px 0; }

/* Medium windows (761–1099px, the threshold lives only here; the phone one is narrowQuery): no room for three columns,
   so a side panel overlays the page from the right, below the header bar (46px), which stays usable. */
@media (min-width: 761px) and (max-width: 1099px) {
  .app.with-chat { grid-template-columns: var(--tree-w) minmax(0, 1fr); }
  .app > :is(.srp, .blp, .chat) { position: fixed; z-index: 40; top: 46px; bottom: 0; right: 0; width: 400px; box-shadow: var(--ui-shadow-3); }
}

/* Phones: one column. The sidebar is a drawer (hidden, so it takes no focus while closed), a side panel
   (chat, search and replace, broken links) takes the place of the page, the bar keeps only what fits. */
.app.narrow, .app.narrow.with-chat { grid-template-columns: minmax(0, 1fr); }
.app.narrow .side { position: fixed; z-index: 900; top: 0; bottom: 0; left: 0; width: min(300px, 86vw); box-shadow: var(--ui-shadow-3);
  transform: translateX(-102%); visibility: hidden; transition: transform var(--ui-med), visibility 0s linear 180ms; }
.app.narrow.side-open .side { transform: none; visibility: visible; transition: transform var(--ui-med); }
.scrim { position: fixed; inset: 0; z-index: 899; background: var(--ui-scrim); animation: sd-fade var(--ui-med); }
.app.narrow.with-chat > .main { display: none; }
.app.narrow .crumbs { padding: 0 4px; gap: 0; overflow-x: auto; scrollbar-width: none; }
.app.narrow .crumbs .anc, .app.narrow .crumbs .anc + .sep { display: none; }
.app.narrow .crumbs .trail { flex: 0 1 auto; min-width: 48px; }
.app.narrow .crumb { max-width: none; }
.app.narrow .save { font-size: 0; margin: 0 4px; }
.app.narrow .shortcuts-btn { display: none; }
/* Where the page editor has its "…" menu, these move into it (MarkdownEditor.vue), so the page title has room and
   the bar need not scroll, which would cut off the menu */
.app.narrow .crumbs:has(.more-wrap) { overflow-x: clip; }
.app.narrow .crumbs:has(.more-wrap) :is(.phone-moved, .settings-btn) { display: none; }
.app.narrow .search-key { display: none; }
.app.narrow .toasts { bottom: 16px; }
</style>
