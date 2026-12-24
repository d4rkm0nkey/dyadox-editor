// File store: holds the file list and texts, saves with a delay, distributes changes
// and shifts registered text ranges (RangeRef) when a file changes.
// Also keeps the document language of the open page (state.docLang, see updateDocLang()).
// With a live backend (core/live.ts) the texts of open files go to the server as changes instead of being saved.
import { backend, serviceUrl, type Change, type FileEvent, type TextFile } from './backend';
import { reactive, watch } from 'vue';
import { ChangeSet, Text } from '@codemirror/state';
import { diffChanges } from './textDiff';
import { LiveFiles, live, type WritingMode } from './live';
import { ext, dirname, isOutside, isPage } from './paths';
import { parseLineRange } from './codeInfo';
import { linksIn, linkProblem, makeLinkSpace, type LinkRef } from './linkCheck';
import { readFrontmatter } from './frontmatter';
import { t } from './i18n';
import { readOnly } from './lock';
import { outsideSingle, single } from './single';
import { docLang, setDocLang, resolveDocLang, parseProjectConfig, withProjectLang, PROJECT_CONFIG_FILE, DEFAULT_DOC_LANG } from './i18n/docLang';

export interface FileEntry { path: string; type: 'file' | 'dir'; /** Bytes, if the server provides them */ size?: number }

export interface RangeRef {
  file: string;
  start: number;
  end: number;
  valid: boolean;
}

/**
 * Called after a change of a file. `changes` (if known) turn the previous text into `text`: an editor applies them
 * instead of comparing texts, so its cursor keeps its place also when someone else changes several places at once.
 */
type Listener = (text: string, origin: unknown, changes?: ChangeSet) => void;

export const state = reactive({
  root: '',
  files: [] as FileEntry[],
  version: 0,           // counts up on every text change (for the link index etc.)
  saving: 0,
  error: '' as string,
  notice: '' as string,
  /**
   * Button on the notice (e.g. "Delete", "Undo"); only valid as long as `notice` is still `text`
   * and, with `step`, as long as that step is the last one in the history (undoStep). `other`: a second button;
   * `stay`: the notice does not go away by itself, because it waits for the decision
   */
  noticeAction: null as null | { text: string; label: string; run: () => void; step?: number; other?: { label: string; run: () => void }; stay?: boolean },
  canUndo: false,
  canRedo: false,
  /** Id of the step that undo would revert next (0 = none) */
  undoStep: 0,
  /** Files whose last save failed or met a conflict: their text is only in the editor (see `unsaved`) */
  unsaved: [] as string[],
  /** Those of `unsaved` that someone else changed as well: the person decides which text stays */
  conflicts: [] as string[],
  /** Files that exist but could not be read, with the reason. They are not shown as empty and never written. */
  unreadable: {} as Record<string, string>,
  /**
   * Document language of the open page ('en', 'de' …), set by updateDocLang(). Reactive, so that editors can
   * bind it, e.g. `:lang="state.docLang"` or `watch(() => state.docLang, …)`. Same value as docLang().
   */
  docLang: DEFAULT_DOC_LANG,
});

const texts = new Map<string, string>();
const loading = new Map<string, Promise<string>>();
const listeners = new Map<string, Set<Listener>>();
const anyListeners = new Set<(file: string) => void>();
const ranges = new Set<RangeRef>();
const saveTimers = new Map<string, number>();
/**
 * Files whose text here is newer than the stored one, from the first keystroke until exactly this text is stored:
 * waiting for its save or being saved, the save failed (also refused by the lock), or it met a conflict. A change from
 * outside never replaces such a text. `failed` and `conflict` stay until a save succeeds, so the state shown does not
 * say "saved" in between; the next save (typing, Mod+S, leaving, the lock going away or the next change from outside)
 * tries again. `base` is the stored text the change began with.
 */
interface Unsaved { why: 'waiting' | 'failed' | 'conflict'; base: string }
const unsaved = new Map<string, Unsaved>();

function syncUnsaved() {
  const set = (key: 'unsaved' | 'conflicts', of: (u: Unsaved) => boolean) => {
    const list = [...unsaved].filter(([, u]) => of(u)).map(([p]) => p);
    if (list.join('\n') !== state[key].join('\n')) state[key] = list;
  };
  set('unsaved', (u) => u.why !== 'waiting');
  set('conflicts', (u) => u.why === 'conflict');
}

/** The text of `path` changes and is not stored; `base` is the text before. */
function markUnsaved(path: string, base: string) {
  if (!unsaved.has(path)) unsaved.set(path, { why: 'waiting', base });
}
function setWhy(path: string, why: Unsaved['why']) {
  unsaved.set(path, { why, base: unsaved.get(path)?.base ?? texts.get(path) ?? '' });
  syncUnsaved();
}
/** Nothing of `path` waits any more: it is stored, or its text is dropped on purpose. */
function clearUnsaved(path: string) {
  clearTimeout(saveTimers.get(path));
  saveTimers.delete(path);
  missed.delete(path);
  if (!unsaved.delete(path)) return;
  syncUnsaved();
  // Decided: the question goes
  if (state.notice === t('content.storeConflict', { path })) state.notice = '';
}
const hasOwnText = (path: string) => unsaved.has(path);
/** Something is not saved yet: it waits, is being saved, or the save failed. */
export const hasPending = () => unsaved.size > 0 || liveFiles.unsentPaths().length > 0;
/** Changed outside while an own text was not saved: looked at again once it is (the event may have been about a later version). */
const missed = new Set<string>();
/** Files deleted outside the app: saving does not write them again until they come back or are created anew (createFile). */
const deletedOutside = new Set<string>();
/**
 * Version of each text as it was loaded or last saved, if the backend has versions (core/backend.ts). A save passes it
 * on, so a change by someone else in between ends in a conflict instead of being overwritten.
 */
const versions = new Map<string, string>();

function keepVersion(path: string, version: string | undefined) {
  if (version) versions.set(path, version);
}

export const TEXT_EXT = new Set(['.md', '.viz', '.css', '.json', '.txt', '.html', '.js']);

export async function loadFiles() {
  let j: { root: string; files: FileEntry[] };
  try {
    j = await backend().listFiles();
  } catch (e) {
    state.error = t('content.storeFilesUnavailable', { message: (e as Error).message });
    return;
  }
  state.root = j.root;
  state.files = j.files;
  // Project settings (dyadox.yaml in the documentation folder): load once, then kept up to date like any text
  if (hasFile(PROJECT_CONFIG_FILE) && !texts.has(PROJECT_CONFIG_FILE)) {
    await getText(PROJECT_CONFIG_FILE);
    updateDocLang(docLangPath);
  }
}

