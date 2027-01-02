<script setup lang="ts">
import { readOnly, lockAction } from '../core/lock';
import { isTrusted, trustFixed } from '../core/trust';
import { single } from '../core/single';
import { themeCss } from '../core/external';
import { setTrusted } from '../core/trustPrefs';
import { computed, defineAsyncComponent, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useSidebar, TREE_W } from './app/useSidebar';
import { useNavigation } from './app/useNavigation';
import { useBreadcrumbs, parentPage } from './app/useBreadcrumbs';
import { state, loadFiles, loadAllTexts, connectEvents, hasFile, getText, getCached, subscribe, flushAll, brokenLinks, undo, redo, retryRead, live, followLive, layoutPath, hasLayout } from '../core/store';
import { nav, top, openFile, hashOf, popTo, backIndex, hasMoreThanDiagram, entryLabel, entryFile, validateStack, pageNameOf, pageFile } from './nav';
import { useCommands, runCommand, canRun, installKeyDispatcher, openPalette, openShortcuts, openSettings, setLayout, setPreset, setVim, setVimDeleteToClipboard, vimSettings, setTips, setTipSink, tips, ui, tip, recentFiles } from '../core/commands';
import JumpOverlay from './JumpOverlay.vue';
import { ext, isPage } from '../core/paths';
import { START_FILE, pageTitle } from '../core/start';
import { buildTree } from '../core/tree';
import CmdButton from './CmdButton.vue';
import { askPrint } from './print';
import Kbd from './Kbd.vue';
import RecentPages from './RecentPages.vue';
import Icon from './Icon.vue';
import StatusDot from './StatusDot.vue';
import CommandPalette from './CommandPalette.vue';
import ShortcutsOverlay from './ShortcutsOverlay.vue';
import SettingsDialog from './SettingsDialog.vue';
import HintBar from './HintBar.vue';
import KeyDisplay from './KeyDisplay.vue';
import { focusRegion, cycleRegion, canFocusRegion, currentRegion, keepFocusInEditor } from './regions';
import FileTree from './FileTree.vue';
import HostSlot from './HostSlot.vue';
import { host, closeHostPanel } from './host';
import HostPanel from './HostPanel.vue';
import PageMenu from './PageMenu.vue';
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
import { loadComponents, isSpecFile } from '../core/components';
// The workshop for diagram types is rarely opened: loaded on first use, not at start (tests/size.test.ts)
const PluginWorkshop = defineAsyncComponent(() => import('../editors/PluginWorkshop.vue'));
const MermaidEditor = defineAsyncComponent(() => import('../editors/MermaidEditor.vue'));
const WritingDialog = defineAsyncComponent(() => import('./WritingDialog.vue'));
import ChatPanel from './ChatPanel.vue';
import { ask, diagramContext } from '../ai/assistant';
import { assistantShown, hostAi } from '../ai/host';
import { conn, connected, loadConfig } from '../ai/llm';
import { explainDiagramsWith, type ExplainRequest } from '../core/render';
import { readElement } from '../core/scan';
import { mermaidAt, mermaidFence } from '../core/mermaidBlocks';
import { fenceBody } from '../core/codeInfo';
import SearchReplacePanel from './SearchReplacePanel.vue';
import { replacePanel, openReplacePanel } from './searchJump';
import type { FindOptions } from '../core/search';
import BrokenLinksPanel from './BrokenLinksPanel.vue';
import { linkPanel, toggleLinkPanel, offer, acceptOffer, dismissOffer, problemText } from './linkFix';
import { installLinkWatch } from './linkWatch';
import { warmUp } from '../core/liveSearch';
import { getPref, setPref } from '../core/prefs';
import { getSetting, isFixed, setSetting } from '../core/settings';
import { writingQuestion } from '../core/writing';
import { t } from '../core/i18n';
import { leaveInert, useLate } from './motion';

/** Saves the UI language and reloads the window: texts are resolved once at load time (see core/i18n). Off where the page decides. */
const languageCommand = (lang: 'auto' | 'en' | 'de') => ({ run: () => setSetting('ui.language', lang), enabled: () => !isFixed('ui.language') });
const chatWanted = ref(getPref('state', 'chat.open', false));
const chatOpen = computed(() => chatWanted.value && assistantShown());
function setChat(open: boolean) {
  chatWanted.value = open;
  setPref('state', 'chat.open', open);
  if (!open) focusRegion('editor');
}

