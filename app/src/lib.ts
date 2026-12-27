// Library entry (`npm run build:lib` → dist-lib/dyadox-editor.js): another page mounts the whole editor into an
// element and brings its own backend (core/backend.ts), e.g. a server that keeps the docs in a database.
//
//   const { mountEditor } = await import('/editor/dyadox-editor.js');
//   const editor = await mountEditor(el, { backend, commands: [{ id: 'host.home', title: 'Home', run: () => … }] });
//   …
//   await editor.unmount();          // saves pending changes; mount again with another backend for other files
//
// The editor brings its own Vue, fonts and styles; they load with the first mount. It navigates with
// the hash of the address (#/page.md), the page keeps its path. One editor per page at a time.
//
// Extension points: `commands` appear in the command palette (Ctrl+K) and may have a shortcut. `search` adds the
// page's hits to the search (Ctrl+K). `frame` takes elements the page renders into itself (e.g. with a Vue Teleport):
// a rail left of the sidebar, a header on top of the sidebar (in place of the editor's name) and a part below the file
// tree. `actions` puts the page's entries into the "…" menu of the open file and into the file tree, for one entry or
// several selected ones; `setPanel` shows an element of the page as a side panel. `onOpen` tells the page which file is open. `run` on the mounted editor runs one of its commands, e.g. `app.quickOpen` from a search button of the page.
// `assistant` gives the AI assistant the page's model and its other documentation (ai/host.ts); without it, and without
// an AI service of the backend, there is no assistant.
// Further points follow as hosts need them; anything a single host needs stays with it.
//
// Fonts and theme as in main.ts (src/libStyles.ts). The page may use the same variables (--ui-*, --doc-*) for its frame.
import { setReadOnly, type LockAction } from './core/lock';
import { setFrameSources } from './core/frameSources';
import { setBackend, type Backend } from './core/backend';
import { loadPrefs, flushPrefs } from './core/prefs';
import { initTrust } from './core/trustPrefs';
import { forceTrust } from './core/trust';
import { setExternalAsk } from './core/external';
import { setSingle, type SingleFile } from './core/single';
import { resolveLocale, setLocale, getLocale } from './core/i18n/index';
import { fixSetting, getSetting, initSettings, onSetting, setSettingDefault } from './core/settings';
import { applyTheme, setPageColorScheme, type PageColorScheme } from './core/colorScheme';
import { setPageQuestion } from './core/writing';
import type { KeySpec } from './core/keys';
import type { Conflict } from './core/store';
import { watch } from 'vue';
import type { HostAssistant } from './ai/host';
import { host, setHost, setHostActions, type HostActions, type HostFrame, type HostPanel, type HostSearchHit } from './ui/host';

/**
 * Version of this interface (mountEditor, Backend, EditorCommand). It counts up with every change a page has to
 * follow; a page checks it before mounting and keeps its own copy of the types for exactly this version.
 * 7 was never published: it stood for the interface for local files, which came with 10.
 */
export const EDITOR_API = 10;

export type { HostAssistant as EditorAssistant, HostAssistantStatus as EditorAssistantStatus, HostPageHit as EditorPageHit } from './ai/host';
export type { PageColorScheme as EditorColorScheme } from './core/colorScheme';
export type { Backend, Change, PathText, FileEvent, TextFile, WriteBase, WriteResult, PrefKind, Prefs, PrefsStore, KeyBinding, KeyBindingStore } from './core/backend';
export type { FileEntry } from './core/store';
export type { SingleFile as EditorSingleFile } from './core/single';
export type { LockAction as EditorLockAction } from './core/lock';
export type { Conflict as EditorConflict } from './core/store';
export type { LiveConnect, LiveLink, LiveIn, LiveOut, LivePerson } from './core/live';
export type { HostFrame as EditorFrame, HostSearchHit as EditorSearchHit, HostSearch as EditorSearch, HostActions as EditorActions,
  HostPageAction as EditorPageAction, HostTreeAction as EditorTreeAction, HostTreeEntry as EditorTreeEntry, HostPanel as EditorPanel } from './ui/host';

/** A command of the page, offered in the command palette next to the editor's own. */
export interface EditorCommand {
  /** Unique, with a prefix of the page, e.g. `hub.home`. */
  id: string;
  title: string;
  /** Group in the palette and the shortcut overview. */
  category?: string;
  keys?: KeySpec;
  hint?: string;
  run(): unknown;
  enabled?(): boolean;
}