export function hasFile(path: string) {
  return state.files.some((f) => f.path === path && f.type === 'file');
}
export function hasDir(path: string) {
  return path === '' || state.files.some((f) => f.path === path && f.type === 'dir');
}

export function getCached(path: string): string | undefined {
  return texts.get(path);
}

/** Puts a text into the cache without saving it (embed bundle, src/embed.ts: files come from addresses, not from a docs folder). */
export function cacheText(path: string, text: string) {
  texts.set(path, text);
}

export async function getText(path: string): Promise<string> {
  if (texts.has(path)) return texts.get(path)!;
  if (loading.has(path)) return loading.get(path)!;
  // Not read again and again by everything that wants its text: retryRead or a change of the file does
  if (path in state.unreadable) return '';
  const p: Promise<string> = backend().readText(path).then((file) => {
    if (loading.get(path) !== p) return texts.get(path) ?? '';
    loading.delete(path);
    if (!texts.has(path)) {
      texts.set(path, file?.text ?? '');
      keepVersion(path, file?.version);
    }
    liveFiles.loaded(path);
    return texts.get(path)!;
  }, (e) => {
    if (loading.get(path) !== p) return texts.get(path) ?? '';
    loading.delete(path);
    // Only a file that does not exist counts as empty. This one has a text nobody here knows: it must not look empty,
    // and nothing may be written over it.
    if (!texts.has(path)) state.unreadable[path] = (e as Error).message;
    return texts.get(path) ?? '';
  });
  loading.set(path, p);
  return p;
}

/** Reads a file again that could not be read. True if it is readable now. */
export async function retryRead(path: string): Promise<boolean> {
  if (!(path in state.unreadable)) return true;
  loading.delete(path);
  delete state.unreadable[path];
  await getText(path);
  if (path in state.unreadable) return false;
  notify(path, 'external');
  return true;
}

/** Loads all Markdown and viz texts (for the link index, renaming). */
export async function loadAllTexts() {
  const wanted = state.files.filter((f) => f.type === 'file' && (ext(f.path) === '.md' || ext(f.path) === '.viz') && !texts.has(f.path));
  const b = backend();
  // Many files at once: one request if the backend can (the texts it sends that are not loaded yet are kept)
  if (wanted.length > 1 && b.readTexts) {
    try {
      for (const file of await b.readTexts()) {
        if (texts.has(file.path) || loading.has(file.path)) continue;
        texts.set(file.path, file.text);
        delete state.unreadable[file.path];
        keepVersion(file.path, file.version);
      }
    } catch { /* falls back to reading file by file */ }
  }
  await Promise.all(wanted.map((f) => getText(f.path)));
  state.version++;
}

export function subscribe(path: string, fn: Listener): () => void {
  if (!listeners.has(path)) listeners.set(path, new Set());
  listeners.get(path)!.add(fn);
  return () => listeners.get(path)?.delete(fn);
}

export function subscribeAny(fn: (file: string) => void): () => void {
  anyListeners.add(fn);
  return () => anyListeners.delete(fn);
}

function notify(path: string, origin: unknown, changes?: ChangeSet) {
  const text = texts.get(path) ?? '';
  for (const l of listeners.get(path) ?? []) l(text, origin, changes);
  for (const l of anyListeners) l(path);
  state.version++;
  // `lang:` in the front matter of the open page or in dyadox.yaml may have changed
  if (path === docLangPath || path === PROJECT_CONFIG_FILE) updateDocLang(docLangPath);
}

export function trackRange(file: string, start: number, end: number): RangeRef {
  const r: RangeRef = { file, start, end, valid: true };
  ranges.add(r);
  return r;
}
export function untrackRange(r: RangeRef) {
  ranges.delete(r);
}

/** Shifts the ranges of `file` by every changed range of `changes`, from the last to the first. */
function mapRangesBy(file: string, changes: ChangeSet) {
  const parts: [number, number, number][] = [];
  changes.iterChangedRanges((fromA, toA, fromB, toB) => parts.push([fromA, toA, toB - fromB]));
  for (let i = parts.length - 1; i >= 0; i--) mapRanges(file, parts[i][0], parts[i][1], parts[i][0] + parts[i][2]);
}

function mapRanges(file: string, from: number, oldEnd: number, newEnd: number) {
  const delta = newEnd - oldEnd;
  for (const r of ranges) {
    if (r.file !== file) continue;
    if (r.start >= oldEnd && !(r.start === from && oldEnd === from)) r.start += delta;
    else if (r.start > from) { r.start = from; r.valid = false; }
    if (r.end >= oldEnd) r.end += delta;
    else if (r.end > from) r.end = newEnd;
  }
}

let readOnlyNoticeAt = 0;

/**
 * True while read only (core/lock.ts): a change to a file is refused, and the notice names the reason (at most every
 * few seconds, so dragging in a diagram does not flood the toasts).
 */
export function refusedReadOnly(): boolean {
  if (readOnly.value === null) return false;
  const now = Date.now();
  if (now - readOnlyNoticeAt > 4000) {
    readOnlyNoticeAt = now;
    state.notice = t('content.storeReadOnly', { reason: readOnly.value });
  }
  return true;
}

function readOnlyError(): Error {
  return new Error(t('content.storeReadOnly', { reason: readOnly.value ?? '' }));
}

/** The notice that something needs the folder of the only file (core/single.ts), with a button if the page can ask for it. */
export function noticeNeedsFolder(): string {
  const text = t('content.storeNeedsFolder');
  const open = single.value?.openFolder;
  state.noticeAction = open ? { text, label: t('content.storeOpenFolder'), run: () => open() } : null;
  state.notice = text;
  return text;
}

/** With a single file no other file is written, renamed or deleted: the notice says why, the error stops the caller. */
function assertHasFolder(...paths: string[]) {
  if (paths.some(outsideSingle)) throw new Error(noticeNeedsFolder());
}

/** A file whose text could not be read is not changed: what is written would take the place of a text nobody saw. */
function refusedUnreadable(path: string): boolean {
  if (!(path in state.unreadable)) return false;
  const now = Date.now();
  if (now - readOnlyNoticeAt > 4000) {
    readOnlyNoticeAt = now;
    state.notice = unreadableText(path);
  }
  return true;
}
const unreadableText = (path: string) => t('content.storeUnreadable', { path, reason: state.unreadable[path] });

/** The server of live editing lets this person only read `path` (another space role than the editor's lock). */
function refusedLive(path: string): boolean {
  if (liveFiles.canEdit(path)) return false;
  const now = Date.now();
  if (now - readOnlyNoticeAt > 4000) {
    readOnlyNoticeAt = now;
    state.notice = t('content.storeLiveReadOnly', { path });
  }
  return true;
}