/** "Explain this diagram": the question goes to the assistant together with the source of the diagram. */
function explain(r: ExplainRequest) {
  if (!connected() || conn.generating) { setChat(true); return; }
  const text = getCached(r.file) ?? '';
  const el = r.type === 'mermaid' ? null : readElement(text, r.start);
  // Text changed above it: the page moved under the drawn diagram, but what is drawn is what was asked about
  const there = el && (r.content === undefined || text.slice(el.innerStart, el.innerEnd) === r.content);
  if (!there && r.content === undefined) return;
  const source = there ? text.slice(el.outerStart, el.outerEnd) : r.type === 'mermaid' ? mermaidFence(r.content!) : `<${r.type}>${r.content}</${r.type}>`;
  setChat(true);
  void ask(t('ui.chatExplain', { title: r.title }), pageFile(), diagramContext(r.file, source, there ? text.slice(0, el.outerStart).split('\n').length : undefined));
}
/** The diagram that is open in its editor. */
function openDiagram(): ExplainRequest | null {
  const e = nav.stack[nav.stack.length - 1];
  if (e?.kind === 'mermaid') {
    const text = getCached(e.ref.file) ?? '', f = mermaidAt(text, e.ref.start);
    return f ? { file: e.ref.file, start: e.ref.start, title: 'Mermaid', type: 'mermaid', content: fenceBody(text, f) } : null;
  }
  return e?.kind === 'plugin' ? { file: e.ref.file, start: e.ref.start, title: entryLabel(e) } : null;
}
explainDiagramsWith(explain);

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

const { narrow, sideOpen, treeWidth, treeOff, treeShown, toggleTree, showTree, closeSide, onGripDown, onGripKey } = useSidebar();
/** "saving …" only once saving takes a moment (ui/motion.ts) */
const savingShown = useLate(() => state.saving > 0 || live.unconfirmed > 0);
// Live editing (core/live.ts): the files of the open editors and their layout.json are edited live; others save as before
watch(() => [...new Set(nav.stack.map(entryFile))].flatMap((f) => (hasLayout(f) ? [f, layoutPath(f)] : [f])).join('\n') + '\n' + state.files.length,
  () => followLive([...new Set(nav.stack.map(entryFile))].flatMap((f) => (hasLayout(f) ? [f, layoutPath(f)] : [f]))), { immediate: true });
/** Without a connection changes wait in the browser; the save state says so instead of "saved". */
const offline = computed(() => live.status === 'offline');
/** Why it does not say "saved": no connection, a failed save, or what the embedding page says */
const notSaved = computed(() => (offline.value ? t('ui.offline') : state.conflicts.length ? t('ui.notSavedConflict') : state.unsaved.length ? t('ui.notSaved') : host.saveNote));
/** Who else has the current file open (pills, as for people everywhere). */
const peers = computed(() => {
  const f = current.value ? entryFile(current.value) : null;
  const seen = new Map<string, { name: string; color: number }>();
  for (const p of (f && live.people[f]) || []) if (!seen.has(p.user)) seen.set(p.user, { name: p.name || p.user, color: ((p.color % 8) + 8) % 8 });
  return [...seen.values()];
});
// Opening a page closes the drawer, so the page is visible right away
watch(() => current.value?.id, () => { sideOpen.value = false; });
// So does opening a side panel, which would otherwise open below the scrim. Closing it shows the page again
// (hidden behind the panel on phones), which then takes the focus.
watch(() => [chatOpen.value, linkPanel.open, replacePanel.open, replacePanel.seq, host.panel], (now, before) => {
  // One panel at a time: opening one of the editor's closes the page's
  if (host.panel && now[4] === before[4]) closeHostPanel();
  if (chatOpen.value || linkPanel.open || replacePanel.open || host.panel) sideOpen.value = false;
  else keepFocusInEditor();
});
/** Columns of the app, also for the placeholder while loading */
const frame = computed(() => ({
  class: { 'with-chat': !!host.panel || chatOpen.value || replacePanel.open || linkPanel.open, narrow: narrow.value, 'side-open': sideOpen.value, 'tree-off': treeOff.value, 'has-rail': !!host.rail },
  style: { '--tree-w': treeOff.value ? '0px' : treeWidth.value + 'px', '--sd-explain': connected() && !conn.generating ? 'block' : undefined, '--rail-w': host.rail ? `${host.railWidth ?? 52}px` : '0px' },
}));
/** The open file exists but could not be read: its reason in place of an editor, which would show it as empty. */
const unreadable = computed(() => {
  const file = current.value ? entryFile(current.value) : '';
  return file && file in state.unreadable ? { file, reason: state.unreadable[file] } : null;
});
async function retryUnreadable() {
  if (await retryRead(unreadable.value!.file)) keepFocusInEditor();
}
const { start: startNavigation, missingView, missingSimilar, createMissing } = useNavigation();
const { trail, onCrumbKey, goCrumb, goAncestor, crumbTitle } = useBreadcrumbs({ showTree });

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
  if (n && !(state.noticeAction?.stay && state.noticeAction.text === n)) noticeTimer = window.setTimeout(() => { if (state.notice === n) state.notice = ''; }, state.noticeAction?.text === n ? 12000 : 6000);
});
const broken = computed(() => { void state.version; void state.files; return brokenLinks(); });