export interface MountOptions {
  backend: Backend;
  /** UI language ('de', 'en'); without it the editor's setting, then the browser's language. With it the editor offers no choice of language. */
  locale?: string;
  commands?: EditorCommand[];
  /** Hits of the page in the search, for a query that is not empty. A synchronous search runs on every keystroke
   *  (keep it fast); a promise is asked for after a short pause in typing, and an answer to an older query is dropped. */
  search?(query: string): HostSearchHit[] | Promise<HostSearchHit[]>;
  /** Elements of the page in the editor's frame. */
  frame?: HostFrame;
  /** Actions of the page for the open file and for entries of the tree (since EDITOR_API 6). */
  actions?: HostActions;
  /** What the dialog says when something is deleted, e.g. that a trash keeps it (since EDITOR_API 6). Without it: it cannot be undone. */
  deleteHint?: string;
  /** A file was opened (path in the backend), e.g. for a list of recently opened pages. */
  onOpen?(path: string): void;
  /** The address names a file that does not exist (or was deleted while open); the page may know where it went. */
  onMissing?(path: string): void;
  /**
   * Open the files for reading only, with the reason shown to the person (since EDITOR_API 3). Nothing can be changed
   * then, see core/lock.ts. Changeable later with MountedEditor.setReadOnly.
   */
  readOnly?: string | null;
  /**
   * Origins that web panels (<web-panel>) may show, e.g. `https://grafana.example.com` or `https://*.example.com`
   * (since EDITOR_API 3). Without it every https address is shown, as in the local editor; with it, other addresses
   * show a note instead. The page's Content-Security-Policy (frame-src) must allow the same.
   */
  frameSources?: string[];
  /**
   * Content of other servers in the files: web panels, pictures, players, addresses in CSS (since EDITOR_API 10). 'load'
   * shows it right away, as in the local editor; 'ask' only once the person allows that server, for files from elsewhere:
   * opening one then tells nobody. theme.css may then only set the documents' variables and the look of a status.
   */
  external?: 'load' | 'ask';
  /**
   * How a person writes who has not chosen yet (since EDITOR_API 5): visual mode or Markdown
   * (docs/30-editor-ohne-markdown.md). Without it Markdown, as in the local editor.
   */
  writingDefault?: 'visual' | 'markdown';
  /**
   * Only one file, without its folder (since EDITOR_API 10): no tree, nothing that needs other files, see
   * core/single.ts. The backend lists just this file. Once the page has the folder it mounts the editor again without this.
   */
  single?: SingleFile;
  /**
   * Scripts in the files (since EDITOR_API 10): 'ask' runs them once the person trusts the folder, as in the local editor;
   * 'never' keeps them off for good and does not offer the trust.
   */
  scripts?: 'ask' | 'never';
  /**
   * A folder without any diagram type of its own uses the shipped ones (since EDITOR_API 10), so diagrams appear in any
   * folder of the person's computer. Without it the types come only from components/. A single file always has them.
   */
  shippedTypes?: boolean;
  /**
   * The page asks the person what to do when someone else changed a file with unsaved changes (since EDITOR_API 10).
   * Called again for a newer version of the same file: the last call counts. Without it the editor shows a notice with
   * both choices.
   */
  onConflict?(conflict: Conflict): void;
  /**
   * Asks the person how they want to write (since EDITOR_API 9): called once, at the first pause after they typed in a page
   * for the first time. The answer applies at once and is saved; null keeps the mode. Only given while the question is due.
   */
  askWriting?(): Promise<'visual' | 'markdown' | null>;
  /** The page applies the color scheme (setting ui.theme) itself, everywhere (since EDITOR_API 9), see core/colorScheme.ts. */
  colorScheme?: PageColorScheme;
  /** The AI assistant over the page's own service (since EDITOR_API 8), see ai/host.ts. */
  assistant?: HostAssistant;
}

export interface MountedEditor {
  /**
   * Saves pending changes and removes the editor from the page. `discard`: without saving, because the person said so;
   * a save that already runs cannot be called back: it is waited for, and its text may still arrive (since EDITOR_API 10).
   */
  unmount(options?: { discard?: boolean }): Promise<void>;
  /**
   * Saves pending changes now, waits for saves that already run and returns the files that are still not saved; unmounting
   * would lose these. An empty list: everything is stored (since EDITOR_API 10).
   */
  save(): Promise<string[]>;
  /**
   * Something is not saved, from the first keystroke until the backend has it: it waits, is being saved, failed, was kept
   * back by the lock, met a conflict, or its file was deleted; with live editing
   * until the server confirmed it. The page needs no list of its own (since EDITOR_API 10).
   */
  pending(): boolean;
  /** The text of a file as the editor has it, also what is not saved; undefined if it is not loaded (since EDITOR_API 10). */
  textOf(path: string): string | undefined;
  /** Runs a command of the editor (as in the palette); false if it is unknown or not possible right now. */
  run(command: string): boolean;
  /**
   * Read only with this reason, or writable again with null (e.g. when the licence ran out while open). `action`: a button
   * next to it; `fileOnly`: only the open file is locked, the tree goes on showing all files (both since EDITOR_API 10).
   */
  setReadOnly(reason: string | null, action?: LockAction | null, fileOnly?: boolean): void;
  /** Shown in place of "saved", e.g. that the changes are only in this window; null = "saved" again (since EDITOR_API 10). */
  setSaveNote(note: string | null): void;
  /** Other actions, e.g. with a new title or mark (since EDITOR_API 6). */
  setActions(actions: HostActions): void;
  /** Shows this side panel, or none with null (since EDITOR_API 6). */
  setPanel(panel: HostPanel | null): void;
  /** Asks the page's assistant anew whether it can be used, e.g. after a setting changed (since EDITOR_API 8). */
  refreshAssistant(): void;
}

