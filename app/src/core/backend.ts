// Where the editor's files and preferences live. The app talks to its files only through this interface.
//
// The local app uses localBackend() (core/localBackend.ts): the dev server or the daemon of `dyadox`. A page that
// embeds the editor (src/lib.ts, mountEditor) passes its own backend, e.g. for a server that keeps the docs in a
// database. Such a backend lives with that page, not in this repo: the editor knows no particular server.
import type { FileEntry } from './store';
import type { LiveConnect } from './live';
import { localBackend } from './localBackend';

/** A change to a file or folder from outside the editor (another tab, another person, Git, an editor on disk). */
export interface FileEvent {
  event: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir';
  path: string;
  /** Caused by this tab (its own save comes back as an event). */
  own: boolean;
  /** Version after the change, if the backend has versions: equal to the loaded one means nothing to fetch. */
  version?: string;
}

export interface TextFile {
  text: string;
  /** Version of this content, if the backend has versions (e.g. an ETag). Passed back when saving. */
  version?: string;
}

/**
 * What a save is based on. A backend with versions writes only if the file is still at `version` (or, without one,
 * does not exist yet if `exists` is false); a backend without versions ignores it and overwrites
 * (the editor reads the file right before and asks if someone else changed it; what is written after that look is lost).
 */
export interface WriteBase {
  version?: string;
  exists: boolean;
}

export type WriteResult =
  | { ok: true; version?: string }
  /** Someone else changed or created the file. `current`: their version, to save over it on purpose. */
  | { ok: false; conflict: true; current?: string; message: string };

/**
 * One change of Backend.apply: rename or remove (since EDITOR_API 6) a file or folder, or write a text file based on `version` (as WriteBase; without
 * one the file must be new).
 */
export type Change =
  | { op: 'rename'; from: string; to: string }
  | { op: 'remove'; path: string }
  | { op: 'write'; path: string; text: string; version?: string };

/** A text file of Backend.readTexts. */
export interface PathText extends TextFile { path: string }

export type PrefKind = 'settings' | 'state' | 'project';
export type Prefs = Record<string, unknown>;

/** Preferences of the person (see core/prefs.ts): read once before the app starts, then saved as patches. */
export interface PrefsStore {
  load(): Promise<{ data: Partial<Record<PrefKind, Prefs>>; paths?: Partial<Record<PrefKind, string>>; errors?: Partial<Record<PrefKind, string>> }>;
  /** `patch`: changed keys (null = removed), `all`: the whole kind after the change. Throws if it was not saved. */
  save(kind: PrefKind, patch: Prefs, all: Prefs): Promise<void>;
  /** Last chance when the window closes (no time for a normal request). */
  saveOnExit(kind: PrefKind, patch: Prefs, all: Prefs): void;
}

export interface KeyBinding { key: string; command: string }

/** The person's own shortcuts (core/commands/bindings.ts). */
export interface KeyBindingStore {
  load(): Promise<{ list: KeyBinding[]; path?: string; error?: string }>;
  save(list: KeyBinding[]): Promise<void>;
}

export interface Backend {
  /** Address of a file for the browser (images, attachments, downloads); `fileUrl('')` is the common prefix. */
  fileUrl(path: string): string;
  /** All files and folders; `root` is a name for display. Throws with a message the editor shows. */
  listFiles(): Promise<{ root: string; files: FileEntry[] }>;
  /**
   * A text file, or null if it does not exist: only then it counts as empty. Anything else (too large, no permission, no
   * connection) must throw, with a message for the person: the editor then keeps the file closed and never writes it.
   */
  readText(path: string): Promise<TextFile | null>;
  writeText(path: string, text: string, base: WriteBase): Promise<WriteResult>;
  /** Binary file (image, attachment): replaces it without a version check. */
  writeRaw(path: string, bytes: Uint8Array, exists: boolean): Promise<void>;
  /** Deletes a file or a folder with everything in it. */
  remove(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  /**
   * Optional: several changes in one step, all or none, e.g. a rename together with the pages whose links point to the
   * renamed file. Returns the new version of every written file by path. Throws with a message the editor shows if any
   * change fails (a conflict included); then nothing has changed. Without it the editor changes file by file.
   */
  apply?(changes: Change[]): Promise<{ versions: Record<string, string> }>;
  /** Optional: all text files at once, instead of one request per file (link index, renaming). */
  readTexts?(): Promise<PathText[]>;
  /**
   * Follows changes from outside. `reset`: changes were missed, so the file list and all loaded texts must be read
   * again. Returns a function that stops following.
   */
  subscribe(on: { file(e: FileEvent): void; reset(): void }): () => void;
  prefs: PrefsStore;
  keyBindings: KeyBindingStore;
  /**
   * Address of a service of the local server (`/api/ai/…`, `/api/git-user`, `/api/code-file`), or undefined if the
   * backend has none. Without it the editor turns these features off: no AI connection, no author from Git, embedded
   * code from outside the docs is not checked.
   */
  service?(path: string): string;
  /**
   * Optional (since EDITOR_API 4): live editing. Opens a connection to a server that puts the changes of everybody in
   * one order (protocol in core/live.ts). The texts of open files then go there as changes and arrive from there
   * from others at once, without saving and without conflicts. Without it every file is saved with writeText.
   */
  live?: LiveConnect;
}

let current: Backend | null = null;

/** Called by a page that embeds the editor (lib.ts) before anything loads. Without it the local backend applies. */
export function setBackend(b: Backend) {
  current = b;
}

export function backend(): Backend {
  return (current ??= localBackend());
}

/** Service address of the backend, or undefined (see Backend.service). */
export function serviceUrl(path: string): string | undefined {
  return backend().service?.(path);
}
