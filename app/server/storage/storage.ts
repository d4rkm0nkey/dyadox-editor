// Storage interface: everything the docs API needs to know about where a space is stored.
// Implementations: file system (phase 1), later Git and cloud (see docs/13-produktrichtung.md).
// All paths are relative to the space and use "/" as separator.
import { t } from '../../src/core/i18n/index';

export type EntryType = 'file' | 'dir';

export interface Entry {
  path: string;
  type: EntryType;
  /** Size in bytes (files only, if the implementation knows it cheaply). For attachment cards and duplicates. */
  size?: number;
}

/** Names as in chokidar, because the client (src/core/store.ts) expects them that way. */
export type ChangeKind = 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir';

export interface Change {
  event: ChangeKind;
  path: string;
}

export interface Storage {
  /** Display name of the space (e.g. folder name). */
  readonly name: string;
  /** All files and folders, folders before their content. */
  list(): Promise<Entry[]>;
  /** Text content of a file. Throws `not-found`. */
  read(path: string): Promise<string>;
  /** Raw content of a file (images etc.). Throws `not-found`. */
  readBytes(path: string): Promise<Uint8Array>;
  /** Writes a file and creates missing folders. */
  write(path: string, content: string): Promise<void>;
  /** Writes raw content (images, attachments) and creates missing folders. */
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  /** Deletes a file or folder with its content. If the target is missing, nothing happens. */
  remove(path: string): Promise<void>;
  /** Renames or moves. Throws `conflict` if the target exists, `not-found` if the source is missing. */
  rename(from: string, to: string): Promise<void>;
  /** Creates a folder (with parent folders). */
  mkdir(path: string): Promise<void>;
  /** Reports changes, also from outside (editor, Git). Returns a function to unsubscribe. */
  watch(listener: (change: Change) => void): () => void;
  /**
   * Read only, for embedded code (<code-file src="../src/X.cs">): path relative to the space, may
   * go out of it with "..", but not beyond the repo. Without this method only the space counts.
   * Throws `not-found` or `invalid-path`.
   */
  readRepoFile?(path: string): Promise<string>;
  /** Name from the Git configuration (`git config user.name`) for the author placeholder in page templates; '' without Git */
  gitUser?(): Promise<string>;
}

export type StorageErrorCode = 'not-found' | 'conflict' | 'invalid-path';

export class StorageError extends Error {
  constructor(public readonly code: StorageErrorCode, message: string) {
    super(message);
    this.name = 'StorageError';
  }
}

/**
 * Checks a path from a request and brings it into the normal form "a/b/c".
 * An empty path is the space itself. ".." and absolute paths outside are forbidden.
 */
export function normalizePath(p: string): string {
  const parts: string[] = [];
  for (const seg of p.replace(/\\/g, '/').split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') throw new StorageError('invalid-path', t('cli.storageOutsideSpace', { path: p }));
    parts.push(seg);
  }
  return parts.join('/');
}
