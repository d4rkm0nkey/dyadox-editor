<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue';
import { useEventListener } from '../composables/useEventListener';
import { Compartment, type EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { codeEditor, setLineNumbers } from './cm';
import { livePreview, refreshBlocks, exportBlock, selectedBlockEl } from './livePreview';
import { hasPlayer, playIn } from '../plugins/spotlight';
import { readRole } from './readRole';
import { attachments, pickAttachments } from './media';
import { markdownCommands, toggleWrap, toggleLinePrefix, insertLink, insertTable, insertRule, insertCodeBlock, insertBlock } from './mdCommands';
import { diagramCompletion } from './diagramComplete';
import { slashSource } from './slashMenu';
import { codeLangSource } from './codeLangComplete';
import { linkSource } from './linkComplete';
import { assistantShown } from '../ai/host';
import { single } from '../core/single';
import { linkTools } from './brokenLinks';
import { pageChecks, problemMarks } from './problems';
import { copyHeadingLink, hasHeadingAt, headingLinkPaste } from './headingLink';
import { openLinkFrom } from '../ui/linkFix';
import { copyCodeBlock, codeBlockAt } from './codeBlocks';
import { rememberView, restoreView } from './viewMemory';
import { searchMarks, searchHighlight, applyHighlight, clearHighlight, takePendingJump } from './searchMarks';
import { getCached, setText, subscribe, state, updateDocLang, live, liveCursor } from '../core/store';
import { remoteCursors, setPeers } from './remoteCursors';
import { activeFormats, blockFormat, setBlockFormat, toggleFormat, type BlockFormat, type InlineFormat } from './visualFormat';
import { editLink } from './linkWindow';
import { pushViz, pushPlugin, pushMermaid, type Entry } from '../ui/nav';
import { targetAt, type EnterTarget } from './enterTarget';
import { isPluginTag } from '../core/registry';
import { stem, withoutPageExt } from '../core/paths';
import { pageDir } from '../core/start';
import { embedLine, createViz } from '../core/ops';
import { useCommands, commandKeys, shortcut } from '../core/commands';
import { askPage, pageAsks } from '../core/writing';
import { blockedByReadOnly, readOnly as locked } from '../core/lock';
import { getSetting, getViewMode, setSetting, setViewMode, type ViewMode } from '../core/settings';
import { focusWanted } from '../ui/regions';
import DiagramPicker, { type PickMode } from '../ui/DiagramPicker.vue';
import CmdButton from '../ui/CmdButton.vue';
import Icon from '../ui/Icon.vue';
import type { PluginDef } from '../core/registry';
import { readFrontmatter, frontmatterEdit, frontmatterRemoveEdit, frontmatterRange, bodyStart } from '../core/frontmatter';
import { headingsOf } from '../core/linkCheck';
import { pageWidth, type PageWidth } from '../core/properties';
import { t } from '../core/i18n';
import { landedHighlight, markLanded } from './landed';
import { leaveInert, vGlideBar } from '../ui/motion';

/** What is at the cursor that can be opened? */
function enterTarget(): EnterTarget | null {
  if (!ed) return null;
  const st = ed.view.state;
  return targetAt(st.doc.toString(), st.selection.main.head, file, isPluginTag);
}

function enter() {
  const target = enterTarget();
  if (!target) return;
  if (target.kind === 'link') openLink(target.href);
  else if (target.kind === 'viz') pushViz(target.file);
  else if (target.kind === 'mermaid') pushMermaid(file, target.start);
  else pushPlugin(file, target.start);
}

import { host as page } from '../ui/host';
import PageActions from '../ui/PageActions.vue';
import { pageMenuMarked, pageMenuTitle } from '../ui/pageMenu';

const props = defineProps<{ entry: Entry }>();
const file = (props.entry as { file: string }).file;
const host = ref<HTMLElement | null>(null);
// Mode: edit (live preview), read (without editing aids), text (raw text); it belongs to the window (core/settings.ts)
const viewMode = computed(getViewMode);
const raw = computed(() => viewMode.value === 'raw');
// Settings (core/settings.ts): they also change from the settings dialog while the page is open
// The visual mode always has its toolbar: it is the way to headings, links and lists there
const showToolbar = computed(() => getSetting('editor.toolbar') || (getSetting('editor.writing') === 'visual' && !raw.value));
const moreMenu = ref(false);
const moreWrap = ref<HTMLElement | null>(null);
// The menu closes on a click elsewhere, on Esc or when the focus leaves it; not when the mouse leaves it,
// otherwise it closes in the gap between button and menu on the way down
function closeMoreOutside(e: PointerEvent) {
  if (moreWrap.value && !moreWrap.value.contains(e.target as Node)) moreMenu.value = false;
}
function onMoreFocusOut(e: FocusEvent) {
  if (!moreWrap.value?.contains(e.relatedTarget as Node | null) && e.relatedTarget) moreMenu.value = false;
}
watch(moreMenu, (open) => {
  if (open) document.addEventListener('pointerdown', closeMoreOutside, true);
  else document.removeEventListener('pointerdown', closeMoreOutside, true);
});
// Bar buttons that the tight bar hides (here and in App.vue); the menu shows them instead. Phones also move PHONE_MOVED.
const MOVED_TO_MENU = ['app.undo', 'app.redo', 'md.diagram', 'ai.toggleChat', 'app.print', 'app.shortcuts', 'app.settings'];
// Read only: what writes is not greyed out but gone, as are the ways to write (mode, toolbar, page width)
const movedToMenu = computed(() => MOVED_TO_MENU.filter((c) => !blockedByReadOnly(c) && (c !== 'ai.toggleChat' || assistantShown())));
const PHONE_MOVED = ['app.undo', 'app.redo', 'ai.toggleChat'];
// Phones get one button instead of the mode switch: it shows the current mode and switches to the next
const MODE_ICON: Record<ViewMode, string> = { edit: 'pencil', read: 'book', raw: 'code' };
const NEXT_MODE: Record<ViewMode, ViewMode> = { edit: 'read', read: 'raw', raw: 'edit' };
const MODE_LABEL: Record<ViewMode, string> = { edit: t('common.edit'), read: t('editor.modeRead'), raw: t('editor.modeRawLabel') };
const picker = ref(false);
const headMenu = ref(false);
// Page column (text plus --sd-gutter on each side, livePreview.ts) and, for readable, how far tables and diagrams may stick out
const WIDTHS: Record<PageWidth, { page: string; wide?: string }> = { readable: { page: '740px', wide: '1160px' }, wide: { page: '1120px' }, full: { page: '100%' } };
// On a page with an outline, wide renderings stick out only up to it (2 × its 195 px in the margins, see .outline). Also when
// editing, where the outline does not show: a table or diagram keeps its size when the mode changes
const OUTLINE_WIDE = 'min(1160px, calc(100cqw - 390px))';
const WIDTH_LABEL: Record<PageWidth, string> = { readable: t('editor.widthReadable'), wide: t('editor.widthWide'), full: t('editor.widthFull') };
const pageText = shallowRef('');
// `width:` in the front matter of this page wins over the setting; reading always gets the readable width unless the page says otherwise
const ownWidth = computed(() => pageWidth(readFrontmatter(pageText.value).data));
const width = computed<PageWidth>(() => ownWidth.value ?? (viewMode.value === 'read' ? 'readable' : getSetting('editor.pageWidth')));
// The H2 and H3 of a readable page with a few sections. Outside the front matter, whose closing line headingsOf would take
// for a Setext underline.
const sections = computed(() => {
  if (width.value !== 'readable') return [];
  const text = pageText.value, body = frontmatterRange(text)?.to ?? 0;
  const hs = headingsOf(text).filter((h) => h.from >= body && (h.level === 2 || h.level === 3));
  return hs.length >= 3 ? hs : [];
});
// A boolean, so typing does not draw the component anew with every new list of headings
const hasSections = computed(() => sections.value.length > 0);
// Outline at the right margin when reading
const outline = computed(() => (viewMode.value === 'read' ? sections.value : []));
const currentSection = ref(-1);
/** The section at the top of the view: the last heading above a line a bit below the top edge. */
function markSection() {
  const v = ed?.view;
  if (!v || !outline.value.length) return;
  const at = v.lineBlockAtHeight(v.scrollDOM.getBoundingClientRect().top + 80 - v.documentTop).from;
  currentSection.value = outline.value.reduce((cur, h, i) => (h.from <= at ? i : cur), -1);
}
watch(outline, markSection);
/** Writes `width:` into the front matter of the page (undefined removes it); an edit that Ctrl+Z undoes. */
function setWidth(w: PageWidth | undefined) {
  moreMenu.value = false;
  if (!ed || viewMode.value === 'read') return;
  const text = ed.view.state.doc.toString();
  const changes = w ? frontmatterEdit(text, 'width', w) : frontmatterRemoveEdit(text, 'width');
  if (changes) ed.view.dispatch({ changes, userEvent: 'input' });
}
const widthCmd = (w: PageWidth | undefined) => ({ run: () => setWidth(w), enabled: () => viewMode.value !== 'read' });
const mode = new Compartment();
const marks = new Compartment();
const readonly = new Compartment();
const readExt = () => viewMode.value === 'read' ? [EditorView.editable.of(false), EditorView.editorAttributes.of({ class: 'sd-read' }), readRole()] : [];
// Document language of this page (core/store.ts): set before the editor and its renderings are created.
// Spell check and hyphenation follow it, not the UI language; it changes when `lang:` is edited.
updateDocLang(file);
const langAttr = new Compartment();
// The name tells screen readers which page this is (the text area otherwise has none)
const pageName = withoutPageExt(file.split('/').pop()!);
const langExt = () => EditorView.contentAttributes.of({ spellcheck: 'true', lang: state.docLang, 'aria-label': t('editor.pageAria', { name: pageName }) });
watch(() => state.docLang, () => ed?.view.dispatch({ effects: langAttr.reconfigure(langExt()) }));
const ORIGIN = Symbol('md');
// Live editing: the own selection goes to the others, theirs is drawn here (editors/remoteCursors.ts)
// with the writing mode, which the others see in the name above the cursor
const sendCursor = (s: EditorState) => liveCursor(file, s.selection.ranges.map((r) => ({ anchor: r.anchor, head: r.head })), getSetting('editor.writing'));
const ownCursor = EditorView.updateListener.of((u) => {
  if (u.selectionSet || u.docChanged) sendCursor(u.state);
});
watch(() => live.people[file], (people) => ed?.view.dispatch({ effects: setPeers.of(people ?? []) }), { deep: true });
// The question of the page how the person wants to write (core/writing.ts): after they typed for the first time, at the
// first pause, so that no key goes to the dialog instead of the page. Reading, moving and menus do not ask.
const ASK_AFTER = 700;
let askTimer: ReturnType<typeof setTimeout> | undefined;
const TYPED = ['input.type', 'input.paste', 'delete'];
const askAfterTyping = EditorView.updateListener.of((u) => {
  if (!u.docChanged || raw.value || !pageAsks() || !u.transactions.some((tr) => TYPED.some((e) => tr.isUserEvent(e)))) return;
  waitToAsk();
});
function waitToAsk() {
  clearTimeout(askTimer);
  askTimer = setTimeout(() => {
    if (!ed || !pageAsks()) return;
    if (ed.view.composing) return waitToAsk();
    void askPage().then(() => nextTick(() => ed?.view.focus()));
  }, ASK_AFTER);
}
let ed: ReturnType<typeof codeEditor> | null = null;
let unsub: (() => void) | null = null;
let pendingLine: number | null = null;

/** Open a link; anchors jump to the heading, broken links offer the repair (ui/linkFix.ts). */
function openLink(href: string) {
  openLinkFrom(file, href);
}

// Visual or with Markdown (setting editor.writing, editors/visual.ts); the text view is the same in both
const visual = computed(() => !raw.value && getSetting('editor.writing') === 'visual');
const lp = () => (raw.value ? [] : livePreview(file, openLink, { visual: visual.value }));
// What applies at the cursor, for the toolbar of the visual mode: paragraph format and bold, italic …
const here = reactive({ block: 'p' as BlockFormat, inline: new Set<InlineFormat>() });
const BLOCK_LABEL: Record<BlockFormat, () => string> = {
  p: () => t('core.cmdMdParagraph'), h1: () => t('core.cmdMdH1'), h2: () => t('core.cmdMdH2'), h3: () => t('core.cmdMdH3'), quote: () => t('core.cmdMdQuote'), code: () => t('core.cmdMdCodeBlock'),
};
const trackFormat = EditorView.updateListener.of((u) => {
  if (!u.docChanged && !u.selectionSet && !u.focusChanged) return;
  if (!visual.value) return;
  here.block = blockFormat(u.state);
  here.inline = activeFormats(u.state);
});
// What is wrong in the page is marked while writing, not while reading
const marksExt = () => (viewMode.value === 'read' ? [] : problemMarks(pageChecks, { calm: !raw.value }));
// Line numbers as the setting says, none in read mode; in text mode always, as in code
const numbersKind = () => (viewMode.value === 'read' ? 'none' : raw.value ? 'code' : 'page');

onMounted(() => {
  ed = codeEditor({
    parent: host.value!,
    doc: getCached(file) ?? '',
    lang: 'md',
    lineNumbers: 'page',
    placeholder: t('editor.placeholder'),
    onChange: (doc, changes) => { setText(file, doc, ORIGIN, changes); pageText.value = doc; },
    extensions: [commandKeys('editor.md'), mode.of(lp()), readonly.of(readExt()), markdownCommands(), searchMarks(), diagramCompletion(undefined, { extra: [slashSource, codeLangSource, linkSource(file)] }), linkTools(file), marks.of(marksExt()), headingLinkPaste(file), landedHighlight(), attachments(file), langAttr.of(langExt()), remoteCursors(), ownCursor, trackFormat, askAfterTyping],
  });
  setLineNumbers(ed.view, numbersKind());
  if (live.people[file]) ed.view.dispatch({ effects: setPeers.of(live.people[file]) });
  pageText.value = ed.view.state.doc.toString();
  ed.view.scrollDOM.addEventListener('scroll', markSection, { passive: true });
  unsub = subscribe(file, (text, origin, changes) => {
    if (origin === ORIGIN || !ed) return;
    ed.set(text, changes);
    pageText.value = text;
  });
  // Only take the focus if it is nowhere else (e.g. it stays in the file tree when working there)
  const a = document.activeElement;
  if (!focusWanted('tree') && (!a || a === document.body || !a.isConnected || a.closest('[data-region="editor"]'))) ed.view.focus();
  // Match from the search: highlight the matches and jump to the line
  showHighlight();
  const jump = takePendingJump(file);
  if (jump !== null) gotoLine(jump);
  else if (pendingLine !== null) gotoLine(pendingLine);
  // Back from a diagram (Esc, breadcrumbs): continue where one was; otherwise start on the first line of text,
  // not in the hidden header (the page stays scrolled to the top, so the header bar is still in view)
  else if (!restoreView(props.entry.id, ed.view)) ed.view.dispatch({ selection: { anchor: bodyStart(ed.view.state.doc.toString()) } });
});
useEventListener(window, 'sd-plugins-changed', onPlugins);
function showHighlight() {
  if (ed) applyHighlight(ed.view, searchHighlight.file === file ? searchHighlight.find : null);
}
watch(() => searchHighlight.seq, showHighlight);
// Show images and attachments again when files appear or disappear (e.g. dropped from outside)
watch(() => state.files, () => ed?.view.dispatch({ effects: refreshBlocks.of(null) }));
function onPlugins() { ed?.view.dispatch({ effects: refreshBlocks.of(null) }); }
onBeforeUnmount(() => { clearTimeout(askTimer); if (ed) rememberView(props.entry.id, ed.view); unsub?.(); ed?.destroy(); document.removeEventListener('pointerdown', closeMoreOutside, true); });

function setMode(m: ViewMode) {
  moreMenu.value = false;
  setViewMode(m);
  // After the reconfiguration: only then is the read view focusable
  void nextTick(() => ed?.view.focus());
}
// Reconfigure on every change, also when it comes from the settings dialog
watch([viewMode, () => getSetting('editor.writing')], () => {
  if (!ed) return;
  ed.view.dispatch({ effects: [mode.reconfigure(lp()), marks.reconfigure(marksExt()), readonly.reconfigure(readExt())] });
  setLineNumbers(ed.view, numbersKind());
  sendCursor(ed.view.state);
});
function toggleRaw() { setMode(raw.value ? 'edit' : 'raw'); }
/** Writing visually or in Markdown, also from the page's menu */
const WRITINGS = ['visual', 'markdown'] as const;
function setWriting(w: (typeof WRITINGS)[number]) {
  moreMenu.value = false;
  setSetting('editor.writing', w);
  void nextTick(() => ed?.view.focus());
}
function toggleToolbar() {
  moreMenu.value = false;
  setSetting('editor.toolbar', !showToolbar.value);
}

function gotoLine(n: number) {
  if (!ed) { pendingLine = n; return; }
  pendingLine = null;
  const doc = ed.view.state.doc;
  const line = doc.line(Math.max(1, Math.min(doc.lines, n)));
  ed.view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 40 }) });
  ed.view.focus();
  // Instant, no smooth scrolling; a heading shows briefly where one landed
  if (/^#{1,6}\s/.test(line.text)) markLanded(ed.view, line.from);
  // Right after opening the editor is often not measured yet and diagrams above it only grow
  // while drawing: repeat the jump after layout as long as the cursor is still there.
  const at = line.from;
  const again = () => {
    const v = ed?.view;
    if (v && v.state.selection.main.head === at) v.dispatch({ effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 40 }) });
  };
  requestAnimationFrame(again);
  setTimeout(again, 350);
}