/**
 * New whole text of a file. The change is found line by line and within lines (core/textDiff.ts); `hint` are the
 * changes if the caller knows them (an editor's own transaction), used if they fit the texts.
 */
export function setText(path: string, text: string, origin?: unknown, hint?: ChangeSet) {
  if (refusedReadOnly() || refusedUnreadable(path) || refusedLive(path)) return;
  const old = texts.get(path) ?? '';
  if (old === text) return;
  const changes = hint && hint.length === old.length && hint.newLength === text.length ? hint : diffChanges(old, text);
  record(path, texts.has(path) || hasFile(path) ? old : null, text, origin, changes);
  commit(path, text, changes, origin);
}

/** Replaces exactly one range. Ranges that span exactly this range grow with it. */
export function replaceRange(path: string, start: number, end: number, insert: string, origin?: unknown) {
  if (refusedReadOnly() || refusedUnreadable(path) || refusedLive(path)) return;
  const old = texts.get(path) ?? '';
  const text = old.slice(0, start) + insert + old.slice(end);
  if (text === old) return;
  const changes = ChangeSet.of({ from: start, to: end, insert }, old.length);
  record(path, old, text, origin, changes);
  commit(path, text, changes, origin);
}

/** An own change: ranges follow, a live file sends it, any other file is saved shortly after. */
function commit(path: string, text: string, changes: ChangeSet, origin: unknown) {
  mapRangesBy(path, changes);
  const old = texts.get(path) ?? '';
  texts.set(path, text);
  if (!liveFiles.change(path, changes)) scheduleSave(path, old);
  notify(path, origin, changes);
}

/** A change of someone else to a live file (or the merge after opening it): ranges and history follow. */
function applyRemote(path: string, text: string, changes: ChangeSet) {
  const old = texts.get(path) ?? '';
  if (changes.length !== old.length) changes = diffChanges(old, text);
  mapRangesBy(path, changes);
  rebaseHistory(path, changes);
  texts.set(path, text);
  notify(path, 'remote', changes);
}

// ---------------------------------------------------------------------------------------------
// Live editing (core/live.ts): the store keeps the texts, the module talks to the server.

const liveFiles = new LiveFiles({
  text: (path) => texts.get(path),
  stored: (path) => unsaved.get(path)?.base,
  apply: applyRemote,
  moved(from, to) {
    moveLoaded(from, to);
    void loadFiles();
    state.version++;
  },
  gone(path, reason) {
    state.notice = t(reason === 'access' ? 'content.storeLiveAccess' : 'content.storeLiveDeleted', { path });
  },
  released: (path) => void refreshVersion(path),
  fallback(paths) {
    for (const path of paths) scheduleSave(path);
  },
  problem(path, code) {
    state.error = t('content.storeLiveRefused', { path, code });
  },
});

/** Connection, people per file and unconfirmed changes of live editing (reactive, for the UI). */
export { live };

/** Starts live editing if the backend has it (lib.ts, after resetStore). */
export function startLive() {
  liveFiles.start(backend().live);
}

/** The files shown in an editor right now: they are edited live (App.vue). Others are saved as before. */
export function followLive(paths: string[]) {
  liveFiles.follow(paths.filter((p) => TEXT_EXT.has(ext(p)) && hasFile(p)));
  // What was not saved yet goes to the server as a change of the live file (LiveHooks.stored)
  for (const path of [...unsaved.keys()]) if (liveFiles.has(path)) clearUnsaved(path);
}

/** The own selection in `path` and how the person writes, for the cursors other people see. */
export function liveCursor(path: string, ranges: { anchor: number; head: number }[], mode?: WritingMode) {
  liveFiles.cursor(path, ranges, mode);
}

/**
 * A file that was live is saved as before again: its version (e.g. an ETag) is read anew, and with it the text if
 * someone changed it since.
 */
async function refreshVersion(path: string) {
  const file = await backend().readText(path).catch(() => null);
  if (!file || liveFiles.has(path) || !texts.has(path)) return;
  keepVersion(path, file.version);
  const old = texts.get(path)!;
  if (file.text === old || hasOwnText(path)) return;
  const changes = diffChanges(old, file.text);
  mapRangesBy(path, changes);
  rebaseHistory(path, changes);
  texts.set(path, file.text);
  notify(path, 'external', changes);
}

/** `base`: the text before the change, if this is the first one since the last save. */
function scheduleSave(path: string, base = texts.get(path) ?? '') {
  markUnsaved(path, base);
  clearTimeout(saveTimers.get(path));
  saveTimers.set(path, window.setTimeout(() => saveNow(path), 350));
}

const saves = new Map<string, Promise<void>>();

/** Files are being renamed: a save would write to the old name. */
let moving: Promise<unknown> | null = null;

/**
 * Without versions (the local editor) nobody notices that a save replaces the text of someone else. So before one that
 * comes after a failure or after an event about the file, the stored text is compared with the one the change began with.
 * True: the file is as expected. False: it was changed, the person is asked.
 */
async function unchangedOutside(path: string): Promise<boolean> {
  const u = unsaved.get(path)!;
  if (versions.has(path) || anew.has(path) || (u.why === 'waiting' && !missed.has(path))) return true;
  const file = await backend().readText(path);
  missed.delete(path);
  if (!file || file.text === unsaved.get(path)?.base || file.text === texts.get(path)) return true;
  if (!unsaved.has(path)) return false;
  setWhy(path, 'conflict');
  showConflict(path, { message: '' }, true);
  return false;
}

/** Saves of one file run one after the other: each builds on the version the one before got. `overwrite`: the version (or, without versions, whatever is stored) to save over on purpose. */
export function saveNow(path: string, overwrite?: string | true): Promise<void> {
  clearTimeout(saveTimers.get(path));
  saveTimers.delete(path);
  const run = saves.get(path)?.then(() => saveOnce(path, overwrite)) ?? saveOnce(path, overwrite);
  saves.set(path, run);
  return run.finally(() => { if (saves.get(path) === run) saves.delete(path); });
}

