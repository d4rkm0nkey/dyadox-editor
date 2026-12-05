// `superdoc diff`: what changed in the diagrams since the target branch (docs/22-ki-entwickler.md,
// section 4). For large diagrams a text diff of the shorthand is not enough: the report lists new,
// removed and changed elements and connections and shows every diagram before and after as an image,
// with colored marks. The comparison itself needs no browser, only the images do.
// Output: report.md and images <nn>-<page>-<block>-before/after.png. Old German names (bericht.md, -vorher/-nachher) are still cleaned up.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readTypes } from './check';
import { maskCode, type TypeTable } from './checkComponents';
import { findElements } from '../src/core/scan';
import { lineCol } from '../src/core/linkCheck';
import { gitRoot } from './changed';
import type { GraphModel } from '../src/plugins/graph/model';
import type { Mark, Renderer } from './render';
import { t } from '../src/core/i18n/index';

/** A diagram in a file: component tag with shorthand. */
export interface Diagram { type: string; key: string; at: number; line: number; raw: string; attrs: Record<string, string> }

export interface DiagramChange {
  file: string;                         // relative to the docs folder
  type: string;                         // component, e.g. flow
  key: string;                          // id or type#n, as in layout.json
  status: 'added' | 'removed' | 'changed';
  line: number;                         // line after (for removed ones: before)
  nodes: { added: string[]; removed: string[]; changed: string[]; moved: string[] };
  edges: { added: string[]; removed: string[]; changed: string[] };
  groups: { added: string[]; removed: string[] };
  attributes: string[];                 // "direction: tb → lr"
  lines: { added: string[]; removed: string[] };   // for types without a graph: changed lines
  mark: { before: Mark; after: Mark };
  at: { before?: number; after?: number };
  png?: { before?: string; after?: string };
}

export interface DiffResult { base: string; commit: string; changes: DiagramChange[]; files: number; skipped: string[] }

const norm = (t: string) => t.replace(/\r\n/g, '\n');

