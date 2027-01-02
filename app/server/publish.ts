// `dyadox publish`: checks a docs folder, packs it and sends it to a Dyadox Hub, which shows it as a repo space.
// What the hub expects (manifest, package, dyadox.yml, answers) is described in the hub's docs (publishing API).
// Everything that can be checked without the hub is checked here first, so
// errors stop the pipeline with readable messages before anything is sent.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { parseDocument, isMap, isSeq, isScalar } from 'yaml';
import { IGNORED } from './storage/fsStorage';
import { walk, formatText, type CheckResult } from './check';
import { checkDocs } from './checkMermaid';
import { t } from '../src/core/i18n/index';

/** Name of the publish configuration in the docs folder (not dyadox.yaml, which holds the editor's settings). */
export const CONFIG_FILE = 'dyadox.yml';

/** Extensions a hub accepts by default; anything else stays out of the package and is named. */
export const PUBLISH_EXTENSIONS = ['.md', '.viz', '.yaml', '.yml', '.json', '.css', '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.txt'];

export interface PublishFile { path: string; content: Buffer }

/** Files for the package and the ones left out: type not allowed, or a symbolic link. Hidden files are left out silently. */
export interface Collected { files: PublishFile[]; skipped: string[] }

/** A problem in dyadox.yml as a message key of the CLI catalog with its parameters. */
export interface ConfigProblem {
  key: 'publishYmlInvalid' | 'publishYmlSpace' | 'publishYmlField' | 'publishYmlVisibility' | 'publishYmlAi' | 'publishYmlRole' | 'publishYmlGroups' | 'publishYmlUnknown'
    | 'publishYmlDetailSingle' | 'publishYmlDetailValue' | 'publishYmlDetailText' | 'publishYmlContact' | 'publishYmlLinks' | 'publishYmlLink' | 'publishYmlLinksMax';
  params: Record<string, string>;
}

/** Codes the hub finds in its own index (also across spaces), so the CLI does not send them. */
const HUB_CODES = new Set(['link-missing', 'anchor-missing', 'frontmatter-link']);
/** Most findings a manifest carries; the hub keeps no more either. */
export const MAX_FINDINGS = 500;

/** Warnings and notes of the check for the hub, which shows them as findings of the pages (errors stop before). */
export function reportedFindings(check: CheckResult) {
  return check.issues
    .filter((i) => i.severity !== 'error' && !HUB_CODES.has(i.code))
    .slice(0, MAX_FINDINGS)
    .map((i) => ({ file: i.file, line: i.line, code: i.code, severity: i.severity, message: i.message }));
}

export interface PublishConfig { space?: string; errors: ConfigProblem[]; warnings: ConfigProblem[] }

/** Where the files come from, for the manifest. */
export interface SourceInfo {
  repoUrl?: string;
  commit: string;
  branch: string;
  docsPath: string;
  editUrlTemplate?: string;
  mergeRequest?: string;
  committedAt: string;
}

// ---------------------------------------------------------------------------------------------
// Files

const isHidden = (rel: string) => rel.split('/').some((s) => s.startsWith('.') || IGNORED.has(s));

/** Files of the docs folder Git knows or would add (so .gitignore counts); null outside a Git repository. */
function gitFiles(root: string): string[] | null {
  try {
    const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024,
    });
    return [...new Set(out.split('\0').filter(Boolean))];
  } catch {
    return null;
  }
}

export function collectFiles(root: string, extensions = PUBLISH_EXTENSIONS): Collected {
  const listed = gitFiles(root) ?? walk(root);
  const allowed = new Set(extensions.map((e) => e.toLowerCase()));
  const files: PublishFile[] = [];
  const skipped: string[] = [];
  for (const rel of listed.map((p) => p.split(path.sep).join('/')).sort()) {
    if (isHidden(rel)) continue;
    const abs = path.join(root, rel);
    const st = fs.lstatSync(abs, { throwIfNoEntry: false });
    if (!st || st.isDirectory()) continue; // deleted in the working copy, or a folder from walk()
    if (st.isSymbolicLink() || !st.isFile()) { skipped.push(rel); continue; }
    if (!allowed.has(path.extname(rel).toLowerCase())) { skipped.push(rel); continue; }
    files.push({ path: rel, content: fs.readFileSync(abs) });
  }
  return { files, skipped };
}