async function saveOnce(path: string, overwrite?: string | true) {
  if (moving) await moving;
  // The save before may have stored this text already
  if (!unsaved.has(path)) return;
  // A live file is saved by the server with every confirmed change
  if (liveFiles.has(path)) { clearUnsaved(path); return; }
  if (!texts.has(path)) { clearUnsaved(path); return; }
  // Deleted outside: this text is only here now. It is saved once the file is back (connectEvents) or created again.
  if (deletedOutside.has(path)) { setWhy(path, 'failed'); return; }
  if (readOnly.value !== null) { setWhy(path, 'failed'); return; }
  state.saving++;
  try {
    if (overwrite === undefined && !await unchangedOutside(path)) return;
    const body = texts.get(path);
    if (body === undefined || !unsaved.has(path)) return;
    // The version the change is based on; `overwrite` is the other version after a conflict, saved over on purpose.
    const result = await backend().writeText(path, body, { version: typeof overwrite === 'string' ? overwrite : versions.get(path), exists: hasFile(path) && !anew.has(path) });
    if (!result.ok) {
      // Decided or dropped while the save ran: nothing to ask
      if (!unsaved.has(path)) return;
      setWhy(path, 'conflict');
      showConflict(path, result);
      return;
    }
    anew.delete(path);
    keepVersion(path, result.version);
    if (!unsaved.has(path)) return;
    // Typing went on: that text waits for its own save, now based on this one
    if (texts.get(path) !== body) { unsaved.set(path, { why: 'waiting', base: body }); syncUnsaved(); }
    else {
      const look = missed.has(path);
      clearUnsaved(path);
      if (look) void takeOutside(path);
    }
    if (!state.files.some((f) => f.path === path)) await loadFiles();
  } catch (e) {
    if (!unsaved.has(path)) return;
    setWhy(path, 'failed');
    state.error = t('content.storeSaveFailed', { path, message: (e as Error).message });
  } finally {
    state.saving--;
  }
}

// Writable again: what the lock kept from being saved
watch(readOnly, (reason) => { if (reason === null) for (const [path, u] of [...unsaved]) if (u.why === 'failed') void saveNow(path); });

/** What a conflict offers to the page that embeds the editor (lib.ts), in place of the notice. */
export interface Conflict {
  path: string;
  /** Saves the text of the editor over the other version. */
  keepMine(): void;
  /** Shows the other version in place of the text of the editor; undo brings that back. */
  takeTheirs(): void;
}
let conflictSink: ((c: Conflict) => void) | null = null;
export function setConflictSink(sink: ((c: Conflict) => void) | null | undefined) {
  conflictSink = sink ?? null;
}

/**
 * Shows the stored text of a file in place of the own one that is not saved. One step in the history: undo brings the
 * own text back (and saves it over the other then, because the person saw both).
 */
export async function takeTheirs(path: string) {
  let file: TextFile | null;
  try {
    file = await backend().readText(path);
  } catch (e) {
    state.error = t('content.storeReadFailed', { path, message: (e as Error).message });
    return;
  }
  // Deleted in the meantime: the own text is the only one left
  if (!file) return;
  clearUnsaved(path);
  keepVersion(path, file.version);
  const own = texts.get(path) ?? '';
  if (own === file.text) return;
  const changes = diffChanges(own, file.text);
  mapRangesBy(path, changes);
  texts.set(path, file.text);
  recordStep(path, own, file.text);
  notify(path, 'theirs', changes);
  const text = t('content.storeTheirsLoaded', { path });
  state.noticeAction = { text, label: t('editor.undo'), run: () => void undo(), step: state.undoStep };
  state.notice = text;
}

/** A text as someone else saved it takes the place of the loaded one. False if it is the same. */
function replaceLoaded(path: string, file: TextFile): boolean {
  keepVersion(path, file.version);
  if (file.text === texts.get(path)) return false;
  for (const rr of ranges) if (rr.file === path) rr.valid = false;
  clearHistory();
  texts.set(path, file.text);
  return true;
}

/**
 * Someone else changed the file since it was loaded or created it in the meantime.
 * The own text stays in the editor; the button saves it over the other version.
 */
function showConflict(path: string, conflict: { current?: string; message: string }, noVersions = false) {
  const current = conflict.current ?? (noVersions || undefined);
  if (conflictSink && current) {
    conflictSink({ path, keepMine: () => void saveNow(path, current), takeTheirs: () => void takeTheirs(path) });
    return;
  }
  const text = t('content.storeConflict', { path });
  const theirs = { label: t('content.storeConflictTheirs'), run: () => { void takeTheirs(path); } };
  state.noticeAction = current
    ? { text, label: t('content.storeConflictOverwrite'), run: () => { void saveNow(path, current); }, other: theirs, stay: true }
    : { text, ...theirs, stay: true };
  state.notice = text;
  if (!current) state.error = t('content.storeSaveFailed', { path, message: conflict.message });
}

/** Saves everything that waits and tries again what failed. Resolves once no save runs any more. */
export async function flushAll() {
  await Promise.all([...unsaved.keys()].map((p) => saveNow(p)));
  // Typed while that ran (a slow save); what failed is not tried twice
  for (let i = 0; i < 5; i++) {
    const typed = [...unsaved].filter(([, u]) => u.why === 'waiting').map(([p]) => p);
    if (!typed.length) break;
    await Promise.all(typed.map((p) => saveNow(p)));
  }
  await liveFiles.flush();
}
/** The files whose text is not stored, whatever the reason. */
export const pendingFiles = () => [...new Set([...unsaved.keys(), ...liveFiles.unsentPaths()])];

/** Gives up what is not saved, because the person said so: nothing of it is written any more. */
export function dropUnsaved() {
  for (const path of [...unsaved.keys()]) clearUnsaved(path);
  liveFiles.stop();
}

/** Files created here whose first save has not succeeded: nothing to overwrite, whatever the file list still says. */
const anew = new Set<string>();

export async function createFile(path: string, text: string) {
  if (readOnly.value !== null) throw readOnlyError();
  assertHasFolder(path);
  if (path in state.unreadable) throw new Error(unreadableText(path));
  // A new file is based on no version, also when there was one before that is gone (deleted outside, then created again)
  if (deletedOutside.delete(path) || !hasFile(path)) {
    versions.delete(path);
    anew.add(path);
  }
  record(path, null, text, 'create');
  markUnsaved(path, '');
  texts.set(path, text);
  await saveNow(path);
  await loadFiles();
  notify(path, 'create');
}

export const removePath = (path: string) => removePaths([path]);

/** Several files and folders: with Backend.apply in one call, all or none, otherwise one by one. */
export async function removePaths(paths: string[]) {
  if (!paths.length) return;
  if (readOnly.value !== null) throw readOnlyError();
  assertHasFolder(...paths);
  await flushAll();
  const b = backend();
  try {
    if (b.apply && paths.length > 1) await b.apply(paths.map((path) => ({ op: 'remove', path })));
    else for (const path of paths) await b.remove(path);
  } catch (e) {
    // One by one, some may be gone already: the list shows what is left
    if (!b.apply && paths.length > 1) await loadFiles();
    throw e;
  }
  for (const k of [...texts.keys()]) {
    if (paths.some((path) => k === path || k.startsWith(path + '/'))) {
      clearUnsaved(k);
      texts.delete(k);
      versions.delete(k);
    }
  }
  await loadFiles();
  state.version++;
}