let mounted = false;
let localeSet = false;
let themeFollowed = false;

/** Mounts the editor into `el` (it fills the element). Resolves once the app is mounted; the files load after that. */
export async function mountEditor(el: HTMLElement, options: MountOptions): Promise<MountedEditor> {
  if (mounted) throw new Error('The editor is already mounted on this page: unmount it first');
  mounted = true;
  try {
    // Loaded as a chunk: its CSS comes with it (a stylesheet of the entry itself would not be loaded by anyone)
    await import('./libStyles');
    setBackend(options.backend);
    await loadPrefs();
    setSettingDefault('editor.writing', options.writingDefault);
    fixSetting('ui.language', !!options.locale);
    setPageColorScheme(options.colorScheme ?? null);
    setPageQuestion(options.askWriting ?? null);
    initSettings();
    // Texts are resolved once at load time (core/i18n): the language of the first mount stays.
    if (!localeSet) {
      localeSet = true;
      setLocale(resolveLocale(options.locale ?? getSetting('ui.language'), navigator.language));
    }
    applyTheme(getSetting('ui.theme'));
    if (!themeFollowed) {
      themeFollowed = true;
      onSetting('ui.theme', applyTheme);
    }
    initTrust();
    forceTrust(options.scripts === 'never' ? false : null);
    // The app's modules read their settings at load time: imported only now (as in main.ts)
    const { startApp, setShippedTypes, resetStore, startLive, flushAll, getCached, hasPending, pendingFiles, dropUnsaved, setConflictSink, nav, entryFile, defineCommands, bindCommand, runCommand, setHostAssistant, refreshHostStatus } = await import('./app');
    await resetStore();
    setSingle(options.single);
    setShippedTypes(!!options.shippedTypes);
    startLive();
    nav.stack.splice(0);
    nav.dialog = null;
    nav.missing = null;
    const commands = options.commands ?? [];
    defineCommands(commands.map((c) => ({ id: c.id, title: c.title, category: c.category ?? '', keys: c.keys, hint: c.hint })));
    const unbind = commands.map((c) => bindCommand(c.id, () => c.run(), c.enabled));
    setHost(options.frame, options.search);
    setHostActions(options.actions);
    host.deleteHint = options.deleteHint ?? '';
    host.saveNote = '';
    setConflictSink(options.onConflict);
    setFrameSources(options.frameSources);
    setExternalAsk(options.external === 'ask', [location.href, options.backend.fileUrl('x')]);
    setReadOnly(options.readOnly);
    setHostAssistant(options.assistant ?? null);
    const app = startApp(el);
    const stopOpen = options.onOpen ? watch(() => (nav.stack[0] ? entryFile(nav.stack[0]) : null), (f) => { if (f) options.onOpen!(f); }, { immediate: true }) : null;
    const stopMissing = options.onMissing ? watch(() => nav.missing?.file ?? null, (f) => { if (f) options.onMissing!(f); }, { immediate: true }) : null;
    return {
      async unmount({ discard = false } = {}) {
        // First of all: removing the lock below would save what it kept back
        if (discard) dropUnsaved();
        stopOpen?.();
        stopMissing?.();
        setHostAssistant(null);
        setPageQuestion(null);
        app.unmount();
        unbind.forEach((u) => u());
        setHost(undefined, undefined);
        setHostActions(undefined);
        host.deleteHint = '';
        host.panel = null;
        host.saveNote = '';
        setConflictSink(null);
        setReadOnly(null);
        setFrameSources(null);
        setExternalAsk(false);
        await resetStore();
        setSingle(null);
        forceTrust(null);
        await flushPrefs();
        mounted = false;
      },
      async save() {
        await flushAll();
        return pendingFiles();
      },
      textOf: getCached,
      pending: hasPending,
      run: (command) => runCommand(command),
      setReadOnly,
      setSaveNote: (note) => { host.saveNote = note ?? ''; },
      setActions: setHostActions,
      setPanel: (panel) => { host.panel = panel; },
      refreshAssistant: () => void refreshHostStatus(),
    };
  } catch (e) {
    mounted = false;
    throw e;
  }
}

/** UI language the editor uses (after the first mount). */
export function editorLocale(): string {
  return getLocale();
}