// Load the documentation's company theme (theme.css) into the page
const themeEl = document.createElement('style');
themeEl.id = 'sd-doc-theme';
document.head.appendChild(themeEl);
async function loadTheme() {
  if (hasFile('theme.css')) themeEl.textContent = themeCss(await getText('theme.css'));
}
subscribe('theme.css', (text) => { themeEl.textContent = themeCss(text); });

/** Documentation without pages (templates and types do not count): offer the first one */
const noPages = computed(() => !buildTree().some((n) => !n.special));
/** The search button looks like a field: typing on it opens the search with what was typed (Space and Enter still press it) */
function typeIntoSearch(e: KeyboardEvent) {
  if (e.key.length !== 1 || e.key === ' ' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  e.preventDefault();
  openPalette(e.key);
}
/** Pages opened before (in this documentation) that still exist: shown as cards instead of "no page open" */
const hasRecent = computed(() => { void state.version; return recentFiles().some((f) => isPage(f) && hasFile(f)); });

// App commands (definitions and shortcuts: core/commandDefs.ts)
useCommands({
  'app.quickOpen': () => openPalette(''),
  'app.commandPalette': () => openPalette('>'),
  'app.gotoHeading': { run: () => openPalette('#'), enabled: () => nav.stack[0]?.kind === 'page' },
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
  'settings.language.auto': languageCommand('auto'),
  'settings.language.en': languageCommand('en'),
  'settings.language.de': languageCommand('de'),
  'ai.toggleChat': { run: () => setChat(!chatOpen.value), enabled: assistantShown },
  'ai.explainDiagram': { run: () => { const d = openDiagram(); if (d) explain(d); }, enabled: () => connected() && !!openDiagram() },
  'app.brokenLinks': () => toggleLinkPanel(true),
  'app.trust': { run: () => void setTrusted(true), enabled: () => !trustFixed() && !isTrusted() },
  'app.untrust': { run: () => void setTrusted(false), enabled: () => !trustFixed() && isTrusted() },
  'app.print': { run: () => { const e = nav.stack[0]; if (e?.kind === 'page') askPrint({ file: e.file, name: e.file }); }, enabled: () => nav.stack[0]?.kind === 'page' },
  // The find in the page (editors/find.ts) hands over its search term and options
  'app.searchReplace': (arg) => {
    const from = typeof (arg as { find?: unknown } | undefined)?.find === 'string' ? arg as { find: string } & FindOptions : null;
    openReplacePanel(from?.find ?? window.getSelection()?.toString().split('\n')[0] ?? '', from);
  },
});
let uninstallKeys: (() => void) | null = null;
let stopEvents: (() => void) | null = null;
// Changes the live server has not confirmed yet or that could not be saved would be lost: the browser asks before leaving
const flushOnUnload = (e: BeforeUnloadEvent) => {
  const lost = live.unconfirmed > 0 || state.unsaved.length > 0;
  void flushAll();
  if (lost) e.preventDefault();
};
setTipSink((text) => { state.notice = text; });

onMounted(async () => {
  await loadFiles();
  await loadAllTexts();
  await loadComponents();
  // Whether the local server knows an AI decides about the buttons that need one (an embedding page says so itself)
  if (!hostAi.value && assistantShown()) void loadConfig().catch(() => { /* the panel shows the error */ });
  warmUp();   // build the search index in the background
  await loadTheme();
  stopEvents = connectEvents((p) => nav.stack.some((e) => entryFile(e) === p));
  installLinkWatch();
  ready.value = true;
  startNavigation();
  uninstallKeys = installKeyDispatcher();
  window.addEventListener('beforeunload', flushOnUnload);
});
onBeforeUnmount(() => {
  uninstallKeys?.();
  stopEvents?.();
  window.removeEventListener('beforeunload', flushOnUnload);
});
</script>

<template>
  <div class="app" v-bind="frame" v-if="ready">
    <div v-if="narrow && sideOpen" class="scrim" aria-hidden="true" @click="closeSide" />
    <div v-if="host.rail" class="rail sd-travel"><HostSlot :el="host.rail" /></div>
    <aside v-if="!single" id="sd-side" class="side sd-travel" data-region="tree" :aria-label="t('ui.sidebarLabel')" @keydown.esc="narrow && sideOpen && (closeSide(), $event.stopPropagation())">
      <HostSlot v-if="host.sideHeader" :el="host.sideHeader" />
      <div v-else class="brand" :title="state.root">
        <span class="mark" aria-hidden="true"><svg width="27" height="18" viewBox="0 0 720 480" fill="currentColor"><rect width="336" height="72" rx="24"/><rect x="36" y="180" width="264" height="264" rx="48" fill="none" stroke="currentColor" stroke-width="72"/><path d="M468 0H696a24 24 0 0 1 24 24V48a24 24 0 0 1-24 24H468a12 12 0 0 0-12 12V192a12 12 0 0 0 12 12H648a24 24 0 0 1 24 24V252a24 24 0 0 1-24 24H468a12 12 0 0 0-12 12V396a12 12 0 0 0 12 12H696a24 24 0 0 1 24 24V456a24 24 0 0 1-24 24H468a84 84 0 0 1-84-84V84a84 84 0 0 1 84-84Z"/></svg></span>
        <span class="brand-text"><b>{{ docName }}</b><small>Dyadox</small></span>
      </div>
      <button class="search" :title="tip('app.quickOpen')" @click="openPalette('')" @keydown="typeIntoSearch">
        <Icon name="search" :size="15" />
        <span class="search-label">{{ t('common.search') }}</span>
        <Kbd cmd="app.quickOpen" class="search-key" />
      </button>
      <FileTree />
      <HostSlot v-if="host.sideFooter" :el="host.sideFooter" />
      <button v-if="broken.length" class="broken" :class="{ on: linkPanel.open }" :title="broken.slice(0, 30).map((b) => `${b.from} → ${b.raw}: ${problemText(b)}`).join('\n') + '\n\n' + t('ui.brokenLinksClickHint')" @click="toggleLinkPanel()">
        <Icon name="warn" :size="15" />
        {{ t('ui.brokenLinks', { n: broken.length }) }}
      </button>
      <div v-if="!narrow" class="grip" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="sd-side" :aria-label="t('ui.sidebarWidth')"
        :aria-valuenow="treeWidth" :aria-valuemin="TREE_W.min" :aria-valuemax="TREE_W.max" @pointerdown="onGripDown" @keydown="onGripKey" />
    </aside>
    <main class="main">
      <nav class="crumbs" data-region="crumbs" :aria-label="t('ui.crumbsLabel')" @keydown="onCrumbKey">
        <CmdButton v-if="!single" cmd="app.toggleTree" class="icon-btn menu-btn" :class="{ on: narrow && sideOpen }" aria-controls="sd-side" :aria-expanded="treeShown"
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
        <ul v-if="peers.length" class="peers" :aria-label="t('ui.peersLabel')">
          <li v-for="p in peers" :key="p.name" class="peer" :class="`sd-peer-${p.color}`">{{ p.name }}</li>
        </ul>
        <span v-if="!readOnly || notSaved" class="save" :class="{ busy: savingShown, offline: !!notSaved, unsaved: state.unsaved.length > 0 }" role="status" :title="state.unsaved.length ? state.unsaved.join('\n') : undefined"><span :key="notSaved || String(savingShown)" class="save-text">{{ notSaved || (savingShown ? t('ui.saving') : t('ui.saved')) }}</span></span>
        <CmdButton v-if="!readOnly" cmd="app.undo" class="icon-btn phone-moved"><Icon name="undo" /></CmdButton>
        <CmdButton v-if="!readOnly" cmd="app.redo" class="icon-btn phone-moved"><Icon name="redo" /></CmdButton>
        <div id="sd-bar-tools" class="bar-tools" />
        <PageMenu v-if="host.pageActions.length && current && editorKind !== 'page'" />
        <div class="app-tools">
          <CmdButton cmd="app.shortcuts" class="icon-btn shortcuts-btn" :label="t('ui.shortcutsButton')"><Icon name="keyboard" /></CmdButton>
          <CmdButton cmd="app.settings" class="icon-btn settings-btn" :label="t('settings.title')"><Icon name="settings" /></CmdButton>
          <CmdButton v-if="assistantShown()" cmd="ai.toggleChat" class="icon-btn labeled phone-moved" :class="{ on: chatOpen }" :label="t('ui.aiAssistant')"><Icon name="message" /><span>{{ t('ui.aiShort') }}</span></CmdButton>
        </div>
      </nav>
      <div v-if="unreadable" class="empty" role="alert">
        <Icon name="warn" :size="28" />
        <h2>{{ t('ui.unreadableTitle') }}</h2>
        <p>{{ t('ui.unreadableText', { path: unreadable.file }) }}</p>
        <p>{{ t('ui.unreadableReason', { reason: unreadable.reason }) }}</p>
        <p class="actions"><button class="btn primary" @click="retryUnreadable">{{ t('ui.unreadableRetry') }}</button></p>
      </div>
      <div class="editor" v-else-if="current" data-editor-root data-region="editor">
        <div v-if="readOnly" class="lock-bar" role="status"><Icon name="lock" :size="14" /><span>{{ t('ui.readOnlyBar', { reason: readOnly }) }}</span><button v-if="lockAction" class="btn primary" @click="lockAction.run()">{{ lockAction.label }}</button></div>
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
        <MermaidEditor v-else-if="editorKind === 'mermaid'" :key="current.id" :entry="current" />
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
          <button v-if="!readOnly && (nav.missing.deleted || (!single && ext(nav.missing.file) === '.md'))" class="btn primary" @click="createMissing">{{ nav.missing.deleted ? t('ui.notFoundRestore') : t('tools.linkCreatePage') }}</button>
          <a v-if="hasFile(START_FILE)" :href="hashOf(START_FILE)">{{ t('ui.crumbHome') }}</a>
        </p>
      </div>
      <div v-else-if="noPages" class="empty">
        <Icon name="file-plus" :size="28" />
        <h2>{{ t('ui.emptyNoPagesTitle') }}</h2>
        <p v-if="!readOnly">{{ t('ui.emptyNoPagesText') }}</p>
        <p v-if="!readOnly" class="actions"><CmdButton cmd="page.newSub" class="btn primary" :label="t('ui.treeCreateFirst')" kbd>{{ t('ui.treeCreateFirst') }}</CmdButton></p>
      </div>
      <div v-else class="empty">
        <template v-if="hasRecent">
          <RecentPages />
          <p class="actions"><CmdButton cmd="app.quickOpen" class="btn" /></p>
        </template>
        <template v-else>
          <Icon name="book" :size="28" />
          <h2>{{ t('ui.emptyTitle') }}</h2>
          <p>{{ t('ui.emptyChoose') }}</p>
          <p class="actions"><CmdButton cmd="app.quickOpen" class="btn primary" /></p>
        </template>
      </div>
      <HintBar />
    </main>
    <HostPanel v-if="host.panel" :key="host.panel.title" :panel="host.panel" />
    <SearchReplacePanel v-else-if="replacePanel.open" />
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
          <button v-if="state.noticeAction?.text === state.notice && state.noticeAction.other" class="act" @click.stop="state.notice = ''; state.noticeAction!.other!.run()">{{ state.noticeAction.other.label }}</button>
          <button class="icon-btn x" :title="t('common.close')"><Icon name="x" :size="14" /></button>
        </div>
      </TransitionGroup>
    </div>
    <DialogHost />
    <TemplateDialog />
    <NodeDialog />
    <Transition name="sd-out" @before-leave="leaveInert"><CommandPalette v-if="ui.palette" :key="ui.palette.id" /></Transition>
    <JumpOverlay v-if="ui.jump" />
    <KeyDisplay />
    <div v-if="ui.pending" class="which" role="status" aria-live="polite">
      <div class="which-head"><kbd>{{ ui.pending.prefix }}</kbd> {{ t('ui.whichContinue') }}</div>
      <div v-for="it in ui.pending.items" :key="it.keys" class="which-row"><Kbd :binding="it.keys" /> {{ it.title }}</div>
    </div>
    <Transition name="sd-out-flow" @before-leave="leaveInert"><ShortcutsOverlay v-if="ui.shortcuts" /></Transition>
    <Transition name="sd-out-flow" @before-leave="leaveInert"><SettingsDialog v-if="ui.settings" /></Transition>
    <Transition name="sd-out-flow" @before-leave="leaveInert"><WritingDialog v-if="writingQuestion.open" /></Transition>
  </div>
  <!-- While loading: the frame with placeholders in the shape of tree and page -->
  <div v-else class="app" v-bind="frame" aria-busy="true">
    <div v-if="host.rail" class="rail"><HostSlot :el="host.rail" /></div>
    <div v-if="!single" class="side"><HostSlot v-if="host.sideHeader" :el="host.sideHeader" /><span v-for="w in [70, 55, 80, 60, 75, 50]" :key="w" class="ph" :style="{ width: `${w}%` }" /></div>
    <div class="main"><div class="crumbs" /><div class="ph-page"><span class="ph title" /><span v-for="w in [100, 96, 100, 70]" :key="w" class="ph" :style="{ width: `${w}%` }" /></div></div>
  </div>
</template>

<style scoped>
/* Frame and sheet: rail, sidebar, header bar and side panels lie on the frame; the page is the
   sheet, rounded, 10 px from the right and bottom window edge, without lines between them */
.app { display: grid; grid-template-columns: var(--tree-w) 1fr; height: 100%; background: var(--ui-frame); }
/* The page column never gets narrower than 420px; below that the window scrolls instead of squeezing it */
/* A wide tree gives way first, so the three columns fit from 1100px on (420 + 320 for page and panel) */
.app.with-chat { grid-template-columns: min(var(--tree-w), 100vw - 740px) minmax(420px, 1fr) minmax(320px, 400px); }
/* Hidden tree: its column shrinks to nothing (--tree-w is 0), the page and the panel keep their columns */
.app.tree-off > .side { display: none; }
.app.tree-off > .main { grid-column: 2; }
/* A rail of the embedding page (ui/host.ts): a column of its own left of the tree, it stays when the tree is hidden */
.app.has-rail { grid-template-columns: var(--rail-w) var(--tree-w) 1fr; }
.app.has-rail.with-chat { grid-template-columns: var(--rail-w) min(var(--tree-w), 100vw - 740px - var(--rail-w)) minmax(420px, 1fr) minmax(320px, 400px); }
.app.has-rail.tree-off > .main { grid-column: 3; }
.rail { min-height: 0; display: flex; flex-direction: column; }
.grip { position: absolute; top: 0; bottom: 0; right: -4px; width: 7px; z-index: 5; cursor: col-resize; touch-action: none; }
.grip:hover, .grip:focus-visible, .grip:active { background: var(--ui-accent); opacity: .5; outline: none; }
/* --tree-bleed: how far the active tree entry reaches past the tree to the edge of the sheet (FileTree.vue, TreeItem.vue);
   --tree-corners: the inward rounded corners where it meets the sheet */
/* Navigation (tree, breadcrumbs) is set in 16px: next to the 17px of the page, the 14px of the controls look too small */
.side { font-size: 16px; position: relative; background: var(--ui-frame); display: flex; flex-direction: column; min-height: 0; padding: 10px 8px 8px;
  --tree-bleed: 8px; --tree-corners: block; }
.brand { display: flex; align-items: center; gap: 10px; padding: 4px 8px 10px; min-width: 0; }
/* The Dyadox mark in the text color, straight on the frame (as in the rail of the hub) */
.mark { color: var(--ui-text); display: grid; place-items: center; flex: none; }
.brand-text { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
.brand-text b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.brand-text small { font-size: 14px; color: var(--ui-muted); }
.search { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; padding: 6px 9px; border: 0; border-radius: var(--ui-r-m);
  background: var(--ui-well); color: var(--ui-muted); cursor: pointer; text-align: left; transition: background var(--ui-fast), color var(--ui-fast); }
.search:hover { background: color-mix(in srgb, var(--ui-text) 6%, var(--ui-well)); color: var(--ui-text); }
.search-label { flex: 1; }
@media (prefers-contrast: more) { .search { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ui-text) 40%, transparent); } }
/* The key on the well: a key cap in the color of the sheet, so its muted text stays readable */
.search :deep(kbd) { background: var(--ui-sheet); }
.broken { display: flex; align-items: center; gap: 8px; margin-top: 6px; padding: 7px 8px; font-size: 13px; color: var(--ui-text); border: 0; background: none;
  border-radius: var(--ui-r-m); cursor: pointer; text-align: left; }