export async function renamePath(from: string, to: string) {
  if (readOnly.value !== null) throw readOnlyError();
  assertHasFolder(from, to);
  await flushAll();
  await renameStored(from, to);
  await loadFiles();
  state.version++;
}

/** Renames in the backend and here; saves wait until both know the new name. */
async function renameStored(from: string, to: string) {
  const run = (moving ?? Promise.resolve()).then(async () => {
    await backend().rename(from, to);
    moveLoaded(from, to);
  });
  const done = run.catch(() => {});
  moving = done;
  try { await run; } finally { if (moving === done) moving = null; }
}

/** One rename after the other, for a backend that cannot do them at once. If one fails, those before it are taken back. */
async function renameAll(moves: { from: string; to: string }[]) {
  await flushAll();
  const done: { from: string; to: string }[] = [];
  try {
    for (const m of moves) { await renameStored(m.from, m.to); done.unshift(m); }
  } catch (e) {
    const left: string[] = [];
    for (const m of done) await renameStored(m.to, m.from).catch(() => left.push(m.to));
    if (left.length) throw new Error(t('content.storeMoveHalf', { message: (e as Error).message, paths: left.join(', ') }), { cause: e });
    throw e;
  } finally {
    await loadFiles();
    state.version++;
  }
}

/**
 * Renames and rewritten texts as one step (ops.ts relocate): with Backend.apply in one call, all or none, otherwise
 * rename by rename and file by file. `updates`: new path → new text; `base`: the path the text was loaded under.
 */
export async function moveWithTexts(moves: { from: string; to: string }[], updates: { path: string; base: string; text: string }[]) {
  if (readOnly.value !== null) throw readOnlyError();
  assertHasFolder(...moves.flatMap((m) => [m.from, m.to]), ...updates.map((u) => u.path));
  const b = backend();
  if (!b.apply) {
    await renameAll(moves);
    for (const u of updates) {
      setText(u.path, u.text, 'relocate');
      await saveNow(u.path);
    }
    return;
  }
  await flushAll();
  // A live file has no version to write on: it gets its new text as a live change after the renames.
  const liveUpdates = updates.filter((u) => liveFiles.has(u.base));
  const changes: Change[] = [
    ...moves.map((m) => ({ op: 'rename' as const, ...m })),
    ...updates.filter((u) => !liveUpdates.includes(u)).map((u) => ({ op: 'write' as const, path: u.path, text: u.text, version: versions.get(u.base) })),
  ];
  const { versions: written } = await b.apply(changes);
  for (const m of moves) moveLoaded(m.from, m.to);
  for (const u of updates) {
    if (liveUpdates.includes(u)) {
      setText(u.path, u.text, 'relocate');
      continue;
    }
    const old = texts.get(u.path);
    texts.set(u.path, u.text);
    keepVersion(u.path, written[u.path]);
    notify(u.path, 'relocate', old !== undefined ? diffChanges(old, u.text) : undefined);
  }
  await loadFiles();
  state.version++;
}

/** Texts, versions and tracked ranges of a renamed file or folder follow it. */
function moveLoaded(from: string, to: string) {
  for (const k of [...texts.keys()]) {
    if (k === from || k.startsWith(from + '/')) {
      const nk = to + k.slice(from.length);
      texts.set(nk, texts.get(k)!);
      texts.delete(k);
      // Same content: the version moves along (a backend whose version depends on the path sends a new one in its event)
      const version = versions.get(k);
      versions.delete(k);
      if (version) versions.set(nk, version);
      // Typed while the rename ran: the text goes to the new name
      const u = unsaved.get(k);
      clearUnsaved(k);
      if (u) {
        unsaved.set(nk, u);
        if (u.why === 'waiting') scheduleSave(nk);
        syncUnsaved();
      }
    }
  }
  for (const r of ranges) if (r.file === from) r.file = to;
  liveFiles.renamed(from, to);
}

/** Removes the folder `dir` and its parents as long as they are empty. */
async function removeEmptyDirs(dir: string) {
  for (let d = dir; d && !state.files.some((f) => f.path.startsWith(d + '/')); d = dirname(d)) await removePath(d);
}

export async function makeDir(path: string) {
  if (readOnly.value !== null) throw readOnlyError();
  assertHasFolder(path);
  await backend().mkdir(path);
  await loadFiles();
}

// ---------------------------------------------------------------------------------------------
// History for undo/redo (app wide, across all files and editors)
//
// A step can span several files (e.g. diagram + layout.json). Merged into one step are:
// - everything inside transact(...)
// - changes shortly after each other (< 120 ms), e.g. creating an id + saving a position; not into a
//   finished transact step, so that typing right after replacing is not undone with it
// - typing in the same editor in the same file (pauses < 900 ms, at most 5 s per step)

/**
 * A file's part of a step. `edit`: the file existed before and after the step; `changes` apply to the current text and
 * give the text the step goes to: the text before it on the undo stack, after it on the redo stack. Changes of other
 * people are mapped into them (rebaseHistory), so undo takes back only the own change, also when others changed the
 * file since. `exists`: the file was created or deleted in the step (null = it does not exist).
 */
type FileChange = { kind: 'edit'; changes: ChangeSet } | { kind: 'exists'; before: string | null; after: string | null };
/** Rename of a (binary) file that belongs to the step (e.g. attachment named after inserting) */
interface Rename { from: string; to: string }
interface Step { id: number; files: Map<string, FileChange>; origin: unknown; start: number; time: number; renames?: Rename[] }

const undoStack: Step[] = [];
const redoStack: Step[] = [];
let applying = false;
let group: Step | null = null;
let groupDepth = 0;
let lastId = 0;

const docOf = (text: string) => Text.of(text.split('\n'));

function syncFlags() {
  state.canUndo = undoStack.length > 0;
  state.canRedo = redoStack.length > 0;
  state.undoStep = undoStack[undoStack.length - 1]?.id ?? 0;
}

/** Files whose changes should not go into the history right now (pauseHistory) */
const paused = new Set<string>();

/**
 * Temporarily do not record changes to `path`. Afterwards the caller creates a summarizing step with
 * recordStep() (editors/media.ts: typing the attachment name + renaming the file).
 */