/** All diagrams of a .md or .viz file; containers (columns, card …) are searched, not counted themselves. */
export function diagramsIn(text: string, table: TypeTable): Diagram[] {
  text = norm(text);
  const masked = maskCode(text);
  const typeOf = (name: string) => { const n = name.toLowerCase(); return table.types.get(n) ?? table.types.get(n.replace(/^sd-/, '')); };
  const out: Diagram[] = [];
  const count = new Map<string, number>();
  const visit = (from: number, to: number) => {
    for (const el of findElements(masked, (n) => !!typeOf(n), from, to)) {
      const def = typeOf(el.name)!;
      // Order as layoutKeyFor in src/core/render.ts: all occurrences of the tag before
      const n = count.get(def.alias) ?? 0;
      count.set(def.alias, n + 1);
      if (def.htmlContent) { visit(el.innerStart, el.innerEnd); continue; }
      if (def.alias === 'code-file') continue;
      const attrs = Object.fromEntries(el.attrs.map((a) => [a.name, a.value]));
      out.push({
        type: def.alias, key: attrs.id || `${def.alias}#${n}`, at: el.outerStart, line: lineCol(text, el.outerStart).line,
        raw: el.selfClosing ? '' : text.slice(el.innerStart, el.innerEnd), attrs,
      });
    }
  };
  visit(0, masked.length);
  return out;
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Compare elements, connections and groups of two versions. */
export function graphDiff(before: GraphModel | null, after: GraphModel | null) {
  const nb = before?.nodes ?? new Map(), na = after?.nodes ?? new Map();
  const nodes = { added: [] as string[], removed: [] as string[], changed: [] as string[] };
  for (const [id, n] of na) {
    const o = nb.get(id);
    if (!o) nodes.added.push(id);
    else if (o.label !== n.label || o.desc !== n.desc || !sameList([...o.tags].sort(), [...n.tags].sort()) || !sameList(o.members, n.members) || o.group !== n.group) nodes.changed.push(id);
  }
  for (const id of nb.keys()) if (!na.has(id)) nodes.removed.push(id);
  // Connections: the same pair with the same arrow is the same one; several of them in order
  type E = GraphModel['edges'][number];
  const keyed = (edges: E[]) => {
    const seen = new Map<string, number>();
    return new Map(edges.map((e) => {
      const k = `${e.from}\u0000${e.arrow}\u0000${e.to}`;
      const i = seen.get(k) ?? 0;
      seen.set(k, i + 1);
      return [`${k}\u0000${i}`, e] as const;
    }));
  };
  const eb = keyed(before?.edges ?? []), ea = keyed(after?.edges ?? []);
  const edges = { added: [] as E[], removed: [] as E[], changed: [] as E[] };
  for (const [k, e] of ea) {
    const o = eb.get(k);
    if (!o) edges.added.push(e);
    else if (o.label !== e.label || !sameList([...o.tags].sort(), [...e.tags].sort())) edges.changed.push(e);
  }
  for (const [k, e] of eb) if (!ea.has(k)) edges.removed.push(e);
  const gb = before?.groups ?? new Map(), ga = after?.groups ?? new Map();
  const groups = { added: [...ga.keys()].filter((g) => !gb.has(g)), removed: [...gb.keys()].filter((g) => !ga.has(g)) };
  return { nodes, edges, groups };
}

/** Lines that occur in only one version (as a multiset, in the order of that version). */
export function lineDiff(before: string, after: string) {
  const split = (t: string) => t.split('\n').map((l) => l.trim()).filter(Boolean);
  const rest = (a: string[], b: string[]) => {
    const pool = new Map<string, number>();
    for (const l of b) pool.set(l, (pool.get(l) ?? 0) + 1);
    return a.filter((l) => { const n = pool.get(l) ?? 0; if (n) { pool.set(l, n - 1); return false; } return true; });
  };
  const b = split(before), a = split(after);
  return { added: rest(a, b), removed: rest(b, a) };
}

type Layout = Record<string, Record<string, { x: number; y: number }>>;

/** Compares two states of the docs: path → text before and after (missing = does not exist there). */
export function compareDocs(
  files: string[], read: { before(p: string): string | null; after(p: string): string | null },
  tables: { before: TypeTable; after: TypeTable },
): DiagramChange[] {
  const out: DiagramChange[] = [];
  const layoutOf = (side: 'before' | 'after', viz: string): Layout => {
    const t = read[side](viz.replace(/\.viz$/, '/layout.json'));
    try { return t ? JSON.parse(t) : {}; } catch { return {}; }
  };
  // A changed layout.json belongs to the .viz next to it (X/name/layout.json → X/name.viz)
  const pages = new Set<string>();
  for (const f of files) {
    if (/\.(md|viz)$/.test(f)) pages.add(f);
    else if (f.endsWith('/layout.json')) pages.add(f.replace(/\/layout\.json$/, '.viz'));
  }
  for (const file of [...pages].sort()) {
    const tb = read.before(file), ta = read.after(file);
    if (tb === null && ta === null) continue;
    const db = tb === null ? [] : diagramsIn(tb, tables.before);
    const da = ta === null ? [] : diagramsIn(ta, tables.after);
    const isViz = file.endsWith('.viz');
    const lb = isViz ? layoutOf('before', file) : {}, la = isViz ? layoutOf('after', file) : {};
    const byKey = (ds: Diagram[]) => new Map(ds.map((d) => [d.key, d]));
    const mb = byKey(db), ma = byKey(da);
    const keys = [...new Set([...da.map((d) => d.key), ...db.map((d) => d.key)])];
    for (const key of keys) {
      const b = mb.get(key), a = ma.get(key);
      const type = (a ?? b)!.type;
      const posB = lb[key] ?? {}, posA = la[key] ?? {};
      const moved = Object.keys({ ...posA, ...posB }).filter((id) => JSON.stringify(posA[id]) !== JSON.stringify(posB[id]));
      if (a && b && a.raw === b.raw && JSON.stringify(a.attrs) === JSON.stringify(b.attrs) && !moved.length) continue;
      const parse = (side: 'before' | 'after', d?: Diagram) => (d ? tables[side].types.get(d.type)?.graph?.(d.raw) ?? null : null);
      const gB = parse('before', b), gA = parse('after', a);
      const isGraph = !!(gB || gA);
      const g = isGraph ? graphDiff(gB, gA) : null;
      const label = (id: string) => (gA?.nodes.get(id) ?? gB?.nodes.get(id))?.label ?? id.replace(/^\$/, '');
      const edgeText = (e: GraphModel['edges'][number]) => `${label(e.from)} ${e.arrow} ${label(e.to)}${e.label ? `: ${e.label}` : ''}`;
      const attributes: string[] = [];
      for (const k of new Set([...Object.keys(a?.attrs ?? {}), ...Object.keys(b?.attrs ?? {})])) {
        const vb = b?.attrs[k], va = a?.attrs[k];
        if (a && b && vb !== va) attributes.push(`${k}: ${vb ?? '–'} → ${va ?? '–'}`);
      }
      const movedIds = moved.filter((id) => gA?.nodes.has(id) && !g?.nodes.added.includes(id));
      const pair = (e: GraphModel['edges'][number]) => [e.from, e.to];
      out.push({
        file, type, key, status: !b ? 'added' : !a ? 'removed' : 'changed', line: (a ?? b)!.line,
        nodes: {
          added: (g?.nodes.added ?? []).map(label), removed: (g?.nodes.removed ?? []).map(label),
          changed: (g?.nodes.changed ?? []).map(label), moved: movedIds.map(label),
        },
        edges: { added: (g?.edges.added ?? []).map(edgeText), removed: (g?.edges.removed ?? []).map(edgeText), changed: (g?.edges.changed ?? []).map(edgeText) },
        groups: { added: (g?.groups.added ?? []).map(label), removed: (g?.groups.removed ?? []).map(label) },
        attributes,
        lines: isGraph ? { added: [], removed: [] } : lineDiff(b?.raw ?? '', a?.raw ?? ''),
        mark: {
          before: { removed: g?.nodes.removed ?? [], edgesRemoved: (g?.edges.removed ?? []).map(pair) },
          after: {
            added: g?.nodes.added ?? [], changed: [...new Set([...(g?.nodes.changed ?? []), ...movedIds])],
            edgesAdded: (g?.edges.added ?? []).map(pair), edgesChanged: (g?.edges.changed ?? []).map(pair),
          },
        },
        at: { before: b?.at, after: a?.at },
      });
    }
  }
  return out;
}

const git = (cwd: string, args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/** Unpack the docs folder at `commit` into `dest`; null if it did not exist there yet. */
export function checkoutDocs(root: string, commit: string, dest: string): string | null {
  const top = gitRoot(root);
  if (!top) throw new Error(t('cli.diffNeedsGit'));
  const rel = path.relative(top, root).split(path.sep).join('/');
  try { git(top, ['cat-file', '-e', `${commit}:${rel || '.'}`]); } catch { return null; }
  const tar = execFileSync('git', ['archive', '--format=tar', commit, '--', rel || '.'], { cwd: top, maxBuffer: 512 * 1024 * 1024 });
  execFileSync('tar', ['-x', '-C', dest], { input: tar });
  return path.join(dest, rel);
}

/** Files in the docs folder that changed since `commit` (relative to the docs folder, without following renames). */
export function changedFiles(root: string, commit: string): string[] {
  const top = gitRoot(root)!;
  const rel = path.relative(top, root).split(path.sep).join('/');
  const inDocs = (p: string) => !rel || p === rel || p.startsWith(rel + '/');
  const strip = (p: string) => (rel ? p.slice(rel.length + 1) : p);
  const out = new Set<string>();
  for (const line of git(top, ['diff', '--name-only', '--no-renames', commit]).split('\n').filter(Boolean)) if (inDocs(line)) out.add(strip(line));
  for (const line of git(top, ['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean)) if (inDocs(line)) out.add(strip(line));
  return [...out].filter((p) => !p.startsWith('.superdoc/'));
}

export interface DiffOptions { commit: string; base: string; out: string; images: boolean; theme?: 'light' | 'dark'; renderer?: () => Promise<Renderer> }

/** Whole run: unpack, compare, draw, write the report. */
export async function runDiff(root: string, o: DiffOptions): Promise<DiffResult> {
  const files = changedFiles(root, o.commit);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'superdoc-diff-'));
  try {
    const beforeRoot = checkoutDocs(root, o.commit, tmp);
    const readIn = (dir: string | null) => (p: string) => {
      if (!dir) return null;
      try { return fs.readFileSync(path.join(dir, p), 'utf8'); } catch { return null; }
    };
    const emptyTable: TypeTable = { types: new Map(), issues: [] };
    const tables = { before: beforeRoot ? readTypes(beforeRoot) : emptyTable, after: readTypes(root) };
    const changes = compareDocs(files, { before: readIn(beforeRoot), after: readIn(root) }, tables);
    const skipped: string[] = [];
    // Only remove our own files from the last run, never the whole folder (--out . would be fatal otherwise)
    fs.mkdirSync(o.out, { recursive: true });
    for (const f of fs.readdirSync(o.out)) if (f === 'report.md' || f === 'bericht.md' || /^\d{2,}-.*-(before|after|vorher|nachher)\.png$/.test(f)) fs.rmSync(path.join(o.out, f)); // i18n-ok: old names
    let r: Renderer | null = null;
    if (o.images && changes.length && o.renderer) {
      try { r = await o.renderer(); } catch (e) { skipped.push(t('cli.diffAllImages', { error: (e as Error).message.split('\n')[0] })); }
    }
    if (r) {
      try {
        for (const [i, c] of changes.entries()) {
          const base = `${String(i + 1).padStart(2, '0')}-${c.file.replace(/[/\\]/g, '_').replace(/\.(md|viz)$/, '')}-${c.key.replace(/[^\w-]+/g, '_')}`;
          const shot = async (side: 'before' | 'after', dir: string) => {
            const at = c.at[side];
            if (at === undefined) return undefined;
            const png = path.join(o.out, `${base}-${side}.png`);
            try {
              await r.render(dir, { file: c.file, at, theme: o.theme, out: png, mark: c.mark[side] });
              return png;
            } catch (e) {
              skipped.push(`${c.file} (${c.key}, ${side === 'before' ? t('cli.diffBefore') : t('cli.diffAfter')}): ${(e as Error).message.split('\n')[0]}`);
              return undefined;
            }
          };
          c.png = { before: beforeRoot ? await shot('before', beforeRoot) : undefined, after: await shot('after', root) };
        }
      } finally { r.close(); }
    }
    const result: DiffResult = { base: o.base, commit: o.commit, changes, files: files.length, skipped };
    fs.writeFileSync(path.join(o.out, 'report.md'), formatDiffMarkdown(result, o.out));
    return result;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const STATUS = { added: 'cli.diffStatusAdded', removed: 'cli.diffStatusRemoved', changed: 'cli.diffStatusChanged' } as const;

function items(c: DiagramChange): string[] {
  const out: string[] = [];
  const quote = (x: string) => t('cli.diffQuote', { text: x });
  const list = (title: string, xs: string[]) => { if (xs.length) out.push(`${title}: ${xs.map(quote).join(', ')}`); };
  list(t('cli.diffNodesAdded'), c.nodes.added);
  list(t('cli.diffNodesRemoved'), c.nodes.removed);
  list(t('cli.diffNodesChanged'), c.nodes.changed);
  list(t('cli.diffNodesMoved'), c.nodes.moved);
  list(t('cli.diffEdgesAdded'), c.edges.added);
  list(t('cli.diffEdgesRemoved'), c.edges.removed);
  list(t('cli.diffEdgesChanged'), c.edges.changed);
  list(t('cli.diffGroupsAdded'), c.groups.added);
  list(t('cli.diffGroupsRemoved'), c.groups.removed);
  if (c.attributes.length) out.push(`${t('cli.diffAttributes')}: ${c.attributes.join(', ')}`);
  const lines = (title: string, xs: string[]) => {
    if (!xs.length) return;
    const shown = xs.slice(0, 8).map((x) => quote(x.length > 80 ? x.slice(0, 77) + '…' : x));
    out.push(`${title}: ${shown.join(', ')}${xs.length > 8 ? t('cli.diffMore', { n: xs.length - 8 }) : ''}`);
  };
  lines(t('cli.diffLinesAdded'), c.lines.added);
  lines(t('cli.diffLinesRemoved'), c.lines.removed);
  return out;
}

/** Report as Markdown, e.g. as an MR comment; images relative to the output folder. */
export function formatDiffMarkdown(r: DiffResult, outDir: string): string {
  const lines = [`# ${t('cli.diffTitle')}`, '', t('cli.diffComparedWith', { base: r.base, commit: r.commit.slice(0, 8) }), ''];
  if (!r.changes.length) {
    lines.push(r.files ? t('cli.diffNoDiagramChanges', { n: r.files }) : t('cli.diffNoDocChanges'));
    return lines.join('\n') + '\n';
  }
  const count = (s: DiagramChange['status']) => r.changes.filter((c) => c.status === s).length;
  lines.push(t('cli.diffSummary', { n: r.changes.length, added: count('added'), changed: count('changed'), removed: count('removed') }), '');
  for (const c of r.changes) {
    const where = c.key.includes('#') ? t('cli.diffLine', { line: c.line }) : t('cli.diffLineId', { line: c.line, id: c.key });
    lines.push(`## ${c.file}: ${c.type} (${t(STATUS[c.status])})`, '', where, '');
    const it = items(c);
    if (it.length) lines.push(...it.map((x) => `- ${x}`), '');
    else if (c.status === 'changed') lines.push(`- ${t('cli.diffOnlySpelling')}`, '');
    const img = (p?: string) => (p ? `![](${path.relative(outDir, p).split(path.sep).join('/')})` : '–');
    if (c.png?.before || c.png?.after) lines.push(`| ${t('cli.diffBeforeTitle')} | ${t('cli.diffAfterTitle')} |`, '|---|---|', `| ${img(c.png.before)} | ${img(c.png.after)} |`, '');
  }
  if (r.skipped.length) lines.push(`## ${t('cli.diffNotDrawnTitle')}`, '', ...r.skipped.map((s) => `- ${s}`), '');
  return lines.join('\n') + '\n';
}

/** Short version for the terminal. */
export function formatDiffText(r: DiffResult, cwd: string, outDir: string): string {
  if (!r.changes.length) return t('cli.diffNone', { base: r.base }) + '\n';
  const lines: string[] = [];
  for (const c of r.changes) {
    lines.push(`${c.file}:${c.line}  ${c.type} ${t(STATUS[c.status])}`);
    for (const x of items(c)) lines.push(`  ${x}`);
  }
  for (const s of r.skipped) lines.push(t('cli.diffNotDrawn', { item: s }));
  lines.push('', t('cli.diffReport', { file: path.relative(cwd, path.join(outDir, 'report.md')) || path.join(outDir, 'report.md') }));
  return lines.join('\n') + '\n';
}