/* The warning color only on the symbol: as text it is too light on the frame (WCAG 1.4.3), the symbol carries the meaning */
.broken :deep(svg) { color: var(--ui-warn); flex: none; }
.broken:hover { background: var(--ui-hover); }
.broken.on { background: var(--ui-well); }
.main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.crumbs { display: flex; align-items: center; gap: 2px; padding: 0 10px 0 14px; height: 46px; flex: none;
  min-width: 0; overflow-x: clip; container: sd-bar / inline-size; }
/* Padding and the same negative margin: room for the focus ring of a crumb inside the clipping */
.trail { font-size: 16px; display: flex; align-items: center; gap: 0; min-width: 0; overflow: hidden; white-space: nowrap; padding: 4px; margin: -4px; }
.trail > .crumb { flex: 0 1 auto; min-width: 2.5em; }
/* Ancestors give way first, the current page only when they are as short as they get */
.trail > .crumb.anc { flex-shrink: 1000; }
.crumb { border: 0; background: none; padding: 4px 6px; border-radius: var(--ui-r-m); cursor: pointer; color: var(--ui-muted); max-width: 220px;
  overflow: hidden; text-overflow: ellipsis; transition: background var(--ui-fast), color var(--ui-fast); }
.crumb:hover { background: var(--ui-hover); color: var(--ui-text); }
.crumb.cur { color: var(--ui-text); font-weight: 600; }
.crumb.folder { color: var(--ui-muted); }
.sep { color: var(--ui-muted); padding: 0 1px; }
.spacer { flex: 1; }
.save { display: inline-flex; align-items: center; gap: 6px; margin-right: 8px; font-size: 13px; color: var(--ui-muted); white-space: nowrap; }
.save::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--ui-success); transition: background var(--ui-fast); }
.save.busy { color: var(--ui-muted); }
.save.busy::before { background: var(--ui-accent); }
/* Not connected: changes wait in the browser. A hollow ring besides the word, not only another colour. */
.save.offline { color: var(--ui-text); }
.save.offline::before { background: transparent; box-shadow: inset 0 0 0 1.5px var(--ui-warn); }
.peers { display: flex; gap: 4px; margin: 0 8px 0 0; padding: 0; list-style: none; min-width: 0; overflow: hidden; }
.peer { padding: 0 8px; border-radius: 999px; font: 600 12px/20px var(--ui-font); white-space: nowrap; background: var(--sd-peer); color: var(--ui-peer-ink); }
.peer.sd-peer-0 { --sd-peer: var(--ui-peer-0); } .peer.sd-peer-1 { --sd-peer: var(--ui-peer-1); }
.peer.sd-peer-2 { --sd-peer: var(--ui-peer-2); } .peer.sd-peer-3 { --sd-peer: var(--ui-peer-3); }
.peer.sd-peer-4 { --sd-peer: var(--ui-peer-4); } .peer.sd-peer-5 { --sd-peer: var(--ui-peer-5); }
.peer.sd-peer-6 { --sd-peer: var(--ui-peer-6); } .peer.sd-peer-7 { --sd-peer: var(--ui-peer-7); }
/* "saved" and "saving …" cross over quickly; "saving …" only shows once saving takes longer than 200 ms (savingShown) */
.save-text { overflow: hidden; text-overflow: ellipsis; animation: sd-fade var(--ui-dur-quick) var(--ui-ease-snap); }
.bar-tools { display: contents; }
.app-tools { display: flex; align-items: center; gap: 2px; margin-left: 12px; }
/* Tight bar (window with a side panel, not phones): the save state keeps only its dot, only the current page stays in
   the trail, and where the page editor has its "…" menu, shortcuts and settings move into it (MarkdownEditor.vue) */