// ---------------------------------------------------------------------------------------------
// dyadox.yml: the same rules as the hub, so a mistake shows before the upload

const ROLES = new Set(['read', 'comment', 'edit']);
const FIELDS = new Set(['space', 'name', 'parent', 'access', 'visibility', 'ai', 'type', 'team', 'status', 'description', 'contact', 'links']);

// Catalog details (hub decision 5): mistakes are warnings, the hub leaves the field or link out and publishes anyway
const DETAIL_VALUES: Record<string, string[]> = {
  type: ['service', 'app', 'library', 'job', 'infrastructure'],
  status: ['experimental', 'production', 'deprecated'],
};
const DETAIL_TEXT: Record<string, number> = { team: 100, description: 300 };
const MAX_LINKS = 20;

/** An http(s) address without user and password. */
function isWebAddress(value: string): boolean {
  try {
    const u = new URL(value);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && !!u.hostname && value.length <= 2000;
  } catch {
    return false;
  }
}

const isMail = (value: string) => /^[^\s@<>()"]+@[^\s@<>()"]+\.[^\s@<>()"]+$/.test(value);

/** A path in the docs folder, with an optional #anchor: relative, without .. and without a scheme. */
function isDocsPath(value: string): boolean {
  const file = value.split('#')[0];
  return !!file && !file.includes(':') && !file.startsWith('/') && !file.includes('\\') && !file.split('/').some((p) => p === '..' || p === '.' || p === '');
}

function checkLinks(value: unknown, warnings: ConfigProblem[]): void {
  if (value === null || (isScalar(value) && (value.value === null || value.value === ''))) return;
  if (!isSeq(value)) { warnings.push({ key: 'publishYmlLinks', params: {} }); return; }
  value.items.forEach((entry, i) => {
    if (i === MAX_LINKS) warnings.push({ key: 'publishYmlLinksMax', params: { max: String(MAX_LINKS) } });
    if (i >= MAX_LINKS) return;
    const field = (name: string) => {
      const v = isMap(entry) ? entry.get(name, true) : undefined;
      return isScalar(v) && typeof v.value === 'string' ? v.value.trim() : '';
    };
    const title = field('title');
    const url = field('url');
    const target = url.split('#')[0].includes(':') ? isWebAddress(url) : isDocsPath(url);
    if (!title || title.length > 100 || !target) warnings.push({ key: 'publishYmlLink', params: { index: String(i + 1) } });
  });
}

function checkDetail(key: string, v: string, warnings: ConfigProblem[]): void {
  if (!v) return;
  if (DETAIL_VALUES[key] && !DETAIL_VALUES[key].includes(v)) warnings.push({ key: 'publishYmlDetailValue', params: { field: key, allowed: DETAIL_VALUES[key].join(', '), value: v } });
  if (DETAIL_TEXT[key] && v.length > DETAIL_TEXT[key]) warnings.push({ key: 'publishYmlDetailText', params: { field: key, max: String(DETAIL_TEXT[key]) } });
  if (key === 'contact' && !(v.toLowerCase().startsWith('mailto:') ? isMail(v.slice(7)) : isMail(v) || isWebAddress(v))) warnings.push({ key: 'publishYmlContact', params: {} });
}

export function readConfig(text: string): PublishConfig {
  const errors: ConfigProblem[] = [];
  const warnings: ConfigProblem[] = [];
  const doc = parseDocument(text);
  if (doc.errors.length) return { errors: [{ key: 'publishYmlInvalid', params: { message: doc.errors[0].message.split('\n')[0] } }], warnings };
  const root = doc.contents;
  if (root === null) return { errors, warnings };
  if (!isMap(root)) return { errors: [{ key: 'publishYmlInvalid', params: { message: 'space: …' } }], warnings };
  let space: string | undefined;
  for (const item of root.items) {
    const key = isScalar(item.key) ? String(item.key.value) : '';
    const value = item.value;
    if (!FIELDS.has(key)) { warnings.push({ key: 'publishYmlUnknown', params: { field: key } }); continue; }
    if (key === 'access') {
      if (value === null || (isScalar(value) && (value.value === null || value.value === ''))) continue;
      if (!isMap(value)) { errors.push({ key: 'publishYmlGroups', params: { role: 'access' } }); continue; }
      for (const entry of value.items) {
        const role = isScalar(entry.key) ? String(entry.key.value) : '';
        if (!ROLES.has(role)) { errors.push({ key: 'publishYmlRole', params: { role } }); continue; }
        const groups = isSeq(entry.value) ? entry.value.items : [entry.value];
        if (groups.some((g) => !isScalar(g) || typeof g.value !== 'string' || !g.value.trim())) errors.push({ key: 'publishYmlGroups', params: { role } });
      }
      continue;
    }
    if (key === 'links') { checkLinks(value, warnings); continue; }
    const detail = key in DETAIL_VALUES || key in DETAIL_TEXT || key === 'contact';
    if (value !== null && !isScalar(value)) {
      if (detail) warnings.push({ key: 'publishYmlDetailSingle', params: { field: key } });
      else errors.push({ key: 'publishYmlField', params: { field: key } });
      continue;
    }
    const v = value === null || value.value === null ? '' : String(value.value).trim();
    if (detail) { checkDetail(key, v, warnings); continue; }
    if (key === 'space' && v) space = v;
    if (key === 'visibility' && v && v !== 'internal' && v !== 'restricted') errors.push({ key: 'publishYmlVisibility', params: { value: v } });
    if (key === 'ai' && v && v !== 'true' && v !== 'false') errors.push({ key: 'publishYmlAi', params: { value: v } });
  }
  return { space, errors, warnings };
}

// ---------------------------------------------------------------------------------------------
// Source: GitLab CI, GitHub Actions or plain Git

export type Git = (args: string[], cwd: string) => string | null;

export const runGit: Git = (args, cwd) => {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
};

/** An https remote without user and password, or nothing: the hub shows it, so no credentials. */
function cleanRemote(url: string | null): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
    u.username = '';
    u.password = '';
    return u.toString().replace(/\.git$/, '');
  } catch {
    return undefined;
  }
}

