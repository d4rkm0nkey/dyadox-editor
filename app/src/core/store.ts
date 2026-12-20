// File store: holds the file list and texts, saves with a delay, distributes changes
// and shifts registered text ranges (RangeRef) when a file changes.
// Also keeps the document language of the open page (state.docLang, see updateDocLang()).
import { backend, serviceUrl, type Change, type FileEvent } from './backend';
import { reactive } from 'vue';
import { ext, dirname, isOutside } from './paths';
import { parseLineRange } from './codeInfo';
import { linksIn, linkProblem, makeLinkSpace, type LinkRef } from './linkCheck';
import { readFrontmatter } from './frontmatter';
import { t } from './i18n';
import { readOnly } from './lock';
import { docLang, setDocLang, resolveDocLang, parseProjectConfig, withProjectLang, PROJECT_CONFIG_FILE, DEFAULT_DOC_LANG } from './i18n/docLang';

export interface FileEntry { path: string; type: 'file' | 'dir'; /** Bytes, if the server provides them */ size?: number }

export interface RangeRef {
  file: string;
  start: number;
  end: number;
  valid: boolean;
}

type Listener = (text: string, origin: unknown) => void;

export const state = reactive({
  root: '',
  files: [] as FileEntry[],
  version: 0,           // counts up on every text change (for the link index etc.)
  saving: 0,
  error: '' as string,
  notice: '' as string,
  /**
   * Button on the notice (e.g. "Delete", "Undo"); only valid as long as `notice` is still `text`
   * and, with `step`, as long as that step is the last one in the history (undoStep)
   */
  noticeAction: null as null | { text: string; label: string; run: () => void; step?: number },
  canUndo: false,
  canRedo: false,
  /** Id of the step that undo would revert next (0 = none) */
  undoStep: 0,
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
  const p = backend().readText(path).catch(() => null).then((file) => {
    if (!texts.has(path)) {
      texts.set(path, file?.text ?? '');
      keepVersion(path, file?.version);
    }
    loading.delete(path);
    return texts.get(path)!;
  });
  loading.set(path, p);
  return p;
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

function notify(path: string, origin: unknown) {
  const text = texts.get(path) ?? '';
  for (const l of listeners.get(path) ?? []) l(text, origin);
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

/** New whole text of a file. Ranges are shifted via a prefix/suffix diff. */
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

export function setText(path: string, text: string, origin?: unknown) {
  if (refusedReadOnly()) return;
  const old = texts.get(path) ?? '';
  if (old === text) return;
  record(path, texts.has(path) || hasFile(path) ? old : null, text, origin);
  let p = 0;
  const max = Math.min(old.length, text.length);
  while (p < max && old.charCodeAt(p) === text.charCodeAt(p)) p++;
  let s = 0;
  while (s < max - p && old.charCodeAt(old.length - 1 - s) === text.charCodeAt(text.length - 1 - s)) s++;
  mapRanges(path, p, old.length - s, text.length - s);
  texts.set(path, text);
  scheduleSave(path);
  notify(path, origin);
}

/** Replaces exactly one range. Ranges that span exactly this range grow with it. */
export function replaceRange(path: string, start: number, end: number, insert: string, origin?: unknown) {
  if (refusedReadOnly()) return;
  const old = texts.get(path) ?? '';
  const text = old.slice(0, start) + insert + old.slice(end);
  if (text === old) return;
  record(path, old, text, origin);
  mapRanges(path, start, end, start + insert.length);
  texts.set(path, text);
  scheduleSave(path);
  notify(path, origin);
}

function scheduleSave(path: string) {
  clearTimeout(saveTimers.get(path));
  saveTimers.set(path, window.setTimeout(() => saveNow(path), 350));
}

export async function saveNow(path: string, overwrite?: string) {
  clearTimeout(saveTimers.get(path));
  saveTimers.delete(path);
  const body = texts.get(path);
  if (body === undefined || deletedOutside.has(path) || readOnly.value !== null) return;
  state.saving++;
  try {
    // The version the change is based on; `overwrite` is the other version after a conflict, saved over on purpose.
    const result = await backend().writeText(path, body, { version: overwrite ?? versions.get(path), exists: hasFile(path) });
    if (!result.ok) {
      showConflict(path, result);
      return;
    }
    keepVersion(path, result.version);
    if (!state.files.some((f) => f.path === path)) await loadFiles();
  } catch (e) {
    state.error = t('content.storeSaveFailed', { path, message: (e as Error).message });
  } finally {
    state.saving--;
  }
}

/**
 * Someone else changed the file since it was loaded or created it in the meantime.
 * The own text stays in the editor; the button saves it over the other version.
 */
function showConflict(path: string, conflict: { current?: string; message: string }) {
  const text = t('content.storeConflict', { path });
  const current = conflict.current;
  state.notice = text;
  state.noticeAction = current
    ? { text, label: t('content.storeConflictOverwrite'), run: () => { void saveNow(path, current); } }
    : null;
  if (!current) state.error = t('content.storeSaveFailed', { path, message: conflict.message });
}

export async function flushAll() {
  await Promise.all([...saveTimers.keys()].map((p) => saveNow(p)));
}

export async function createFile(path: string, text: string) {
  if (readOnly.value !== null) throw readOnlyError();
  deletedOutside.delete(path);
  record(path, null, text, 'create');
  texts.set(path, text);
  await saveNow(path);
  await loadFiles();
  notify(path, 'create');
}

export async function removePath(path: string) {
  if (readOnly.value !== null) throw readOnlyError();
  await flushAll();
  await backend().remove(path);
  for (const k of [...texts.keys()]) {
    if (k === path || k.startsWith(path + '/')) {
      texts.delete(k);
      versions.delete(k);
    }
  }
  await loadFiles();
  state.version++;
}

export async function renamePath(from: string, to: string) {
  if (readOnly.value !== null) throw readOnlyError();
  await flushAll();
  await backend().rename(from, to);
  moveLoaded(from, to);
  await loadFiles();
  state.version++;
}

/**
 * Renames and rewritten texts as one step (ops.ts relocate): with Backend.apply in one call, all or none, otherwise
 * rename by rename and file by file. `updates`: new path → new text; `base`: the path the text was loaded under.
 */
export async function moveWithTexts(moves: { from: string; to: string }[], updates: { path: string; base: string; text: string }[]) {
  if (readOnly.value !== null) throw readOnlyError();
  const b = backend();
  if (!b.apply) {
    for (const m of moves) await renamePath(m.from, m.to);
    for (const u of updates) {
      setText(u.path, u.text, 'relocate');
      await saveNow(u.path);
    }
    return;
  }
  await flushAll();
  const changes: Change[] = [
    ...moves.map((m) => ({ op: 'rename' as const, ...m })),
    ...updates.map((u) => ({ op: 'write' as const, path: u.path, text: u.text, version: versions.get(u.base) })),
  ];
  const { versions: written } = await b.apply(changes);
  for (const m of moves) moveLoaded(m.from, m.to);
  for (const u of updates) {
    texts.set(u.path, u.text);
    keepVersion(u.path, written[u.path]);
    notify(u.path, 'relocate');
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
    }
  }
  for (const r of ranges) if (r.file === from) r.file = to;
}

/** Removes the folder `dir` and its parents as long as they are empty. */
async function removeEmptyDirs(dir: string) {
  for (let d = dir; d && !state.files.some((f) => f.path.startsWith(d + '/')); d = dirname(d)) await removePath(d);
}

export async function makeDir(path: string) {
  if (readOnly.value !== null) throw readOnlyError();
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

interface FileChange { before: string | null; after: string | null }   // null = file does not exist
/** Rename of a (binary) file that belongs to the step (e.g. attachment named after inserting) */
interface Rename { from: string; to: string }
interface Step { id: number; files: Map<string, FileChange>; origin: unknown; start: number; time: number; renames?: Rename[] }

const undoStack: Step[] = [];
const redoStack: Step[] = [];
let applying = false;
let group: Step | null = null;
let groupDepth = 0;
let lastId = 0;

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
  // own step: do not merge with the next typing (time lies outside the 120 ms)
  undoStack.push({ id: ++lastId, files: new Map([[path, { before, after }]]), origin: 'rename', start: now, time: now - 1000, renames });
  if (undoStack.length > 500) undoStack.shift();
  redoStack.length = 0;
  syncFlags();
}

function record(path: string, before: string | null, after: string | null, origin: unknown) {
  if (applying || origin === 'external' || paused.has(path)) return;
  const now = Date.now();
  const add = (step: Step) => {
    const f = step.files.get(path);
    if (f) f.after = after;
    else step.files.set(path, { before, after });
    step.time = now;
  };
  if (group) { add(group); return; }
  const last = undoStack[undoStack.length - 1];
  const typing = last && origin !== undefined && typeof origin === 'symbol' && origin === last.origin
    && last.files.size === 1 && last.files.has(path) && now - last.time < 900 && now - last.start < 5000;
  if (last && ((now - last.time < 120 && last.origin !== 'transact') || typing)) add(last);
  else {
    undoStack.push({ id: ++lastId, files: new Map([[path, { before, after }]]), origin, start: now, time: now });
    if (undoStack.length > 500) undoStack.shift();
  }
  redoStack.length = 0;
  syncFlags();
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

async function applyStep(step: Step, dir: 'before' | 'after') {
  applying = true;
  try {
    // Renames first (reversed when undoing), then the texts match the file names again
    const renames = dir === 'before' ? [...(step.renames ?? [])].reverse().map((r) => ({ from: r.to, to: r.from })) : step.renames ?? [];
    for (const r of renames) {
      if (hasFile(r.from) && !hasFile(r.to)) await renamePath(r.from, r.to).catch((e) => { state.error = t('content.storeRenameFailed', { message: (e as Error).message }); });
    }
    for (const [path, ch] of step.files) {
      const target = ch[dir];
      if (target === null) {
        if (hasFile(path)) await removePath(path);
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
    for (const [path, ch] of step.files) if (ch[dir] === null) await removeEmptyDirs(dirname(path));
  } finally {
    applying = false;
  }
}

export async function undo() {
  const step = undoStack.pop();
  if (!step) return;
  await applyStep(step, 'before');
  redoStack.push(step);
  syncFlags();
}

export async function redo() {
  const step = redoStack.pop();
  if (!step) return;
  await applyStep(step, 'after');
  undoStack.push(step);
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

/**
 * Follows changes from outside (core/backend.ts, subscribe). `isOpen`: whether the file is shown right now; changes to
 * other files are counted in one notice. Returns a function that stops following.
 */
export function connectEvents(isOpen: (path: string) => boolean): () => void {
  let listTimer = 0;
  const others = new Set<string>();
  let othersNotice = '';
  const onEvent = async ({ event, path, own, version }: FileEvent) => {
    for (const l of fsListeners) l(event, path, own);
    if (event === 'unlink' && !own) deletedOutside.add(path);
    else deletedOutside.delete(path);
    if (event === 'add' || event === 'unlink' || event === 'addDir' || event === 'unlinkDir') {
      clearTimeout(listTimer);
      listTimer = window.setTimeout(loadFiles, 150);
    }
    if (own) return;
    // New page from outside: load its text, otherwise its links are missing from the index until reload
    if (event === 'add' && !texts.has(path) && (ext(path) === '.md' || ext(path) === '.viz')) {
      await getText(path);
      state.version++;
      return;
    }
    // The event names the new version: if it is the one already loaded, there is nothing to fetch.
    if (version != null && versions.get(path) === version) return;
    if ((event === 'change' || event === 'add') && texts.has(path) && !saveTimers.has(path)) {
      const file = await backend().readText(path).catch(() => null);
      if (!file) return;
      const fresh = file.text;
      keepVersion(path, file.version);
      if (fresh !== texts.get(path)) {
        for (const rr of ranges) if (rr.file === path) rr.valid = false;
        clearHistory();
        texts.set(path, fresh);
        if (isOpen(path)) state.notice = t('content.storeChangedOutside', { path });
        else {
          if (state.notice !== othersNotice) others.clear();
          others.add(path);
          state.notice = othersNotice = t('content.storeChangedOutsideOthers', { n: others.size, path });
        }
        notify(path, 'external');
      }
    }
  };
  // `reset`: the backend missed changes, so the file list and every loaded text are read again.
  const stop = backend().subscribe({
    file: (e) => void onEvent(e),
    reset: () => {
      void loadFiles();
      for (const path of [...texts.keys()]) void onEvent({ event: 'change', path, own: false });
    },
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
  if (path && text === undefined && hasFile(path)) void getText(path).then(() => { if (docLangPath === path) updateDocLang(path); });
  const page = text && /\.md$/i.test(path ?? '') ? readFrontmatter(text).data.lang : undefined;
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
  texts.clear();
  loading.clear();
  versions.clear();
  deletedOutside.clear();
  for (const r of ranges) r.valid = false;
  ranges.clear();
  codeStatus.clear();
  spaceCache = null;
  clearHistory();
  Object.assign(state, { root: '', files: [], error: '', notice: '', noticeAction: null, docLang: DEFAULT_DOC_LANG });
  state.version++;
}