@container sd-bar (max-width: 600px) {
  @media (min-width: 761px) {
    .save:not(.unsaved) { font-size: 0; margin: 0 4px; }
    .save.unsaved { flex-shrink: 1; min-width: 60px; }
    .crumbs .anc, .crumbs .anc + .sep { display: none; }
    .crumbs:has(.more-wrap) :is(.shortcuts-btn, .settings-btn) { display: none; }
  }
}
/* The sheet: the editor and the empty and missing views. `clip`, not `hidden`: rounds the content without a scroll container */
.editor, .empty, .ph-page { background: var(--ui-sheet); border-radius: var(--ui-r-xl); margin: 0 var(--ui-sheet-gap) var(--ui-sheet-gap) 0; overflow: clip; }
/* Without a sidebar beside it (hidden tree, phones) the sheet keeps the gap on the left as well */
.app.tree-off .main > :is(.editor, .empty, .ph-page), .app.narrow .main > :is(.editor, .empty) { margin-left: var(--ui-sheet-gap); }
.editor { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.editor > * { min-height: 0; }
.file-bar { flex: none; display: flex; align-items: center; gap: 10px; padding: 4px 12px; font-size: 13px; color: var(--ui-muted); background: var(--ui-surface); }
.file-bar .btn { padding: 2px 10px; font-size: 13px; }
/* Read only (core/lock.ts): a quiet line with a bar as its mark, not a warning */
.lock-bar { flex: none; display: flex; align-items: center; gap: 8px; padding: 5px 12px; font-size: 13px; color: var(--ui-muted);
  background: var(--ui-surface); box-shadow: inset 3px 0 var(--ui-accent); }
.lock-bar span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* With a button the reason may wrap instead of being cut off */
.lock-bar:has(.btn) span { white-space: normal; }
.lock-bar .btn { flex: none; padding: 3px 12px; font-size: 13px; }
.empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; color: var(--ui-muted); text-align: center; padding: 40px; }
.empty h2 { margin: 10px 0 2px; font-size: 17px; font-weight: 600; color: var(--ui-text); }
.empty p { margin: 2px 0; }
.empty a { color: var(--ui-accent); }
.empty .actions { display: flex; align-items: center; gap: 14px; margin-top: 12px; }
/* Placeholders while loading: only after 200 ms (.sd-late in app.css), so a fast start does not flicker */
.ph { display: block; height: 12px; margin: 12px 8px; border-radius: var(--ui-r-s); background: var(--ui-hover); animation: sd-fade var(--ui-dur-quick) var(--ui-ease-snap) 200ms both; }
.ph-page { flex: 1; padding: 40px max(32px, 50% - 330px); }
.ph-page .ph { margin: 0 0 16px; }
.ph-page .ph.title { width: 45%; height: 32px; margin-bottom: 40px; }
.toasts { position: fixed; left: 50%; bottom: 44px; transform: translateX(-50%); z-index: 940; display: flex; flex-direction: column; gap: 8px; align-items: center; pointer-events: none; }
.toast { pointer-events: auto; display: flex; align-items: center; gap: 10px; max-width: min(560px, 90vw); padding: 8px 8px 8px 14px; border-radius: var(--ui-r-l);
  background: var(--ui-text); color: var(--ui-bg); box-shadow: var(--ui-shadow-3); font-size: 13px; cursor: pointer; }