/** Commit, branch and edit address of the docs folder; null without a Git repository or commit. */
export function sourceInfo(root: string, env: NodeJS.ProcessEnv = process.env, git: Git = runGit): SourceInfo | null {
  // Without git in the CI image the runner still says where the checkout is and which commit it holds
  const top = git(['rev-parse', '--show-toplevel'], root) ?? (env.GITLAB_CI ? env.CI_PROJECT_DIR : env.GITHUB_ACTIONS ? env.GITHUB_WORKSPACE : undefined);
  const head = git(['rev-parse', 'HEAD'], root) ?? (env.GITLAB_CI ? env.CI_COMMIT_SHA : env.GITHUB_ACTIONS ? env.GITHUB_SHA : undefined);
  if (!top || !head) return null;
  const docsPath = path.relative(top, root).split(path.sep).join('/');
  const prefix = docsPath ? `${docsPath}/` : '';
  const committedAt = git(['log', '-1', '--format=%cI'], root) ?? new Date().toISOString();
  const local = git(['rev-parse', '--abbrev-ref', 'HEAD'], root);
  if (env.GITLAB_CI && env.CI_PROJECT_URL) {
    const branch = env.CI_COMMIT_BRANCH || env.CI_MERGE_REQUEST_SOURCE_BRANCH_NAME || env.CI_COMMIT_REF_NAME || local || 'HEAD';
    return {
      repoUrl: env.CI_PROJECT_URL,
      commit: env.CI_COMMIT_SHA || head,
      branch,
      docsPath,
      editUrlTemplate: `${env.CI_PROJECT_URL}/-/edit/${branch}/${prefix}{path}`,
      mergeRequest: env.CI_MERGE_REQUEST_IID || undefined,
      committedAt: env.CI_COMMIT_TIMESTAMP || committedAt,
    };
  }
  if (env.GITHUB_ACTIONS && env.GITHUB_REPOSITORY) {
    const repoUrl = `${env.GITHUB_SERVER_URL || 'https://github.com'}/${env.GITHUB_REPOSITORY}`;
    const branch = env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME || local || 'HEAD';
    const pr = /^refs\/pull\/(\d+)\//.exec(env.GITHUB_REF ?? '')?.[1];
    return {
      repoUrl, commit: env.GITHUB_SHA || head, branch, docsPath,
      editUrlTemplate: `${repoUrl}/edit/${branch}/${prefix}{path}`,
      mergeRequest: pr, committedAt,
    };
  }
  return { repoUrl: cleanRemote(git(['remote', 'get-url', 'origin'], root)), commit: head, branch: local || 'HEAD', docsPath, committedAt };
}