/** Bold and the like: in the visual mode as in Word, for the whole word at the cursor (editors/visualFormat.ts). */
function wrap(v: EditorView, mark: '**' | '*' | '~~' | '`') {
  const spec = visual.value ? toggleFormat(v.state, mark) : null;
  if (spec) v.dispatch(spec);
  else toggleWrap(v, mark, mark === '`' ? 'Code' : undefined);
}
/** Paragraph format: in the visual mode it is set, in the Markdown mode toggled as before. */
function block(v: EditorView, kind: BlockFormat) {
  if (visual.value) v.dispatch(setBlockFormat(v.state, kind));
  else if (kind !== 'code') toggleLinePrefix(v, kind);
}

/** Apply a command to the editor; afterwards the focus stays in the text. Off in read mode, which must not change the page. */
function cmd(fn: (v: EditorView) => void) {
  return {
    run: () => {
      if (ed) { fn(ed.view); ed.view.focus(); }
      headMenu.value = false;
    },
    enabled: () => viewMode.value !== 'read',
  };
}

/**
 * Read mode has no visible cursor: arrows and j/k scroll the page by a line instead of moving it. Only with the focus
 * in the page itself, not in the find bar or a diagram.
 */
function scrollCmd(dir: 1 | -1) {
  return { run: () => ed?.view.scrollDOM.scrollBy({ top: dir * 40 }), enabled: () => viewMode.value === 'read' && !!ed?.view.hasFocus };
}