.toast.err { background: var(--ui-danger); color: var(--ui-on-accent); }
.toast.offer { cursor: default; }
.toast .act { border: 1px solid currentColor; background: none; color: inherit; border-radius: var(--ui-r-m); padding: 2px 10px; cursor: pointer; font: inherit; font-weight: 600; white-space: nowrap; }
.toast .act:hover { background: rgba(255,255,255,.15); }
.toast .x { width: 24px; height: 24px; color: inherit; opacity: .7; }
.toast .x:hover { background: rgba(255,255,255,.15); color: inherit; opacity: 1; }
/* Toasts rise 8 px from below, flowing, and leave by fading */
.toast-enter-active { animation: sd-rise var(--ui-dur-flow) var(--ui-ease-flow); }
.toast-leave-active { animation: sd-fade-out calc(var(--ui-dur-flow) * 2 / 3) var(--ui-ease-exit) forwards; pointer-events: none; }
.which { position: fixed; bottom: 40px; right: 20px; z-index: 950; background: var(--ui-raised); border-radius: var(--ui-r-l);
  box-shadow: var(--ui-shadow-2); padding: 10px 12px; font-size: 13px; min-width: 220px; animation: sd-pop-up var(--ui-dur-base) var(--ui-ease-snap); transform-origin: bottom right; }