export function pauseHistory(path: string) { paused.add(path); }
export function resumeHistory(path: string) { paused.delete(path); }

/** Creates a step with text before/after and the renames belonging to it (already carried out). */
export function recordStep(path: string, before: string, after: string, renames: Rename[] = []) {
  if (before === after && !renames.length) return;
  const now = Date.now();
  const back = diffChanges(before, after).invert(docOf(before));
  // own step: do not merge with the next typing (time lies outside the 120 ms)
  undoStack.push({ id: ++lastId, files: new Map([[path, { kind: 'edit', changes: back }]]), origin: 'rename', start: now, time: now - 1000, renames });
  if (undoStack.length > 500) undoStack.shift();
  redoStack.length = 0;
  syncFlags();
}

/** The part of a new step for a change from `before` to `after` (`changes` between them if both exist). */
function entryOf(before: string | null, after: string | null, changes?: ChangeSet): FileChange {
  if (before === null || after === null) return { kind: 'exists', before, after };
  return { kind: 'edit', changes: (changes ?? diffChanges(before, after)).invert(docOf(before)) };
}

/** Adds a later change of the same file to a step's part. */
function merged(f: FileChange, before: string | null, after: string | null, changes?: ChangeSet): FileChange {
  if (f.kind === 'exists') return { ...f, after };
  if (before === null) return f;
  // Edited and then deleted in one step: undo brings back the text from before the step
  if (after === null) return { kind: 'exists', before: f.changes.apply(docOf(before)).toString(), after: null };
  return { kind: 'edit', changes: (changes ?? diffChanges(before, after)).invert(docOf(before)).compose(f.changes) };
}

function record(path: string, before: string | null, after: string | null, origin: unknown, changes?: ChangeSet) {
  if (applying || origin === 'external' || paused.has(path)) return;
  const now = Date.now();
  const add = (step: Step) => {
    const f = step.files.get(path);
    step.files.set(path, f ? merged(f, before, after, changes) : entryOf(before, after, changes));
    step.time = now;
  };
  if (group) { add(group); return; }
  const last = undoStack[undoStack.length - 1];
  const typing = last && origin !== undefined && typeof origin === 'symbol' && origin === last.origin
    && last.files.size === 1 && last.files.has(path) && now - last.time < 900 && now - last.start < 5000;
  if (last && ((now - last.time < 120 && last.origin !== 'transact') || typing)) add(last);
  else {
    undoStack.push({ id: ++lastId, files: new Map([[path, entryOf(before, after, changes)]]), origin, start: now, time: now });
    if (undoStack.length > 500) undoStack.shift();
  }
  redoStack.length = 0;
  syncFlags();
}

/**
 * Someone else changed `path` by `m` (applies to the current text). Every step of both stacks that edits the file is
 * moved over it, newest first: each step's changes and the remaining change of the other then fit again.
 */
function rebaseHistory(path: string, m: ChangeSet) {
  for (const steps of [group ? [...undoStack, group] : undoStack, redoStack]) {
    let other = m;
    for (let i = steps.length - 1; i >= 0; i--) {
      const f = steps[i].files.get(path);
      if (!f) continue;
      // Created or deleted in this step: what lies before it was another file
      if (f.kind === 'exists' || f.changes.length !== other.length) break;
      const mapped = f.changes.map(other);
      other = other.map(f.changes, true);
      steps[i].files.set(path, { kind: 'edit', changes: mapped });
    }
  }
}

/** Runs several changes as one step. */
export async function transact<T>(fn: () => Promise<T> | T): Promise<T> {
  if (groupDepth++ === 0) group = { id: ++lastId, files: new Map(), origin: 'transact', start: Date.now(), time: Date.now() };
  try {
    return await fn();
  } finally {
    if (--groupDepth === 0) {
      const g = group!;
      group = null;
      if (g.files.size) {
        undoStack.push(g);
        redoStack.length = 0;
        syncFlags();
      }
    }
  }
}

export function clearHistory() {
  undoStack.length = 0;
  redoStack.length = 0;
  syncFlags();
}

/** Carries out a step (to the text before it when undoing) and returns it for the other stack. */
async function applyStep(step: Step, dir: 'before' | 'after'): Promise<Step> {
  applying = true;
  const back = new Map<string, FileChange>();
  try {
    // Renames first (reversed when undoing), then the texts match the file names again
    const renames = dir === 'before' ? [...(step.renames ?? [])].reverse().map((r) => ({ from: r.to, to: r.from })) : step.renames ?? [];
    for (const r of renames) {
      if (hasFile(r.from) && !hasFile(r.to)) await renamePath(r.from, r.to).catch((e) => { state.error = t('content.storeRenameFailed', { message: (e as Error).message }); });
    }
    for (const [path, ch] of step.files) {
      if (ch.kind === 'edit') {
        const cur = texts.get(path) ?? '';
        if (ch.changes.length !== cur.length) continue;
        const doc = docOf(cur);
        back.set(path, { kind: 'edit', changes: ch.changes.invert(doc) });
        setText(path, ch.changes.apply(doc).toString(), 'history', ch.changes);
        continue;
      }
      back.set(path, ch);
      const target = ch[dir];
      if (target === null) {
        if (hasFile(path)) await removePath(path);
        clearUnsaved(path);
        texts.delete(path);
        notify(path, 'history');
      } else if (!hasFile(path) && !texts.has(path)) {
        await createFile(path, target);
      } else {
        setText(path, target, 'history');
      }
    }
    await flushAll();
    // Also clean up folders that became empty through the removal
    for (const [path, ch] of step.files) if (ch.kind === 'exists' && ch[dir] === null) await removeEmptyDirs(dirname(path));
  } finally {
    applying = false;
  }
  return { ...step, files: back };
}

export async function undo() {
  if (!undoStack.length || refusedReadOnly()) return;
  const step = undoStack.pop()!;
  redoStack.push(await applyStep(step, 'before'));
  syncFlags();
}

export async function redo() {
  if (!redoStack.length || refusedReadOnly()) return;
  const step = redoStack.pop()!;
  undoStack.push(await applyStep(step, 'after'));
  syncFlags();
}

// ---------------------------------------------------------------------------------------------
// Changes from outside (Obsidian, Git, editor)

/** File event from outside (e.g. for detecting renames, linkWatch.ts). */
export type FsListener = (event: string, path: string, own: boolean) => void;
const fsListeners = new Set<FsListener>();
export function onFsEvent(fn: FsListener): () => void {
  fsListeners.add(fn);
  return () => fsListeners.delete(fn);
}

/** Shows a file as it was changed outside, set by connectEvents: which files are open. */
let isShown: (path: string) => boolean = () => false;
const others = new Set<string>();
let othersNotice = '';