// Definitions and shortcuts: core/commandDefs.ts
useCommands({
  'md.bold': cmd((v) => wrap(v, '**')),
  'md.italic': cmd((v) => wrap(v, '*')),
  'md.strike': cmd((v) => wrap(v, '~~')),
  'md.code': cmd((v) => (visual.value && v.state.selection.main.empty ? wrap(v, '`') : insertCodeBlock(v))),
  'md.link': cmd((v) => (visual.value ? editLink(v) : insertLink(v))),
  'md.paragraph': cmd((v) => block(v, 'p')),
  'md.h1': cmd((v) => block(v, 'h1')),
  'md.h2': cmd((v) => block(v, 'h2')),
  'md.h3': cmd((v) => block(v, 'h3')),
  'md.codeBlock': cmd((v) => (visual.value ? block(v, 'code') : insertCodeBlock(v))),
  'md.ul': cmd((v) => toggleLinePrefix(v, 'ul')),
  'md.ol': cmd((v) => toggleLinePrefix(v, 'ol')),
  'md.task': cmd((v) => toggleLinePrefix(v, 'task')),
  'md.quote': cmd((v) => (visual.value ? block(v, 'quote') : toggleLinePrefix(v, 'quote'))),
  'md.table': cmd(insertTable),
  'md.rule': cmd(insertRule),
  'md.insertFile': { run: () => { if (ed) pickAttachments(ed.view, file); }, enabled: () => viewMode.value !== 'read' },
  'md.diagram': () => { picker.value = true; },
  'md.toggleRaw': () => toggleRaw(),
  'md.mode.edit': () => setMode('edit'),
  'md.mode.read': () => setMode('read'),
  'md.mode.raw': () => setMode('raw'),
  'md.toggleWriting': () => setWriting(getSetting('editor.writing') === 'visual' ? 'markdown' : 'visual'),
  'md.toggleToolbar': () => toggleToolbar(),
  'md.width.default': widthCmd(undefined),
  'md.width.readable': widthCmd('readable'),
  'md.width.wide': widthCmd('wide'),
  'md.width.full': widthCmd('full'),
  'md.gotoLine': (n) => gotoLine(Number(n)),
  'md.scrollDown': scrollCmd(1),
  'md.scrollUp': scrollCmd(-1),
  'md.clearSearch': { run: clearHighlight, enabled: () => searchHighlight.file === file && !!searchHighlight.find },
  // Without a target Ctrl+Enter stays with CodeMirror (insert blank line)
  'md.enter': { run: enter, enabled: () => !!enterTarget() },
  'md.copyHeadingLink': { run: () => { if (ed) copyHeadingLink(ed.view, file); }, enabled: () => !!ed && hasHeadingAt(ed.view) },
  'md.copyCode': { run: () => { if (ed) copyCodeBlock(ed.view); }, enabled: () => !!ed && !!codeBlockAt(ed.view.state, ed.view.state.selection.main.head) },
  'md.fullscreen': { run: () => fullBtn()?.click(), enabled: () => !!fullBtn() },
  'md.play': { run: () => { playIn(activeBlock()!, 1); }, enabled: () => hasPlayer(activeBlock()) },
  'md.playBack': { run: () => { playIn(activeBlock()!, -1); }, enabled: () => hasPlayer(activeBlock()) },
  'md.export': { run: () => { exportBlock(activeBlock()!); }, enabled: () => !!activeBlock() },
  'md.exportSvg': { run: () => { exportBlock(activeBlock()!, 'svg'); }, enabled: () => !!activeBlock() },
  'md.exportPng': { run: () => { exportBlock(activeBlock()!, 'png'); }, enabled: () => !!activeBlock() },
  'md.exportJpg': { run: () => { exportBlock(activeBlock()!, 'jpg'); }, enabled: () => !!activeBlock() },
});

