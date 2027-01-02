// `dyadox new <template> "Title"`: new page from templates/<template>.md.
// `dyadox adr import <folder>`: take over ADRs in the style of adr-tools (section 8).
// `dyadox check --fix`: set the status of superseded pages (section 6).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToRead, pathToWrite } from './storage/inside';
import { walk } from './check';
import { readTemplatesIn } from './agentDocs';
import { instantiate } from '../src/core/templates';
import { setFrontmatterValue, readFrontmatter, frontmatterRange, asList } from '../src/core/frontmatter';
import { supersedesFixes } from './checkPages';
import { relativeFrom, resolveLink, isPage } from '../src/core/paths';
import { isClosedStatus, supersededWord } from '../src/core/status';
import { t } from '../src/core/i18n/index';

export interface NewResult { path: string; template: string; number?: number; superseded?: string }

function gitUser(cwd: string): string {
  try { return execFileSync('git', ['config', 'user.name'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return ''; }
}

/** Creates the page. `supersedes`: path (relative to the docs folder) of a page that is superseded. */
export function runNew(root: string, name: string, title: string, o: { folder?: string; supersedes?: string } = {}): NewResult {
  const templates = readTemplatesIn(root);
  const tpl = templates.find((t) => t.name === name);
  if (!tpl) {
    throw new Error(templates.length
      ? t('cli.newTemplateMissing', { name, available: templates.map((x) => x.name).join(', ') })
      : t('cli.newNoTemplates'));
  }
  if (tpl.error) throw new Error(t('cli.newTemplateError', { file: tpl.file, error: tpl.error }));
  if (!title.trim()) throw new Error(t('cli.newTitleMissing'));
  const files = walk(root);
  const page = instantiate(tpl, { title, folder: o.folder, files, author: gitUser(root) });
  let text = page.text;
  let superseded: string | undefined;
  if (o.supersedes) {
    const old = o.supersedes.replace(/\\/g, '/');
    if (!files.includes(old)) throw new Error(t('cli.newSupersedesMissing', { page: old }));
    text = setFrontmatterValue(text, 'supersedes', [relativeFrom(page.path, old)]);
    const oldText = fs.readFileSync(path.join(root, old), 'utf8');
    const st = String(readFrontmatter(oldText).data.status ?? '');
    if (!isClosedStatus(st)) {
      fs.writeFileSync(path.join(root, old), setFrontmatterValue(oldText, 'status', supersededWord(st)));
      superseded = old;
    }
  }
  const abs = pathToWrite(root, page.path);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text, { flag: 'wx' });
  return { path: page.path, template: tpl.name, number: page.number, superseded };
}

/** `check --fix`: set the status of superseded pages. Returns the changed pages. */
export function fixSupersedes(root: string): string[] {
  const texts = new Map<string, string>();
  for (const p of walk(root)) if (isPage(p)) texts.set(p, fs.readFileSync(path.join(root, p), 'utf8'));
  const fixes = supersedesFixes(texts);
  for (const [p, t] of fixes) fs.writeFileSync(path.join(root, p), t);
  return [...fixes.keys()];
}

// ---------------------------------------------------------------------------------------------
// Taking over from adr-tools

export interface AdrChange { file: string; before: string; after: string; notes: string[] }

const SUPERSEDED_RE = /^superseded\s+by\s+\[[^\]]*\]\(([^)\s]+)\)/i;

/**
 * Front matter for ADRs without front matter: `status` from "## Status", `date` from "Date: …". "Superseded by [3. …](0003-….md)"
 * becomes `status: superseded`, and on the newer page `supersedes: [0001-….md]`. The text stays as it is.
 */
export function planAdrImport(root: string, dir: string): AdrChange[] {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error(t('cli.notAFolder', { path: dir }));
  const files = fs.readdirSync(abs).filter((f) => /^\d+.*\.md$/i.test(f)).sort().map((f) => (dir ? `${dir}/${f}` : f));
  const texts = new Map(files.map((f) => [f, fs.readFileSync(pathToRead(root, f), 'utf8')]));
  const next = new Map(texts);
  const notes = new Map<string, string[]>();
  const note = (f: string, n: string) => notes.set(f, [...(notes.get(f) ?? []), n]);
  for (const f of files) {
    let t = next.get(f)!;
    const fm = readFrontmatter(t).data;
    const st = /^#{2,3}[ \t]+Status[ \t]*\r?\n+[ \t]*([^\n#][^\n]*)/im.exec(t)?.[1]?.trim();
    const date = /^(?:Date|Datum)[ \t]*:[ \t]*(\d{4}-\d{2}-\d{2})/im.exec(t)?.[1]; // i18n-ok: German heading of older ADRs
    if (fm.status === undefined && st) {
      const sup = SUPERSEDED_RE.exec(st);
      if (sup) {
        t = setFrontmatterValue(t, 'status', 'superseded');
        const newer = resolveLink(f, sup[1]);
        if (newer && next.has(newer)) {
          const nt = next.get(newer)!;
          const list = asList(readFrontmatter(nt).data.supersedes);
          const rel = relativeFrom(newer, f);
          if (!list.includes(rel)) {
            next.set(newer, setFrontmatterValue(nt, 'supersedes', [...list, rel]));
            note(newer, `supersedes: ${rel}`);
          }
        }
        note(f, 'status: superseded');
      } else {
        const word = st.split(/\s+/)[0].toLowerCase();
        t = setFrontmatterValue(t, 'status', word);
        note(f, `status: ${word}`);
      }
    }
    if (fm.date === undefined && date) { t = setFrontmatterValue(t, 'date', date); note(f, `date: ${date}`); }
    next.set(f, t);
  }
  return files.filter((f) => next.get(f) !== texts.get(f))
    .map((f) => ({ file: f, before: texts.get(f)!, after: next.get(f)!, notes: notes.get(f) ?? [] }));
}

/** Shows the changes as front matter before/after. */
export function formatAdrImport(changes: AdrChange[], written: boolean): string {
  if (!changes.length) return t('cli.adrNothing') + '\n';
  const head = (text: string) => { const r = frontmatterRange(text); return r ? text.slice(0, r.to).trimEnd() : t('cli.adrNoFrontmatter'); };
  const out = changes.map((c) => `${c.file}\n${head(c.after).split('\n').map((l) => `  + ${l}`).join('\n')}`);
  out.push('', written
    ? t('cli.adrWritten', { n: changes.length })
    : t('cli.adrPreview', { n: changes.length }));
  return out.join('\n') + '\n';
}

export function writeAdrImport(root: string, changes: AdrChange[]) {
  for (const c of changes) fs.writeFileSync(pathToWrite(root, c.file), c.after);
}