.which-head { color: var(--ui-muted); font-size: 13px; margin-bottom: 6px; }
.which-row { display: flex; gap: 8px; align-items: center; padding: 3px 0; }

/* Medium windows (761–1099px, the threshold lives only here; the phone one is narrowQuery): no room for three columns,
   so a side panel overlays the page from the right, below the header bar (46px), which stays usable. */
@media (min-width: 761px) and (max-width: 1099px) {
  .app.with-chat { grid-template-columns: var(--tree-w) minmax(0, 1fr); }
  .app > :is(.srp, .blp, .chat, .host-panel) { position: fixed; z-index: 40; top: 46px; bottom: 0; right: 0; width: 400px; box-shadow: var(--ui-shadow-3); }
}

/* Phones: one column. The sidebar is a drawer (hidden, so it takes no focus while closed), a side panel
   (chat, search and replace, broken links) takes the place of the page, the bar keeps only what fits. */
.app.narrow, .app.narrow.with-chat { grid-template-columns: minmax(0, 1fr); }
/* One column: the places tree-off gives .main belong to the wide layout */
.app.narrow.tree-off > .main { grid-column: auto; }
/* The rail opens with the drawer, at its left */
.app.narrow .rail { position: fixed; z-index: 901; top: 0; bottom: 0; left: 0; width: var(--rail-w); transform: translateX(-102%); visibility: hidden;
  transition: transform calc(var(--ui-dur-flow) * 2 / 3) var(--ui-ease-exit), visibility 0s linear calc(var(--ui-dur-flow) * 2 / 3); }
