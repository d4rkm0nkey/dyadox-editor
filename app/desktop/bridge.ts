// Calls to Rust (src-tauri/src/commands.rs) and what comes back. The rest of the app takes the bridge as a value, so
// tests can stand in for Rust.
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { td, type DesktopKey } from './i18n';

export interface Bridge {
  invoke<T>(command: string, args?: Record<string, unknown> | Uint8Array, options?: { headers: Record<string, string> }): Promise<T>;
  /** Events for this window; the returned function stops listening. */
  listen<T>(event: string, on: (payload: T) => void): Promise<() => void>;
}

export const bridge: Bridge = {
  invoke,
  listen: (event, on) => getCurrentWebviewWindow().listen(event, (e) => on(e.payload as never)),
};

export interface Recent { path: string; kind: 'file' | 'folder'; folder: string; missing: boolean }

export interface Boot {
  kind: 'start' | 'file' | 'folder';
  page: string | null;
  path: string;
  /** What the address of every image and attachment starts with; ends with `/`. */
  files: string;
  language: 'en' | 'de';
  platform: string;
  recent: Recent[];
  restore: boolean;
}

/** Error of a command (src-tauri/src/error.rs). */
export interface Fail { code: string; path: string; detail: string }

const isFail = (e: unknown): e is Fail => !!e && typeof e === 'object' && typeof (e as Fail).code === 'string';

const TEXTS: Record<string, DesktopKey> = {
  'not-found': 'errorNotFound', exists: 'errorExists', outside: 'errorOutside', conflict: 'errorConflict', 'read-only': 'errorReadOnly',
  'too-large': 'errorTooLarge', full: 'errorFull', trash: 'errorTrash', 'not-allowed': 'errorNotAllowed', io: 'errorIo',
  gone: 'lockGone',
};

/** Why one file could not be read or saved, without its name: the editor says which one it is. */
const READING: Record<string, DesktopKey> = { 'too-large': 'readTooLarge', 'no-access': 'readNoAccess', gone: 'lockGone', outside: 'readOutside', io: 'readIo' };
const WRITING: Record<string, DesktopKey> = { 'read-only': 'lockFile', full: 'writeFull', io: 'readIo' };

/** The error in the person's language; `command`: what failed. */
export function failure(e: unknown, command = ''): Error {
  if (!isFail(e)) return e instanceof Error ? e : new Error(String(e));
  const text = (command === 'read_text' ? READING[e.code] ?? 'readIo' : command === 'write_text' ? WRITING[e.code] : undefined) ?? TEXTS[e.code] ?? 'errorIo';
  return Object.assign(new Error(td(text, { path: e.path, detail: e.detail })), { code: e.code });
}