// ---------------------------------------------------------------------------------------------
// Package: tar (ustar, PAX for long or non-ASCII paths) and gzip, without a dependency

const BLOCK = 512;

function header(name: string, size: number, type: '0' | 'x'): Buffer {
  const h = Buffer.alloc(BLOCK);
  const put = (text: string, at: number, len: number) => h.write(text, at, len, 'ascii');
  const octal = (n: number, len: number) => n.toString(8).padStart(len - 1, '0') + '\0';
  put(name, 0, 100);
  put(octal(0o644, 8), 100, 8);
  put(octal(0, 8), 108, 8);
  put(octal(0, 8), 116, 8);
  put(octal(size, 12), 124, 12);
  put(octal(0, 12), 136, 12); // mtime 0: the same files give the same package and checksum
  put('        ', 148, 8);
  put(type, 156, 1);
  put('ustar\0', 257, 6);
  put('00', 263, 2);
  let sum = 0;
  for (const b of h) sum += b;
  put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return h;
}

const pad = (n: number) => Buffer.alloc((BLOCK - (n % BLOCK)) % BLOCK);

/** One PAX record "<length> path=<name>\n"; the length counts itself. */
function paxPath(name: string): Buffer {
  const body = ` path=${name}\n`;
  const bytes = Buffer.byteLength(body);
  let len = bytes + 1;
  while (String(len).length + bytes !== len) len = String(len).length + bytes;
  return Buffer.from(`${len}${body}`, 'utf8');
}

export function tarGz(files: PublishFile[]): Buffer {
  const parts: Buffer[] = [];
  for (const f of files) {
    const ascii = /^[\x20-\x7e]*$/.test(f.path);
    if (!ascii || f.path.length > 100) {
      const pax = paxPath(f.path);
      parts.push(header('PaxHeader', pax.length, 'x'), pax, pad(pax.length));
    }
    const short = f.path.replace(/[^\x20-\x7e]/g, '_').slice(-100);
    parts.push(header(short, f.content.length, '0'), f.content, pad(f.content.length));
  }
  parts.push(Buffer.alloc(BLOCK * 2));
  return zlib.gzipSync(Buffer.concat(parts), { level: 9 });
}

// ---------------------------------------------------------------------------------------------
// Publish

export interface PublishOptions {
  root: string;
  hub?: string;
  token?: string;
  preview?: string;
  space?: string;
  editUrl?: string;
  dryRun?: boolean;
  version: string;
  env?: NodeJS.ProcessEnv;
  git?: Git;
  fetch?: typeof fetch;
}

/** The hub's answer (PublicationDto), as far as the CLI shows it. */
export interface Publication {
  status: 'Published' | 'Unchanged' | 'Rejected';
  space: string;
  changed: { added: number; changed: number; removed: number };
  warnings: string[];
  errors: string[];
  url: string;
}

export type PublishResult =
  | { kind: 'missing'; what: 'hub' | 'token' | 'space' | 'git' }
  | { kind: 'config'; config: PublishConfig }
  | { kind: 'check'; check: CheckResult }
  | { kind: 'empty'; skipped: string[] }
  | { kind: 'built'; files: number; bytes: number; skipped: string[]; warnings: ConfigProblem[]; check: CheckResult; space: string }
  | { kind: 'answer'; files: number; bytes: number; skipped: string[]; warnings: ConfigProblem[]; check: CheckResult; publication: Publication }
  | { kind: 'failed'; files: number; bytes: number; skipped: string[]; status: number; title: string; detail?: string };