/** Selected rendering (block widget) in the live preview, from the cursor (the mark follows one frame later) */
function activeBlock() {
  return ed ? selectedBlockEl(ed.view) : null;
}

/** Full screen button of the selected rendering in the live preview */
function fullBtn() {
  return ed?.view.contentDOM.querySelector<HTMLElement>('.cm-lp-active .cm-lp-bar [data-act="full"]') ?? null;
}

async function onPick(v: { def: PluginDef | null; template: string; mode: PickMode; name: string }) {
  picker.value = false;
  if (!ed) return;
  if (v.mode === 'inline') {
    insertBlock(ed.view, v.template);
    return;
  }
  const p = await createViz(pageDir(file), v.name, v.template);
  insertBlock(ed.view, embedLine(file, p, v.def?.title ?? stem(p)));
}
</script>

<template>
  <div class="md" :class="{ reading: viewMode === 'read' }" data-scope="editor.md">
    <Teleport to="#sd-bar-tools">
      <CmdButton v-if="locked === null" cmd="md.diagram" class="icon-btn labeled insert-btn" :label="t('editor.insertView')" keep-focus><Icon name="plus" /><span>{{ t('editor.insert') }}</span></CmdButton>
      <div v-if="locked === null" v-glide-bar class="modes btn-group switch" role="group" :aria-label="t('editor.viewModes')">
        <CmdButton cmd="md.mode.edit" :label="t('common.edit')" :class="{ on: viewMode === 'edit' }" :aria-pressed="viewMode === 'edit'">{{ t('common.edit') }}</CmdButton>
        <CmdButton cmd="md.mode.read" :label="t('editor.modeRead')" :class="{ on: viewMode === 'read' }" :aria-pressed="viewMode === 'read'">{{ t('editor.modeRead') }}</CmdButton>
        <CmdButton cmd="md.mode.raw" :label="t('editor.modeRawLabel')" :class="{ on: viewMode === 'raw' }" :aria-pressed="viewMode === 'raw'">{{ t('editor.modeRaw') }}</CmdButton>
      </div>
      <CmdButton v-if="locked === null" :cmd="`md.mode.${NEXT_MODE[viewMode]}`" class="icon-btn mode-btn" :label="t('editor.modeNext', { mode: MODE_LABEL[viewMode], next: MODE_LABEL[NEXT_MODE[viewMode]] })"><Icon :name="MODE_ICON[viewMode]" /></CmdButton>
      <CmdButton cmd="app.print" class="icon-btn print-btn" :label="t('editor.print')"><Icon name="printer" /></CmdButton>
      <div ref="moreWrap" class="more-wrap" @keydown.esc.stop="moreMenu = false" @focusout="onMoreFocusOut">
        <button class="icon-btn" :class="{ on: moreMenu, 'has-mark': pageMenuMarked }" :title="page.pageActions.length ? pageMenuTitle : t('editor.moreSettings')" aria-haspopup="menu" :aria-expanded="moreMenu" @click="moreMenu = !moreMenu"><Icon name="more" /></button>
        <Transition name="sd-out" @before-leave="leaveInert">
        <div v-if="moreMenu" class="more-menu" role="menu">
          <template v-if="page.pageActions.length"><PageActions @ran="moreMenu = false" /><hr /></template>
          <template v-if="locked === null">
          <div class="mm-title">{{ t('editor.pageWidth') }}</div>
          <button role="menuitemradio" :aria-checked="!ownWidth" :disabled="viewMode === 'read'" @click="setWidth(undefined)">
            <span>{{ t('editor.widthDefault', { width: WIDTH_LABEL[getSetting('editor.pageWidth')] }) }}</span><Icon v-if="!ownWidth" name="check" :size="15" />
          </button>
          <button v-for="(_, w) in WIDTHS" :key="w" role="menuitemradio" :aria-checked="ownWidth === w" :disabled="viewMode === 'read'" @click="setWidth(w)">
            <span>{{ WIDTH_LABEL[w] }}</span><Icon v-if="ownWidth === w" name="check" :size="15" />
          </button>
          <hr />
          <div class="mm-title">{{ t('settings.editorWritingLabel') }}</div>
          <button v-for="w in WRITINGS" :key="w" role="menuitemradio" :aria-checked="getSetting('editor.writing') === w" @click="setWriting(w)">
            <span>{{ t(w === 'visual' ? 'settings.editorWritingOptVisual' : 'settings.editorWritingOptMarkdown') }}</span><Icon v-if="getSetting('editor.writing') === w" name="check" :size="15" />
          </button>
          <hr />
          <button role="menuitemcheckbox" :aria-checked="showToolbar" @click="toggleToolbar">
            <span>{{ t('editor.showToolbar') }}</span><Icon v-if="showToolbar" name="check" :size="15" />
          </button>
          </template>
          <hr v-if="locked === null" class="moved" />
          <CmdButton v-for="c in movedToMenu" :key="c" :cmd="c" :class="PHONE_MOVED.includes(c) ? 'phone-only' : 'moved'" role="menuitem" kbd @ran="moreMenu = false" />
        </div>
        </Transition>
      </div>
    </Teleport>
    <div v-if="showToolbar && viewMode !== 'read'" class="fmt">
      <div class="dd">
        <button class="tb wide" :title="t('editor.headingMenuTitle', { from: shortcut('md.paragraph'), to: shortcut('md.h3') })" @mousedown.prevent @click="headMenu = !headMenu">
          <Icon name="type" :size="15" /> {{ visual ? BLOCK_LABEL[here.block]() : t('editor.paragraph') }} <Icon name="chevron-down" :size="13" />
        </button>
        <Transition name="sd-out" @before-leave="leaveInert">
          <div v-if="headMenu" class="menu" @mouseleave="headMenu = false">
            <CmdButton cmd="md.paragraph" keep-focus kbd />
            <CmdButton cmd="md.h1" class="h1" keep-focus kbd />
            <CmdButton cmd="md.h2" class="h2" keep-focus kbd />
            <CmdButton cmd="md.h3" class="h3" keep-focus kbd />
            <template v-if="visual">
              <CmdButton cmd="md.quote" keep-focus kbd />
              <CmdButton cmd="md.codeBlock" class="mono" keep-focus kbd />
            </template>
          </div>
        </Transition>
      </div>
      <span class="div" />
      <CmdButton cmd="md.bold" class="tb" :class="{ on: visual && here.inline.has('bold') }" :aria-pressed="visual ? here.inline.has('bold') : undefined" keep-focus><Icon name="bold" /></CmdButton>
      <CmdButton cmd="md.italic" class="tb" :class="{ on: visual && here.inline.has('italic') }" :aria-pressed="visual ? here.inline.has('italic') : undefined" keep-focus><Icon name="italic" /></CmdButton>
      <CmdButton cmd="md.strike" class="tb" :class="{ on: visual && here.inline.has('strike') }" :aria-pressed="visual ? here.inline.has('strike') : undefined" keep-focus><Icon name="strike" /></CmdButton>
      <CmdButton cmd="md.code" class="tb" :class="{ on: visual && here.inline.has('code') }" :aria-pressed="visual ? here.inline.has('code') : undefined" keep-focus><Icon name="code" /></CmdButton>
      <CmdButton cmd="md.link" class="tb" :class="{ on: visual && here.inline.has('link') }" :aria-pressed="visual ? here.inline.has('link') : undefined" keep-focus><Icon name="link" /></CmdButton>
      <span class="div" />
      <CmdButton cmd="md.ul" class="tb" keep-focus><Icon name="list" /></CmdButton>
      <CmdButton cmd="md.ol" class="tb" keep-focus><Icon name="list-ordered" /></CmdButton>
      <CmdButton cmd="md.task" class="tb" keep-focus><Icon name="list-checks" /></CmdButton>
      <CmdButton cmd="md.quote" class="tb" keep-focus><Icon name="quote" /></CmdButton>
      <span class="div" />
      <CmdButton cmd="md.table" class="tb" keep-focus><Icon name="table" /></CmdButton>
      <CmdButton cmd="md.rule" class="tb" keep-focus><Icon name="minus" /></CmdButton>
      <CmdButton cmd="md.insertFile" class="tb" keep-focus><Icon name="paperclip" /></CmdButton>
    </div>
    <div class="page">
      <div ref="host" class="host" :style="{ '--sd-page-width': WIDTHS[width].page, '--sd-wide-width': hasSections ? OUTLINE_WIDE : WIDTHS[width].wide }" />
      <nav v-if="outline.length" v-glide-bar="{ active: 'button[aria-current]', axis: 'y' }" class="outline" :aria-label="t('editor.outline')">
        <div class="ol-title" aria-hidden="true">{{ t('editor.outline') }}</div>
        <button v-for="(h, i) in outline" :key="h.from" :class="`h${h.level}`" :aria-current="i === currentSection ? 'location' : undefined" @click="gotoLine(h.line)">{{ h.text }}</button>
      </nav>
    </div>
    <Transition name="sd-out-flow" @before-leave="leaveInert">
      <DiagramPicker v-if="picker" :modes="single ? ['inline'] : ['inline', 'file']" :hint="single ? undefined : t('editor.pickerHint', { dir: pageDir(file) })" @choose="onPick" @close="picker = false; ed?.view.focus()" />
    </Transition>
  </div>
