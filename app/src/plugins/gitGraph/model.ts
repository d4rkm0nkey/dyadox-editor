// Git graph: shorthand → branches and commits. One line is one step, in chronological order.
//
//   main: Initial commit [v1.0]         commit on a branch; [ ] at the end: tags
//   main:                               commit without a message
//   main -> develop                     new branch, because "develop" does not exist yet
//   develop: Add search
//   develop -> main: Release [v1.1]     merge, because "main" already exists
//   main --> develop: Fix login         cherry-pick of the commit "Fix login" (without a message: the last one)
//
// The first branch named is the one everything starts from. No DOM: also runs in `dyadox check` and in tests.
import { t } from '../../core/i18n';

export interface GitCommit {
  kind: 'commit' | 'merge' | 'pick';
  /** Index of the branch the commit is on */
  branch: number;
  message: string;
  tags: string[];
  /** Commits before this one: the last one of the branch, for a merge also that of the merged branch */
  parents: number[];
  /** merge: index of the merged branch, pick: index of the branch the commit is taken from */
  from?: number;
  /** pick: index of the commit taken */
  picked?: number;
  /** Line in the raw text, -1 for the commit a graph starts with when its first line creates a branch */
  line: number;
}
export interface GitBranch {
  name: string;
  /** Commit the branch starts from, null for the first one */
  base: number | null;
  /** Last commit reachable on the branch: its own or `base` */
  tip: number;
  line: number;
}
export interface GitModel {
  branches: GitBranch[];
  commits: GitCommit[];
  errors: { line: number; message: string }[];
  warnings: { line: number; message: string }[];
}

/** Arrow before the first colon: a message may contain one ("main: a -> b"). */
const ARROW_RE = /^([^:]+?)\s*(-->|->)\s*([^:]*?)(?:\s*:\s*(.*))?$/;
const TAGS_RE = /\s*\[([^\]]*)\]\s*$/;

function takeTags(s: string): { text: string; tags: string[] } {
  const tags: string[] = [];
  let text = s.trim(), m: RegExpExecArray | null;
  while ((m = TAGS_RE.exec(text))) { tags.unshift(...m[1].split(',').map((x) => x.trim()).filter(Boolean)); text = text.slice(0, m.index).trim(); }
  return { text, tags };
}

export function parseGitGraph(raw: string): GitModel {
  const g: GitModel = { branches: [], commits: [], errors: [], warnings: [] };
  const byName = new Map<string, number>();
  const branch = (name: string, base: number | null, line: number) => {
    byName.set(name, g.branches.length);
    g.branches.push({ name, base, tip: base ?? -1, line });
    return g.branches.length - 1;
  };
  const commit = (c: GitCommit) => { g.commits.push(c); g.branches[c.branch].tip = g.commits.length - 1; };
  const parentsOf = (b: number) => (g.branches[b].tip >= 0 ? [g.branches[b].tip] : []);
  /** Is commit `a` already part of the history of commit `b`? */
  const contains = (b: number, a: number) => {
    const open = [b], seen = new Set<number>();
    while (open.length) {
      const c = open.pop()!;
      if (c === a) return true;
      if (c < a || seen.has(c)) continue; // parents always come earlier
      seen.add(c);
      open.push(...g.commits[c].parents);
    }
    return false;
  };

  raw.split('\n').forEach((l, line) => {
    const text = l.trim();
    if (!text || text.startsWith('#') || text.startsWith('//')) return;
    const error = (message: string) => g.errors.push({ line, message });

    const arrow = ARROW_RE.exec(text);
    if (!arrow) {
      const ci = text.indexOf(':');
      const name = ci < 0 ? '' : text.slice(0, ci).trim();
      if (!name) { error(t('views.gitLine', { text })); return; }
      if (!byName.has(name) && g.branches.length) { error(t('views.gitUnknownBranch', { name, first: g.branches[0].name })); return; }
      const b = byName.get(name) ?? branch(name, null, line);
      const { text: message, tags } = takeTags(text.slice(ci + 1));
      commit({ kind: 'commit', branch: b, message, tags, parents: parentsOf(b), line });
      return;
    }

    const pick = arrow[2] === '-->';
    const head = takeTags(arrow[3]), tail = takeTags(arrow[4] ?? '');
    const fromName = arrow[1].trim(), toName = head.text, message = tail.text, tags = [...head.tags, ...tail.tags];
    if (!toName) { error(t('views.gitLine', { text })); return; }
    if (!byName.has(fromName)) {
      if (g.branches.length || pick) { error(t('views.gitUnknownBranch', { name: fromName, first: g.branches[0]?.name ?? 'main' })); return; }
      // "main -> develop" as the first line: the branch needs a commit to start from
      commit({ kind: 'commit', branch: branch(fromName, null, line), message: '', tags: [], parents: [], line: -1 });
    }
    const from = byName.get(fromName)!;
    if (fromName === toName) { error(t('views.gitSameBranch', { name: fromName })); return; }
    const to = byName.get(toName);
    if (pick) {
      if (to === undefined) { error(t('views.gitUnknownBranch', { name: toName, first: g.branches[0].name })); return; }
      let picked = g.branches[from].tip;
      if (message) {
        picked = g.commits.map((c) => (c.branch === from ? c.message : null)).lastIndexOf(message);
        if (picked < 0) { error(t('views.gitUnknownCommit', { message, name: fromName })); return; }
      }
      commit({ kind: 'pick', branch: to, message: g.commits[picked].message, tags, parents: parentsOf(to), from, picked, line });
      return;
    }
    if (to === undefined) {
      if (message || tags.length) { error(t('views.gitNewBranchMessage', { name: toName })); return; }
      branch(toName, g.branches[from].tip, line);
      return;
    }
    if (contains(g.branches[to].tip, g.branches[from].tip)) g.warnings.push({ line, message: t('views.gitNothingToMerge', { from: fromName, to: toName }) });
    commit({ kind: 'merge', branch: to, message, tags, parents: [...parentsOf(to), g.branches[from].tip], from, line });
  });

  g.branches.forEach((b, i) => {
    if (!g.commits.some((c) => c.branch === i)) g.warnings.push({ line: b.line, message: t('views.gitEmptyBranch', { name: b.name }) });
  });
  g.warnings.sort((a, b) => a.line - b.line);
  return g;
}