export async function runPublish(o: PublishOptions): Promise<PublishResult> {
  const env = o.env ?? process.env;
  const hub = (o.hub ?? env.DYADOX_HUB)?.replace(/\/+$/, '');
  const token = o.token ?? env.DYADOX_TOKEN;
  if (!o.dryRun && !hub) return { kind: 'missing', what: 'hub' };
  if (!o.dryRun && !token) return { kind: 'missing', what: 'token' };

  const configPath = path.join(o.root, CONFIG_FILE);
  const config = fs.existsSync(configPath) ? readConfig(fs.readFileSync(configPath, 'utf8')) : { errors: [], warnings: [] };
  if (config.errors.length) return { kind: 'config', config };
  const space = o.space ?? config.space;
  if (!space) return { kind: 'missing', what: 'space' };
  if (o.space && config.space && o.space !== config.space) {
    return { kind: 'config', config: { ...config, errors: [{ key: 'publishYmlSpace', params: { space: config.space, option: o.space } }] } };
  }

  const check = await checkDocs(o.root);
  if (check.issues.some((i) => i.severity === 'error')) return { kind: 'check', check };

  const source = sourceInfo(o.root, env, o.git ?? runGit);
  if (!source) return { kind: 'missing', what: 'git' };
  if (o.editUrl) source.editUrlTemplate = o.editUrl;

  const { files, skipped } = collectFiles(o.root);
  if (!files.length) return { kind: 'empty', skipped };
  const pkg = tarGz(files);
  const base = { files: files.length, bytes: pkg.length, skipped };
  if (o.dryRun) return { kind: 'built', ...base, warnings: config.warnings, check, space };

  const manifest = {
    space,
    preview: o.preview ?? null,
    source,
    cli: { version: o.version },
    files: files.length,
    sha256: createHash('sha256').update(pkg).digest('hex'),
    findings: reportedFindings(check),
  };
  const form = new FormData();
  form.append('manifest', new Blob([JSON.stringify(manifest)], { type: 'application/json' }), 'manifest.json');
  form.append('package', new Blob([new Uint8Array(pkg)], { type: 'application/gzip' }), 'docs.tar.gz');
  let response: Response;
  try {
    response = await (o.fetch ?? fetch)(`${hub}/api/v1/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      body: form,
      signal: AbortSignal.timeout(300_000),
    });
  } catch (e) {
    const cause = (e as { cause?: { message?: string } }).cause?.message;
    return { kind: 'failed', ...base, status: 0, title: (e as Error).message, detail: cause };
  }
  const body = await response.json().catch(() => null) as (Publication & { title?: string; detail?: string }) | null;
  if (body && (response.ok || (response.status === 400 && body.status === 'Rejected'))) {
    return { kind: 'answer', ...base, warnings: config.warnings, check, publication: body };
  }
  return { kind: 'failed', ...base, status: response.status, title: body?.title ?? response.statusText, detail: body?.detail };
}

const size = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} kB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** What the pipeline shows; ok is false on everything that should stop it. */
export function formatPublish(r: PublishResult): { lines: string[]; ok: boolean } {
  switch (r.kind) {
    case 'missing': {
      const key = { hub: 'cli.publishNeedsHub', token: 'cli.publishNeedsToken', space: 'cli.publishNeedsSpace', git: 'cli.publishNeedsGit' } as const;
      return { lines: [t(key[r.what])], ok: false };
    }
    case 'config': return { lines: r.config.errors.map((e) => `✖ ${t(`cli.${e.key}`, e.params)}`), ok: false };
    case 'check': return { lines: [t('cli.publishCheckFailed'), '', formatText({ ...r.check, issues: r.check.issues.filter((i) => i.severity === 'error') })], ok: false };
    case 'empty': return { lines: [t('cli.publishEmpty')], ok: false };
    default: break;
  }
  const lines = [t('cli.publishChecked')];
  if (r.skipped.length) lines.push(t('cli.publishSkipped', { files: r.skipped.join(', ') }));
  if (r.kind !== 'failed') for (const w of r.warnings) lines.push(`⚠ ${t(`cli.${w.key}`, w.params)}`);
  if (r.kind === 'built') return { lines: [...lines, t('cli.publishBuilt', { files: r.files, size: size(r.bytes), space: r.space })], ok: true };
  if (r.kind === 'failed') {
    if (r.status === 0) return { lines: [...lines, t('cli.publishUnreachable', { message: r.detail ?? r.title })], ok: false };
    return { lines: [...lines, t('cli.publishFailed', { status: r.status, title: r.title }), ...(r.detail ? [`  ${r.detail}`] : [])], ok: false };
  }
  const p = r.publication;
  lines.push(t('cli.publishSent', { files: r.files, size: size(r.bytes) }));
  if (p.status === 'Rejected') return { lines: [...lines, t('cli.publishRejected'), ...p.errors.map((e) => `  ${e}`)], ok: false };
  lines.push(p.status === 'Unchanged'
    ? t('cli.publishUnchanged', { space: p.space })
    : t('cli.publishPublished', { space: p.space, ...p.changed }));
  for (const w of p.warnings) lines.push(`⚠ ${w}`);
  lines.push(`→ ${p.url}`);
  return { lines, ok: true };
}