</template>

<style scoped>
.md { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.page { flex: 1; min-height: 0; display: flex; container-type: inline-size; position: relative; }
.host { flex: 1; min-width: 0; overflow: hidden; container-type: inline-size; }
.host :deep(.cm-editor) { height: 100%; }
/* No fade: the bar belongs to the page, which stands at once when it opens */
.fmt { display: flex; align-items: center; gap: 1px; padding: 4px 12px 8px; flex-wrap: wrap; }
.div { width: 1px; height: 18px; background: var(--ui-border-strong); margin: 0 6px; }
.tb { display: inline-grid; place-items: center; border: 0; background: none; width: 30px; height: 30px; border-radius: var(--ui-r-m); cursor: pointer;
  color: var(--ui-muted); transition: background var(--ui-fast), color var(--ui-fast); }
.tb.wide { display: inline-flex; gap: 6px; width: auto; padding: 0 8px; font-size: 14px; }
.tb:hover { background: var(--ui-hover); color: var(--ui-text); }
.dd { position: relative; }
.menu { position: absolute; top: 100%; left: 0; z-index: 30; display: flex; flex-direction: column; background: var(--ui-raised); border-radius: var(--ui-r-l);
  padding: 4px; margin-top: 4px; width: 240px; box-shadow: var(--ui-shadow-2); animation: sd-pop var(--ui-dur-base) var(--ui-ease-snap); transform-origin: top left; }
.menu button { border: 0; background: none; text-align: left; padding: 6px 8px; border-radius: var(--ui-r-m); cursor: pointer; display: flex;
  justify-content: space-between; align-items: center; gap: 12px; }
.menu button:hover { background: var(--ui-hover); }
.menu .h1 { font-size: 18px; font-weight: 700; } .menu .h2 { font-size: 16px; font-weight: 600; } .menu .h3 { font-size: 14px; font-weight: 600; }
/* Outline in the free margin right of the page column (195 px with the gap to the scroll bar), so the column stays where it
   is in the other views; only where that margin is wide enough: 740 px column + 2 × 195 px (the sheet is 10 px narrower
   than the column of the window, so a window of 1400 px with the default tree still has it) */
.outline { position: absolute; top: 0; bottom: 0; right: 12px; width: 183px; overflow: auto; padding: 40px 4px 24px 0; display: flex; flex-direction: column; font-size: 14px; }
@container (max-width: 1129px) { .outline { display: none; } }
.ol-title { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--ui-muted); padding: 0 8px 6px 10px; }
.outline button { position: relative; border: 0; background: none; text-align: left; padding: 4px 8px 4px 10px; border-radius: var(--ui-r-m); color: var(--ui-muted); line-height: 1.4; cursor: pointer;
  transition: background var(--ui-fast), color var(--ui-fast); }