.app.narrow.side-open .rail { transform: none; visibility: visible; transition: transform var(--ui-dur-flow) var(--ui-ease-flow); }
.app.narrow.has-rail .side { left: var(--rail-w); width: min(300px, 86vw - var(--rail-w)); }
.app.narrow.has-rail:not(.side-open) .side { transform: translateX(calc(-102% - var(--rail-w))); }
/* The drawer lies over the page: the active entry keeps its bar but does not reach into the sheet */
.app.narrow .side { --tree-bleed: 0px; --tree-corners: none; }
.app.narrow .side { position: fixed; z-index: 900; top: 0; bottom: 0; left: 0; width: min(300px, 86vw); box-shadow: var(--ui-shadow-3);
  transform: translateX(-102%); visibility: hidden; transition: transform calc(var(--ui-dur-flow) * 2 / 3) var(--ui-ease-exit), visibility 0s linear calc(var(--ui-dur-flow) * 2 / 3); }
.app.narrow.side-open .side { transform: none; visibility: visible; transition: transform var(--ui-dur-flow) var(--ui-ease-flow); }
.scrim { position: fixed; inset: 0; z-index: 899; background: var(--ui-scrim); animation: sd-fade var(--ui-dur-flow) var(--ui-ease-flow); }
.app.narrow.with-chat > .main { display: none; }
.app.narrow .crumbs { padding: 0 4px; gap: 0; overflow-x: auto; scrollbar-width: none; }
.app.narrow .crumbs .anc, .app.narrow .crumbs .anc + .sep { display: none; }
.app.narrow .crumbs .trail { flex: 0 1 auto; min-width: 48px; }
.app.narrow .crumb { max-width: none; }
/* That something is not saved is said in words here too */
.app.narrow .save:not(.unsaved) { font-size: 0; margin: 0 4px; }
.app.narrow .save.unsaved { flex-shrink: 1; min-width: 60px; }
.app.narrow .shortcuts-btn { display: none; }
/* Where the page editor has its "…" menu, these move into it (MarkdownEditor.vue), so the page title has room and
   the bar need not scroll, which would cut off the menu */
.app.narrow .crumbs:has(.more-wrap, .page-menu) { overflow-x: clip; }
.app.narrow .crumbs:has(.more-wrap) :is(.phone-moved, .settings-btn) { display: none; }
.app.narrow .search-key { display: none; }
.app.narrow .toasts { bottom: 16px; }
</style>
