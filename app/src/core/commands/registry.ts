// The commands known at runtime and their executions. Definitions (title, shortcuts, scope) come from
// commandDefs.ts and from plugins (defineCommands); components attach executions with useCommands({ id: run }).
import { reactive, getCurrentInstance, onBeforeUnmount, markRaw } from 'vue';
import { COMMANDS, type CommandDef } from '../commandDefs';
import { findConflicts } from '../keys';
import { noteRecent } from './history';
import { blockedByReadOnly } from '../lock';
import { blockedBySingle } from '../single';

export type Run = (arg?: unknown) => unknown;
export interface Handler { run: Run; enabled?: () => boolean }

const reg = reactive({
  defs: new Map<string, CommandDef>(COMMANDS.map((d) => [d.id, d])),
  handlers: new Map<string, Handler[]>(),
});

/** Register further commands (e.g. from plugins). */
export function defineCommands(defs: CommandDef[]) {
  for (const d of defs) reg.defs.set(d.id, d);
  if (import.meta.env?.DEV) for (const l of ['de', 'us'] as const) for (const pr of ['standard', 'vim'] as const) findConflicts([...reg.defs.values()], l, pr).forEach((c) => console.warn('[shortcuts]', c));
}

export function commandDef(id: string): CommandDef | undefined {
  return reg.defs.get(id);
}

export function allCommands(): CommandDef[] {
  return [...reg.defs.values()];
}

/** Attach an execution; returns a function to unregister. The handler registered last wins. */
export function bindCommand(id: string, run: Run, enabled?: () => boolean): () => void {
  if (!reg.defs.has(id)) console.warn(`[commands] unknown command "${id}" – missing in commandDefs.ts?`);
  // Kept raw: from the reactive registry it would come back as a proxy, and unbinding would never find it
  const h: Handler = markRaw({ run, enabled });
  const list = reg.handlers.get(id) ?? [];
  reg.handlers.set(id, [...list, h]);
  return () => {
    const cur = reg.handlers.get(id) ?? [];
    const next = cur.filter((x) => x !== h);
    if (next.length) reg.handlers.set(id, next); else reg.handlers.delete(id);
  };
}

/** In a component: register handlers, unregister automatically on unmount. */
export function useCommands(map: Record<string, Run | Handler>) {
  const offs = Object.entries(map).map(([id, h]) => (typeof h === 'function' ? bindCommand(id, h) : bindCommand(id, h.run, h.enabled)));
  if (getCurrentInstance()) onBeforeUnmount(() => offs.forEach((o) => o()));
  return () => offs.forEach((o) => o());
}

function handler(id: string): Handler | undefined {
  const l = reg.handlers.get(id);
  return l?.[l.length - 1];
}

export function hasHandler(id: string): boolean {
  return !!handler(id);
}

const blocked = (id: string) => blockedByReadOnly(id) || blockedBySingle(id);

export function canRun(id: string): boolean {
  const h = handler(id);
  return !!h && !blocked(id) && (h.enabled ? h.enabled() : true);
}

export function runCommand(id: string, arg?: unknown): boolean {
  const h = handler(id);
  if (!h || blocked(id) || (h.enabled && !h.enabled())) return false;
  if (reg.defs.get(id)?.palette !== false) noteRecent(id);
  void h.run(arg);
  return true;
}