/** Loads the stored text of a file that was changed outside, unless there is an own text that is not saved. */
async function takeOutside(path: string) {
  for (;;) {
    const before = texts.get(path);
    if (before === undefined || hasOwnText(path)) return;
    const version = versions.get(path);
    const file = await backend().readText(path).catch(() => null);
    if (!file) return;
    if (hasOwnText(path)) { missed.add(path); return; }
    // Typed and saved while reading: what was read is older than that
    if (texts.get(path) !== before || versions.get(path) !== version) continue;
    if (!replaceLoaded(path, file)) return;
    if (isShown(path)) state.notice = t('content.storeChangedOutside', { path });
    else {
      if (state.notice !== othersNotice) others.clear();
      others.add(path);
      state.notice = othersNotice = t('content.storeChangedOutsideOthers', { n: others.size, path });
    }
    notify(path, 'external');
    return;
  }
}

/**
 * Follows changes from outside (core/backend.ts, subscribe). `isOpen`: whether the file is shown right now; changes to
 * other files are counted in one notice. Returns a function that stops following.
 */
export function connectEvents(isOpen: (path: string) => boolean): () => void {
  let listTimer = 0;
  isShown = isOpen;
  const onEvent = async ({ event, path, own, version }: FileEvent) => {
    for (const l of fsListeners) l(event, path, own);
    if (event === 'unlink' && !own) deletedOutside.add(path);
    else deletedOutside.delete(path);
    if (event === 'add' || event === 'unlink' || event === 'addDir' || event === 'unlinkDir') {
      clearTimeout(listTimer);
      listTimer = window.setTimeout(loadFiles, 150);
    }
    if (own) return;
    // A live file gets every change from the server; the event is about the version saved from it
    if (liveFiles.has(path) && (event === 'change' || event === 'add')) return;
    // Could not be read before: perhaps it can now
    if ((event === 'change' || event === 'add') && path in state.unreadable) { await retryRead(path); return; }
    // New page from outside: load its text, otherwise its links are missing from the index until reload
    if (event === 'add' && !texts.has(path) && (ext(path) === '.md' || ext(path) === '.viz')) {
      await getText(path);
      state.version++;
      return;
    }
    if (event !== 'change' && event !== 'add') return;
    // An own text that is not saved yet stays. If its save already failed, it is tried again with the file as it is now
    // (back, or changed once more): it is saved, or the conflict is shown. Otherwise its save is still to come or runs.
    const mine = unsaved.get(path);
    if (mine) {
      if (mine.why === 'waiting') missed.add(path);
      else void saveNow(path);
      return;
    }
    // The event names the new version: if it is the one already loaded, there is nothing to fetch.
    if (version != null && versions.get(path) === version) return;
    await takeOutside(path);
  };
  // `reset`: the backend missed changes, so the file list and every loaded text are read again.
  const stop = backend().subscribe({
    file: (e) => void onEvent(e),
    reset: () => void (async () => {
      const listed = new Set(state.files.map((f) => f.path));
      await loadFiles();
      for (const path of [...texts.keys(), ...Object.keys(state.unreadable)]) {
        // Deleted while nothing was heard: its text is only here, and saving must not bring the file back by itself
        const gone = !hasFile(path) && (listed.has(path) || deletedOutside.has(path));
        void onEvent({ event: gone ? 'unlink' : 'change', path, own: false });
      }
    })(),
  });
  return () => {
    clearTimeout(listTimer);
    stop();
  };
}

// ---------------------------------------------------------------------------------------------
// Link index

// Finding and checking links: core/linkCheck.ts (purely functional, also for `dyadox check`)
export { linksIn, type LinkRef } from './linkCheck';

export function allLinks(): LinkRef[] {
  const out: LinkRef[] = [];
  for (const [file, text] of texts) {
    if (ext(file) !== '.md' && ext(file) !== '.viz') continue;
    if (!hasFile(file)) continue;
    out.push(...linksIn(file, text));
  }
  return out;
}

/** Broken links (missing target, missing section, missing lines); with `only` only in that file. */
export function brokenLinks(only?: string): LinkRef[] {
  const known = new Set(state.files.map((f) => f.path));
  const sp = linkSpace(known);
  const out: LinkRef[] = [];
  for (const [file, text] of only !== undefined ? [[only, texts.get(only) ?? ''] as const] : texts) {
    if (ext(file) !== '.md' && ext(file) !== '.viz') continue;
    if (!hasFile(file)) continue;
    for (const l of linksIn(file, text, { selfAnchors: true })) {
      if (outsideSingle(l.target)) continue;
      const problem = l.kind === 'code-file' ? codeFileProblem(l, known) : linkProblem(l, sp);
      if (problem !== null) out.push(problem ? { ...l, problem } : l);
    }
  }
  return out;
}

/** Checking view of the store (anchors cached per file as long as the text stays the same). */
let spaceCache: ReturnType<typeof makeLinkSpace> | null = null;
function linkSpace(known: Set<string>) {
  if (!spaceCache) spaceCache = makeLinkSpace([], (p) => texts.get(p));
  spaceCache.known = known;
  return spaceCache;
}

// ---------------------------------------------------------------------------------------------
// Embedded code (<code-file>): the file often lies outside the space (../src/…), so the
// file list does not know it. Therefore the link checker asks the server (GET /api/code-file) and
// remembers the line count. As long as the result is pending, the link does not count as broken.

interface CodeStatus { lines: number | null; time: number }   // lines null = missing or not allowed
const codeStatus = new Map<string, CodeStatus>();
const codeLoading = new Set<string>();
const CODE_STATUS_TTL = 20_000;

export type CodeFileResult = { ok: true; text: string } | { ok: false; missing: boolean; error: string };

const countLines = (t: string) => (t === '' ? 0 : t.split('\n').length - (t.endsWith('\n') ? 1 : 0));

function noteCodeStatus(path: string, lines: number | null) {
  const prev = codeStatus.get(path);
  codeStatus.set(path, { lines, time: Date.now() });
  if (!prev || prev.lines !== lines) state.version++;
}

/** Reads embedded code (path relative to the space, may start with "../"). */
export async function readCodeFile(path: string): Promise<CodeFileResult> {
  try {
    const url = serviceUrl(`/api/code-file?path=${encodeURIComponent(path)}`);
    if (!url) return { ok: false, missing: false, error: t('content.storeCodeFileUnavailable') };
    const r = await fetch(url);
    if (r.ok) {
      const text = await r.text();
      noteCodeStatus(path, countLines(text));
      return { ok: true, text };
    }
    const error = ((await r.json().catch(() => ({}))) as { error?: string }).error ?? t('content.storeErrorStatus', { status: r.status });
    noteCodeStatus(path, null);
    return { ok: false, missing: r.status === 404, error };
  } catch (e) {
    return { ok: false, missing: false, error: (e as Error).message };
  }
}