.outline button.h3 { padding-left: 22px; }
.outline button:hover { background: var(--ui-hover); color: var(--ui-text); }
/* Current section: a bar before it, as in the tree; no tint */
.outline button[aria-current] { color: var(--ui-text); font-weight: 600; }
.outline button[aria-current]::before { content: ''; position: absolute; left: var(--bar-x); top: 50%; width: 4px; height: 16px; margin-top: -8px; border-radius: 2px; background: var(--ui-accent); }
.outline button { --bar-x: 2px; }
.outline button.h3 { --bar-x: 14px; }
/* One bar glides from section to section instead (v-glide-bar, ui/motion.ts) */
.outline[data-glide] button[aria-current]::before { content: none; }
/* Parts in the header bar (via teleport) */
/* The bar is grouped Edit | View | App (App.vue); the mode switch opens the View group */
/* The mode switch is a joined group (.btn-group.switch, app.css): the active mode sheet colored with a bar below it */
.modes { margin: 0 4px 0 12px; }
.more-wrap { position: relative; }
.more-menu { position: absolute; right: 0; top: 100%; margin-top: 4px; z-index: 50; min-width: 220px; white-space: nowrap; display: flex; flex-direction: column; background: var(--ui-raised);
  border-radius: var(--ui-r-l); padding: 4px; box-shadow: var(--ui-shadow-2); animation: sd-pop var(--ui-dur-base) var(--ui-ease-snap); transform-origin: top right; }
