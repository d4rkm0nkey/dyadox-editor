// Changes of the AI as a change set. The AI never writes directly into the store but collects
// changes per file. Its reading tools see the state including these changes.
//   Review: the user sees the comparison and accepts or discards per page.
//   Auto:   at the end of each answer everything is applied, as one undo step.
// On accepting, the changes are re-applied to the current text. This way changes the user
// made in the meantime are not lost. If a change no longer fits, there is a conflict.
// Errors thrown by propose*() go back to the model (fixed English); conflicts are shown to the user (translated).
import { reactive } from 'vue';
import { getCached, hasFile, setText, createFile, transact, state } from '../core/store';
import { applyEdit, type EditOp } from './doc';
import { getSetting, setSetting } from '../core/settings';
import { t } from '../core/i18n';

export type Mode = 'review' | 'auto';

export interface Proposal {
  path: string;
  /** Text at the first suggestion; null = new page */
  base: string | null;
  ops: EditOp[];
  /** Text with all changes */
  proposed: string;
}


export const changes = reactive({
  get mode(): Mode { return getSetting('ai.changeMode'); },
  list: [] as Proposal[],
});

/** Suggestions for files that are not open now (another documentation of the embedding page). */
const waiting = new Map<string, Proposal[]>();

/** The embedding page opens other files: suggestions belong to the files they were made for. */
export function switchSpace(from: string | null, to: string | null): void {
  if (from !== null) waiting.set(from, changes.list);
  changes.list = (to !== null && waiting.get(to)) || [];
}

export function setMode(m: Mode) {
  setSetting('ai.changeMode', m);
}

export function proposalFor(path: string): Proposal | undefined {
  return changes.list.find((p) => p.path === path);
}

/** State the AI sees: with its pending changes. */
export function viewText(path: string): string | undefined {
  return proposalFor(path)?.proposed ?? getCached(path);
}

export function exists(path: string): boolean {
  return !!proposalFor(path) || hasFile(path);
}

/** Notes a change. Throws on errors (the message goes back to the AI). */
export function propose(path: string, op: EditOp): Proposal {
  const p = proposalFor(path);
  const current = p ? p.proposed : getCached(path);
  if (current === undefined) throw new Error(`Page not found: ${path}`);
  const next = applyEdit(current, op);
  if (next === current) throw new Error('The change does not change anything.');
  if (p) { p.ops.push(op); p.proposed = next; return p; }
  const np: Proposal = { path, base: current, ops: [op], proposed: next };
  changes.list.push(np);
  return np;
}

export function proposeNewPage(path: string, content: string): Proposal {
  if (exists(path)) throw new Error(`"${path}" already exists. To change it, use replace_text, replace_section or insert_text.`);
  if (!/\.md$/.test(path)) throw new Error('New pages must end in .md.');
  const np: Proposal = { path, base: null, ops: [], proposed: content.endsWith('\n') ? content : content + '\n' };
  changes.list.push(np);
  return np;
}

/** Text written on accepting; null on conflict. */
function resolved(p: Proposal): { text: string } | { conflict: string } {
  if (p.base === null) return hasFile(p.path) ? { conflict: t('ai.conflictCreated') } : { text: p.proposed };
  const current = getCached(p.path);
  if (current === undefined) return { conflict: t('ai.conflictGone') };
  if (current === p.base) return { text: p.proposed };
  // Changed in the meantime: re-apply the changes to the current state
  try {
    return { text: p.ops.reduce((t, op) => applyEdit(t, op), current) };
  } catch {
    return { conflict: t('ai.conflictChanged') };
  }
}

async function write(p: Proposal, text: string) {
  if (p.base === null) await createFile(p.path, text);
  else setText(p.path, text, 'ai');
}

function remove(paths: string[]) {
  changes.list = changes.list.filter((p) => !paths.includes(p.path));
}

/** Accepts suggestions as one undo step. Returns applied paths and conflicts. */
export async function accept(paths: string[]): Promise<{ applied: string[]; conflicts: { path: string; reason: string }[] }> {
  const applied: string[] = [];
  const conflicts: { path: string; reason: string }[] = [];
  await transact(async () => {
    for (const path of paths) {
      const p = proposalFor(path);
      if (!p) continue;
      const r = resolved(p);
      if ('conflict' in r) { conflicts.push({ path, reason: r.conflict }); continue; }
      await write(p, r.text);
      applied.push(path);
    }
  });
  remove(applied);
  if (conflicts.length) state.error = conflicts.map((c) => `${c.path}: ${c.reason}`).join('\n');
  return { applied, conflicts };
}

export function reject(paths: string[]) {
  remove(paths);
}

export function acceptAll() {
  return accept(changes.list.map((p) => p.path));
}

export function rejectAll() {
  changes.list = [];
}

/** Comparison base for display: current state of the page (empty for a new page). */
export function beforeText(p: Proposal): string {
  return p.base === null ? '' : getCached(p.path) ?? p.base;
}
/** Result for display: how the page would look after accepting. */
export function afterText(p: Proposal): string {
  const r = resolved(p);
  return 'text' in r ? r.text : p.proposed;
}
export function conflictOf(p: Proposal): string | null {
  const r = resolved(p);
  return 'conflict' in r ? r.conflict : null;
}