/** null = fine or not known yet, '' = file missing, otherwise a description of the problem. */
function codeFileProblem(l: LinkRef, known: Set<string>): string | null {
  if (!isOutside(l.target) && !known.has(l.target)) return '';
  const st = codeStatus.get(l.target);
  if ((!st || Date.now() - st.time > CODE_STATUS_TTL) && !codeLoading.has(l.target) && typeof window !== 'undefined') {
    codeLoading.add(l.target);
    void readCodeFile(l.target).finally(() => codeLoading.delete(l.target));
  }
  if (!st) return null;
  if (st.lines === null) return '';
  const range = parseLineRange(l.lines);
  if (range && (range.from > st.lines || (Number.isFinite(range.to) && range.to > st.lines))) {
    return t('content.linkLinesMissing', { lines: l.lines ?? '', count: st.lines });
  }
  return null;
}

export function referencedSet(): Set<string> {
  return new Set(allLinks().map((l) => l.target));
}

// ---------------------------------------------------------------------------------------------
// Layout data: <file>/layout.json next to the view or page (X.viz → X/layout.json, X.md → X/layout.json)

export function layoutPath(file: string): string {
  const d = dirname(file);
  const s = file.slice(d ? d.length + 1 : 0).replace(/\.[^.]+$/, '');
  return d ? `${d}/${s}/layout.json` : `${s}/layout.json`;
}

/** Pages and views keep the positions of their diagrams in a layout.json. */
export const hasLayout = (file: string) => ext(file) === '.md' || ext(file) === '.viz';

export type Positions = Record<string, { x: number; y: number; w?: number; h?: number }>;

export function readLayout(file: string): Record<string, Positions> {
  const t = texts.get(layoutPath(file));
  if (!t) return {};
  try { return JSON.parse(t); } catch { return {}; }
}

export async function ensureLayoutLoaded(file: string) {
  const p = layoutPath(file);
  if (hasFile(p)) await getText(p);
}

export function writeLayout(file: string, key: string, positions: Positions | null) {
  if (single.value) { noticeNeedsFolder(); return; }
  const all = readLayout(file);
  if (positions && Object.keys(positions).length) all[key] = positions;
  else delete all[key];
  const p = layoutPath(file);
  if (Object.keys(all).length) { setText(p, JSON.stringify(all, null, 2) + '\n', 'layout'); return; }
  // No entry left: the file goes (undoable), and with it a folder that only held it
  if (!texts.has(p)) return;
  record(p, texts.get(p)!, null, 'layout');
  texts.delete(p);
  notify(p, 'layout');
  void removePath(p).then(() => removeEmptyDirs(dirname(p)));
}

// ---------------------------------------------------------------------------------------------
// Document language of the open page
//
// Resolved from `lang:` in the page's front matter, `lang:` in dyadox.yaml, detection from the text,
// English (core/i18n/docLang.ts). The result is set globally (setDocLang, read by renderers via docLang())
// and mirrored into the reactive state.docLang for editors (`lang` attribute, spell check, hyphenation).
// It follows edits: changing `lang:` in the open page or in dyadox.yaml updates it.

/** Page whose document language is current (null = no page open: project setting or English). */
let docLangPath: string | null = null;

/** `lang` from dyadox.yaml in the documentation folder, if the file exists. */
function projectLang(): string | undefined {
  const text = hasFile(PROJECT_CONFIG_FILE) ? texts.get(PROJECT_CONFIG_FILE) : undefined;
  return text === undefined ? undefined : parseProjectConfig(text).lang;
}

/** `lang` from dyadox.yaml for the settings dialog (reactive), undefined = not set: detected from the text. */
export function projectDocLang(): string | undefined {
  void state.version;
  return projectLang();
}

/**
 * Writes the document language of the project into dyadox.yaml (null = remove the key). Only the `lang:` line
 * changes. The file is created if it is missing and a language is set.
 */
export async function setProjectDocLang(lang: string | null): Promise<void> {
  if (!hasFile(PROJECT_CONFIG_FILE)) {
    if (lang) await createFile(PROJECT_CONFIG_FILE, withProjectLang('', lang));
    return;
  }
  setText(PROJECT_CONFIG_FILE, withProjectLang(await getText(PROJECT_CONFIG_FILE), lang), 'settings');
}

/**
 * Sets the document language for the page `path` that is being opened (null = no page). Call it when a page is
 * opened. If the text is not loaded yet, it is loaded and the language resolved again once it arrives.
 * Returns the language known right now.
 */
export function updateDocLang(path: string | null): string {
  docLangPath = path;
  const text = path ? texts.get(path) : undefined;
  // Without a text (it could not be read) there is nothing to resolve, and asking again would never end
  if (path && text === undefined && hasFile(path)) void getText(path).then(() => { if (docLangPath === path && texts.has(path)) updateDocLang(path); });
  const page = text && isPage(path ?? '') ? readFrontmatter(text).data.lang : undefined;
  setDocLang(resolveDocLang({ page, project: projectLang(), text }));
  if (state.docLang !== docLang()) state.docLang = docLang();
  return docLang();
}

// Module with state (registrations, custom elements): reload the whole page on changes,
// otherwise an open tab shows types as "unknown".
if (import.meta.hot) import.meta.hot.accept(() => location.reload());

// ---------------------------------------------------------------------------------------------
// Another set of files (src/lib.ts: the page mounts the editor again for another space)

/**
 * Forgets everything loaded: file list, texts, versions, history, ranges and checked code. Saves pending changes
 * first. Listeners stay: modules register them once at load time and follow the new files the same way.
 */
export async function resetStore() {
  await flushAll();
  // Texts that could not be saved are dropped here: the page asks before (MountedEditor.save)
  for (const timer of saveTimers.values()) clearTimeout(timer);
  saveTimers.clear();
  unsaved.clear();
  missed.clear();
  anew.clear();
  liveFiles.stop();
  texts.clear();
  loading.clear();
  versions.clear();
  deletedOutside.clear();
  for (const r of ranges) r.valid = false;
  ranges.clear();
  codeStatus.clear();
  spaceCache = null;
  clearHistory();
  Object.assign(state, { root: '', files: [], error: '', notice: '', noticeAction: null, unsaved: [], conflicts: [], unreadable: {}, docLang: DEFAULT_DOC_LANG });
  state.version++;
}