.more-menu button:not(.page-action) { border: 0; background: none; display: flex; justify-content: space-between; align-items: center; padding: 6px 8px; border-radius: var(--ui-r-m);
  cursor: pointer; text-align: left; }
.more-menu button:hover:not(:disabled) { background: var(--ui-hover); }
.more-menu button:disabled { color: var(--ui-faint); cursor: default; }
.more-menu button:not(.page-action) .sd-icon { color: var(--ui-accent); }
.mm-title { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--ui-muted); padding: 6px 8px 2px; }
/* Tight bar (App.vue, not phones): the commands in MOVED_TO_MENU but not in PHONE_MOVED move from the bar into this menu, the mode switch gets narrower */
.more-menu :is(.moved, .phone-only), .mode-btn { display: none; }
@container sd-bar (max-width: 600px) {
  @media (min-width: 761px) {
    .insert-btn, .print-btn { display: none; }
    .more-menu .moved { display: flex; }
    .more-menu hr.moved { display: block; }
    .modes { margin: 0 2px; }
    .modes button { padding: 3px 7px; }
  }
}
/* Phones: the bar keeps the title, one mode button and this menu; everything in MOVED_TO_MENU moves into it */
@media (max-width: 760px) {
  .insert-btn, .print-btn, .modes { display: none; }
  .mode-btn { display: inline-grid; }
  .more-menu :is(.moved, .phone-only) { display: flex; }
  .more-menu hr.moved { display: block; }
}
.more-menu hr { border: 0; border-top: 1px solid var(--ui-border); margin: 4px 0; }
</style>
