// Command `dyadox`: opens the documentation of the current project in its own window (like `code .`).
//
//   dyadox [folder]      open folder (otherwise docs/ in the Git root, otherwise the current folder)
//   dyadox stop          stop the background process
//   dyadox status        shows whether the background process is running
//   dyadox check [folder|file] [--format …] [--changed]    check the docs (exit code 1 only on errors)
//   dyadox docs [folder] [--check|--stdout]                  generate AGENTS.md for AI agents
//   dyadox init [folder] [--lang de]                         set up docs (diagram types, theme, AGENTS.md)
//   dyadox render <file> [--block n] [--theme dark] …        page or diagram as PNG, with layout findings
//   dyadox diff [folder] [--base ref] [--out folder] …       diagram changes since the target branch, with images
//   dyadox drift [folder] [--base ref | --all] [--fix] …     pages whose code changed without the page being adjusted
//   dyadox build [folder] [--out folder] [--no-html] …       static site and llms.txt
//   dyadox new <template> "Title" [--folder …] [--json]      create a page from templates/<template>.md
//   dyadox adr import <folder> [--write]                     take over ADRs from adr-tools (add front matter)
//   dyadox mcp [folder] [--read-only]                        MCP server over stdio for AI clients
//   dyadox mcp --tools                                       the read-only tools as JSON (the hub embeds them)
//   dyadox convert [folder|file] [--write] [--json]          Mermaid blocks → Dyadox diagrams (--to mermaid: back)
//   dyadox publish [folder] --hub <url> --token <t> …        check, pack and send the docs to a Dyadox Hub
//
// The first call starts a background process (daemon.ts). Every further call only tells it
// "open project X" and exits immediately.
import { spawn, type SpawnOptions } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PORT, VERSION, ensureToken, startDaemon } from './daemon';
import { folderTrusted, initServerLocale, stateDir } from './prefs';
import { gitRoot } from './storage/fsStorage';
import { docsRoot, pathToWrite } from './storage/inside';
import { readTypes, formatText, formatJson, errorCount } from './check';
import { checkDocs } from './checkMermaid';
import { FORMATS, formatGitlab, formatSarif, formatJunit, type Format } from './report';
import { resolveBase, changedSince, selectChanged, gitRoot as gitTop, isShallow } from './changed';
import { writeAgents, generateSection, readTemplatesIn, projectDocLang, typesInLang } from './agentDocs';
import { initDocs } from './init';
import { CATALOG, fileTexts, typeStatuses, updateTypes, keepTypes, addType } from './types';
import { isUpdate, type TypeStatus } from '../src/core/catalog';
import { findAppBrowser } from './browser';
import { renderPage, openRenderer, formatRender } from './render';
import { runDiff, formatDiffText } from './diff';
import { runBuild, formatBuild } from './build';
import { runDrift, formatDrift } from './drift';
import { isSpecFile } from '../src/core/typePaths';
import { startMcp, mcpTools } from './mcp';
import { runConvert, formatConvert, runExport, formatExport } from './convert';
import { runPublish, formatPublish } from './publish';
import { runNew, fixSupersedes, planAdrImport, formatAdrImport, writeAdrImport } from './newPage';
import { getLocale, t, translate } from '../src/core/i18n/index';
import { cleanLang, setDocLang } from '../src/core/i18n/docLang';

/** Help text in the UI language (set before main() runs). */
const help = () => t('cli.help', { version: VERSION, port: DEFAULT_PORT });

const here = path.dirname(fileURLToPath(import.meta.url));
/** Built frontend: ../dist lies next to the bundled CLI */
const distDir = process.env.DYADOX_DIST ?? path.resolve(here, '../dist');
/** Bundled handbook wiki: lives in the package under fixtures/handbuch (German, also the starter for `dyadox init --lang de`) */
const handbookDir = path.resolve(here, '../fixtures/handbuch');
/** Handbook per UI language; other languages get the English one. */
const handbookDirs: Record<string, string> = { de: handbookDir, en: path.resolve(here, '../fixtures/handbook-en') };
// Built-in example diagram types with texts in English and German (starter for `dyadox init` outside German)
const examplesDir = path.resolve(here, '../src/plugins/examples');
const catalogHistoryDir = path.resolve(here, '../src/plugins/catalog/history');
const port = Number(process.env.DYADOX_PORT) || DEFAULT_PORT;
const base = `http://127.0.0.1:${port}`;

function fail(msg: string): never {
  console.error(`dyadox: ${msg}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------------------------
// Find the project


export function resolveProject(arg: string | undefined, cwd = process.cwd()): string {
  if (arg) {
    const abs = path.resolve(cwd, arg);
    if (!statSync(abs, { throwIfNoEntry: false })?.isDirectory()) fail(t('cli.notAFolder', { path: abs }));
    return checked(abs);
  }
  const root = gitRoot(cwd);
  const docs = root && path.join(root, 'docs');
  // When already inside docs/, it stays docs/
  if (docs && statSync(docs, { throwIfNoEntry: false })?.isDirectory()) return checked(docs);
  return cwd;
}

/** A docs folder that the repo brings as a link must not lead out of it (storage/inside.ts). */
function checked(root: string): string {
  try { docsRoot(root); } catch (e) { fail((e as Error).message); }
  return root;
}

/** Default folder for generated files, inside the docs. */
function outDir(root: string, name: string): string {
  const rel = path.join('.dyadox', name);
  try { pathToWrite(root, rel); } catch (e) { fail((e as Error).message); }
  return path.join(root, rel);
}

// ---------------------------------------------------------------------------------------------
// Background process

type Ping = { app: string; version: string; pid: number };

async function ping(): Promise<Ping | 'other' | null> {
  try {
    const r = await fetch(`${base}/_dyadox/ping`, { signal: AbortSignal.timeout(1500) });
    const j = await r.json().catch(() => null) as Ping | null;
    return j?.app === 'dyadox' ? j : 'other';
  } catch (e) {
    const code = (e as { cause?: { code?: string } }).cause?.code;
    return code === 'ECONNREFUSED' ? null : 'other';
  }
}

async function ensureDaemon(): Promise<Ping> {
  const p = await ping();
  if (p === 'other') fail(t('cli.portTaken', { port }));
  if (p) return p;
  if (!existsSync(path.join(distDir, 'index.html'))) fail(t('cli.frontendMissing', { dir: distDir }));

  const log = path.join(stateDir(), 'daemon.log');
  mkdirSync(stateDir(), { recursive: true });
  const out = openSync(log, 'a');
  // The same entry point with --daemon, detached from the console
  const child = spawn(process.execPath, [...process.execArgv, process.argv[1], '--daemon'], {
    detached: true,
    stdio: ['ignore', out, out],
    env: { ...process.env, DYADOX_PORT: String(port), DYADOX_DIST: distDir },
    windowsHide: true,
  });
  child.unref();
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 100));
    const q = await ping();
    if (q && q !== 'other') return q;
  }
  fail(t('cli.daemonNoStart', { log }));
}

async function call<T>(route: string, body: unknown): Promise<T> {
  const token = await ensureToken();
  const r = await fetch(`${base}/_dyadox/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Dyadox-Token': token },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({})) as T & { error?: string };
  if (!r.ok) fail(j.error ?? t('cli.httpError', { status: r.status }));
  return j;
}

// ---------------------------------------------------------------------------------------------
// Open a window: Chrome/Edge/Chromium in app mode, otherwise the default browser

function launch(cmd: string, args: string[]) {
  const opts: SpawnOptions = { detached: true, stdio: 'ignore', windowsHide: true };
  const child = spawn(cmd, args, opts);
  child.on('error', () => console.error(`dyadox: ${t('cli.launchFailed', { cmd })}`));
  child.unref();
}

function openWindow(url: string) {
  const app = findAppBrowser();
  if (app) return launch(app, [`--app=${url}`]);
  if (process.platform === 'darwin') return launch('open', [url]);
  if (process.platform === 'win32') return launch('cmd', ['/c', 'start', '', url]);
  return launch('xdg-open', [url]);
}

// ---------------------------------------------------------------------------------------------

async function main(argv: string[]) {
  // Commands for pipelines have their own options with values (--format gitlab)
  if (argv[0] === 'check') return check(argv.slice(1));
  if (argv[0] === 'docs') return docs(argv.slice(1));
  if (argv[0] === 'init') return init(argv.slice(1));
  if (argv[0] === 'render') return render(argv.slice(1));
  if (argv[0] === 'diff') return diff(argv.slice(1));
  if (argv[0] === 'drift') return drift(argv.slice(1));
  if (argv[0] === 'build') return build(argv.slice(1));
  if (argv[0] === 'new') return newPage(argv.slice(1));
  if (argv[0] === 'adr') return adr(argv.slice(1));
  if (argv[0] === 'mcp') return mcp(argv.slice(1));
  if (argv[0] === 'convert') return convert(argv.slice(1));
  if (argv[0] === 'types') return types(argv.slice(1));
  if (argv[0] === 'publish') return publish(argv.slice(1));
  const flags = new Set(argv.filter((a) => a.startsWith('-')));
  const args = argv.filter((a) => !a.startsWith('-'));

  if (flags.has('--daemon')) {
    await startDaemon({ port, distDir });
    console.log(`${new Date().toISOString()} ${t('cli.daemonStarted', { version: VERSION, url: base, pid: process.pid })}`);
    return;
  }
  if (flags.has('-h') || flags.has('--help')) return void process.stdout.write(help());
  if (flags.has('-v') || flags.has('--version')) return void console.log(VERSION);
  const unknown = [...flags].filter((f) => !['-n', '--new-window', '--no-open'].includes(f));
  if (unknown.length) fail(t('cli.unknownOption', { option: unknown[0] }));

  if (args[0] === 'stop') {
    const p = await ping();
    if (!p || p === 'other') return void console.log(t('cli.notRunning'));
    await call('stop', {});
    return void console.log(t('cli.stopped'));
  }
  if (args[0] === 'status') {
    const p = await ping();
    if (!p) return void console.log(t('cli.notRunning'));
    if (p === 'other') return void console.log(t('cli.portTakenShort', { port }));
    return void console.log(t('cli.statusRunning', { version: p.version, url: base, pid: p.pid }));
  }
  if (args[0] === 'handbook' || args[0] === 'handbuch') { // i18n-ok: German alias
    if (args.length > 2) fail(t('cli.oneFolder'));
    // The handbook follows the UI language; translate() instead of t() keeps the folder name real in pseudo mode
    const lang = handbookDirs[getLocale()] ? getLocale() : 'en';
    const source = handbookDirs[lang];
    const target = path.resolve(args[1] ?? path.join(os.homedir(), translate(lang, 'cli.handbookFolder')));
    if (!existsSync(target)) {
      if (!existsSync(source)) fail(t('cli.handbookMissing', { dir: source }));
      cpSync(source, target, { recursive: true });
      console.log(t('cli.handbookCreated', { path: target }));
    }
    args.splice(0, 2, target);
  }
  if (args.length > 1) fail(t('cli.oneFolder'));

  const dir = resolveProject(args[0]);
  await ensureDaemon();
  const { url, root, windows } = await call<{ url: string; root: string; windows: number }>('open', { dir });
  const shown = root.startsWith(os.homedir()) ? '~' + root.slice(os.homedir().length) : root;

  if (flags.has('--no-open')) return void console.log(url);
  if (windows > 0 && !flags.has('-n') && !flags.has('--new-window')) {
    return void console.log(t('cli.alreadyOpen', { path: shown }));
  }
  openWindow(url);
  console.log(`Dyadox: ${shown}`);
}

/** Options of a subcommand: `--name value`, `--name=value` and switches; everything else is a path. */
function parseOpts(argv: string[], valued: string[], switches: string[]) {
  const opts: Record<string, string | true> = {};
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { process.stdout.write(help()); process.exit(0); }
    if (!a.startsWith('--')) { rest.push(a); continue; }
    const [name, inline] = a.slice(2).split(/=(.*)/s, 2);
    if (valued.includes(name)) {
      const v = inline ?? argv[++i];
      if (v === undefined || v.startsWith('--')) fail(t('cli.needsValue', { name }));
      opts[name] = v;
    } else if (switches.includes(name) && inline === undefined) opts[name] = true;
    else fail(t('cli.unknownOption', { option: a }));
  }
  return { opts, rest };
}

/** Does the folder look like Dyadox docs? Diagram types in components/, .dyadox/ or a generated AGENTS.md. */
function isDocRoot(dir: string): boolean {
  if (existsSync(path.join(dir, '.dyadox'))) return true;
  const agents = path.join(dir, 'AGENTS.md');
  if (existsSync(agents) && readFileSync(agents, 'utf8').includes('<!-- dyadox:begin')) return true;
  // components/ alone is not enough (React projects …): it must contain a spec file
  const comp = path.join(dir, 'components');
  if (!statSync(comp, { throwIfNoEntry: false })?.isDirectory()) return false;
  try {
    return readdirSync(comp, { recursive: true, encoding: 'utf8' }).some((f) => isSpecFile(`components/${f.split(path.sep).join('/')}`));
  } catch { return false; }
}

/** Nearest docs folder above `dir`, at most up to the Git root. */
function docRootAbove(dir: string): string | null {
  const top = gitRoot(dir);
  for (let d = dir; ; d = path.dirname(d)) {
    if (isDocRoot(d)) return d;
    if (d === top || path.dirname(d) === d) return null;
  }
}

/** Resolve a folder or file like when opening; a file checks only that file (in the docs folder above it). */
function target(rest: string[]): { root: string; file?: string; outside?: boolean } {
  if (rest.length > 1) fail(t('cli.oneFolderOrFile'));
  const abs = rest[0] ? path.resolve(rest[0]) : null;
  const st = abs ? statSync(abs, { throwIfNoEntry: false }) : null;
  if (abs && !st) fail(t('cli.notFound', { path: abs }));
  if (abs && st!.isFile()) {
    const found = docRootAbove(path.dirname(abs));
    let root = found;
    if (!root) {
      const r = resolveProject(undefined, path.dirname(abs));
      root = path.relative(r, abs).startsWith('..') ? path.dirname(abs) : r;
    }
    return { root, file: path.relative(root, abs).split(path.sep).join('/'), outside: !found };
  }
  return { root: resolveProject(rest[0]) };
}

/** `dyadox check [folder|file] [--format f] [--changed [--base ref]] [--output file]` */
async function check(argv: string[]) {
  const { opts, rest } = parseOpts(argv, ['format', 'base', 'output'], ['json', 'changed', 'if-doc', 'fix']);
  const format = (opts.json ? 'json' : (opts.format as string | undefined) ?? 'text') as Format;
  if (!FORMATS.includes(format)) fail(t('cli.formatValues', { formats: FORMATS.join(', ') }));
  if (opts.base && !opts.changed) fail(t('cli.baseNeedsChanged'));
  const { root, file, outside } = target(rest);
  if (opts['if-doc'] && outside) {
    // Hook on a file that belongs to no Dyadox docs (e.g. README.md in the code): report nothing
    if (format === 'json') process.stdout.write('[]\n');
    return;
  }
  if (file && opts.changed) fail(t('cli.changedNeedsFolder'));
  if (opts.fix) {
    const fixed = fixSupersedes(root);
    // Messages go to stderr so that --format json stays valid on stdout
    for (const f of fixed) console.error(t('cli.fixedSuperseded', { file: f }));
  }

  let select: Parameters<typeof checkDocs>[1] = file ? [file] : undefined;
  let note = '';
  if (opts.changed) {
    const base = resolveBase(root, opts.base as string | undefined);
    const { changed, gone } = changedSince(root, base.commit);
    select = (texts) => selectChanged(texts, changed, gone);
    note = t('cli.changedSince', { ref: base.ref, commit: base.commit.slice(0, 8) });
  }
  const result = await checkDocs(root, select);

  // Paths in the report relative to the Git root, as GitLab and GitHub expect them
  const top = gitTop(root);
  const prefix = top ? path.relative(top, root).split(path.sep).join('/') : '';
  const report = format === 'gitlab' ? formatGitlab(result, prefix)
    : format === 'sarif' ? formatSarif(result, prefix, VERSION)
    : format === 'junit' ? formatJunit(result, prefix)
    : format === 'json' ? formatJson(result)
    : (note ? `${note}\n\n` : '') + formatText(result);
  if (opts.output) {
    writeFileSync(path.resolve(opts.output as string), report);
    // Still show readably in the pipeline what is going on
    process.stdout.write((note ? `${note}\n\n` : '') + formatText(result));
  } else process.stdout.write(report);
  process.exitCode = errorCount(result) ? 1 : 0;
}

/**
 * `dyadox types [status] [folder] [--json]`, `dyadox types update [name…] [--merge | --theirs] [--force] [--dir folder]`,
 * `dyadox types keep <name…> [--dir folder]`, `dyadox types add <name…> [--dir folder]`
 */
async function types(argv: string[]) {
  const sub = ['status', 'update', 'keep', 'add'].includes(argv[0]) ? argv[0] : 'status';
  const { opts, rest } = parseOpts(sub === argv[0] ? argv.slice(1) : argv, ['dir'], ['json', 'merge', 'theirs', 'force']);
  if (opts.merge && opts.theirs) fail(t('cli.typesMergeOrTheirs'));
  const root = sub === 'status' ? target(rest).root : resolveProject(opts.dir as string | undefined);
  const lang = projectDocLang(root);
  const texts = fileTexts(catalogHistoryDir);
  const all = typeStatuses(root, lang);
  const named = (names: string[]) => {
    for (const n of names) if (!CATALOG.types[n]) fail(t('cli.typesNotInCatalog', { name: n, names: Object.keys(CATALOG.types).join(', ') }));
    return all.filter((s) => names.includes(s.name));
  };
  // Path as typed from here; for docs elsewhere relative to the docs folder, which reads better than ../../..
  const rel = (f: string) => { const r = path.relative(process.cwd(), path.join(root, f)); return !r || r.startsWith('..') ? f : r; };

  if (sub === 'status') {
    if (opts.json) return void process.stdout.write(JSON.stringify(all, null, 2) + '\n');
    process.stdout.write(formatTypeStatus(all));
    return;
  }
  if (sub === 'add') {
    if (!rest.length) fail(t('cli.typesNeedsName'));
    for (const s of named(rest)) {
      if (s.state !== 'new' && s.state !== 'available') { console.log(t('cli.typesAddExists', { name: s.name, file: s.file ?? '' })); continue; }
      const file = await addType(root, s.name, lang, texts);
      console.log(file ? t('cli.typesAdded', { name: s.name, file: rel(file) }) : t('cli.typesAddExists', { name: s.name, file: '' }));
    }
    return;
  }
  if (sub === 'keep') {
    if (!rest.length) fail(t('cli.typesNeedsName'));
    const done = keepTypes(root, named(rest));
    for (const s of done) console.log(t('cli.typesKept', { name: s.name, version: s.latest, file: rel(s.file!) }));
    if (!done.length) console.log(t('cli.typesNothingToDo'));
    return;
  }
  // update
  const list = rest.length ? named(rest) : all;
  const outcomes = await updateTypes(root, list, texts, { mode: opts.merge ? 'merge' : opts.theirs ? 'theirs' : undefined, force: !!opts.force });
  for (const o of outcomes) {
    const s = o.status, f = rel(s.file!);
    if (o.written && o.reason === 'conflicts') { console.log(t('cli.typesConflicts', { name: s.name, file: f, n: o.plan!.conflicts })); process.exitCode = 1; }
    else if (o.written) console.log(t('cli.typesUpdated', { name: s.name, from: s.base ?? '?', to: s.latest, file: f, n: o.check?.total ?? 0 }));
    else if (o.reason === 'changed') console.log(t('cli.typesSkippedChanged', { name: s.name, file: f }));
    else if (o.reason === 'markers') { console.log(t('cli.typesSkippedMarkers', { name: s.name, file: f })); process.exitCode = 1; }
    else if (o.reason === 'spec') { console.log(t('cli.typesSkippedSpec', { name: s.name, error: o.check?.specError ?? '' })); process.exitCode = 1; }
    else if (o.reason === 'breaks') {
      console.log(t('cli.typesSkippedBreaks', { name: s.name, n: o.check!.broken.length }));
      for (const b of o.check!.broken) console.log(`  ${b.usage.file}:${b.usage.line}  ${b.problems.map((p) => p.message).join('; ')}`);
      process.exitCode = 1;
    }
  }
  if (!outcomes.length) console.log(t('cli.typesNothingToDo'));
}

/** Table of `dyadox types status`. */
function formatTypeStatus(all: TypeStatus[]): string {
  const shown = all.filter((s) => s.state !== 'available');
  const rows = shown.map((s) => [s.name, t(`cli.typeState_${s.state}` as const), s.file ?? '',
    s.base !== undefined && s.base !== s.latest ? `${s.base} → ${s.latest}` : String(s.latest)]);
  const w = [0, 1, 2].map((i) => Math.max(0, ...rows.map((r) => r[i].length)));
  const lines = rows.map((r) => r.map((c, i) => (i < 3 ? c.padEnd(w[i]) : c)).join('  '));
  const available = all.filter((s) => s.state === 'available').map((s) => s.name);
  if (available.length) lines.push('', t('cli.typesAvailable', { names: available.join(', ') }));
  const updates = all.filter(isUpdate).length;
  lines.push('', updates ? t('cli.typesUpdatesHint', { n: updates }) : t('cli.typesAllCurrent'));
  return lines.join('\n') + '\n';
}

/** `dyadox docs [folder] [--check | --stdout]` */
function docs(argv: string[]) {
  const { opts, rest } = parseOpts(argv, [], ['check', 'stdout']);
  if (opts.check && opts.stdout) fail(t('cli.docsCheckOrStdout'));
  const { root, file } = target(rest);
  if (file) fail(t('cli.docsNeedsFolder'));
  // AGENTS.md is written in the document language of the project; type descriptions follow it too
  const lang = projectDocLang(root);
  setDocLang(lang);
  const table = typesInLang(root, readTypes, lang);
  if (table.issues.some((i) => i.severity === 'error')) {
    console.error(t('cli.docsBrokenTypes', { n: table.issues.filter((i) => i.severity === 'error').length }));
  }
  if (opts.stdout) return void process.stdout.write(generateSection(table, readTemplatesIn(root), lang) + '\n');
  const r = writeAgents(root, table, { check: !!opts.check, lang });
  const rel = path.relative(process.cwd(), r.file) || r.file;
  if (opts.check) {
    if (r.changed) { console.log(t('cli.docsStale', { file: rel })); process.exitCode = 1; }
    else console.log(t('cli.docsCurrent', { file: rel }));
    return;
  }
  const n = table.types.size;
  console.log(r.created ? t('cli.docsCreated', { file: rel, n }) : r.changed ? t('cli.docsUpdated', { file: rel, n }) : t('cli.docsWasCurrent', { file: rel }));
  if (r.claude === 'created') console.log(t('cli.docsClaudeCreated', { file: path.join(path.dirname(rel), 'CLAUDE.md') }));
  if (r.claude === 'missing-reference') console.log(t('cli.docsClaudeMissingRef', { file: path.join(path.dirname(rel), 'CLAUDE.md') }));
}

/** `dyadox init [folder] [--lang code]`: without a folder docs/ in the Git root, otherwise ./docs. */
function init(argv: string[]) {
  // -l is short for --lang
  const { opts, rest } = parseOpts(argv.map((a) => (a === '-l' ? '--lang' : a)), ['templates', 'lang'], []);
  if (rest.length > 1) fail(t('cli.oneFolder'));
  const lang = opts.lang === undefined ? undefined : cleanLang(opts.lang as string);
  if (lang === null) fail(t('cli.initBadLang', { lang: String(opts.lang) }));
  const top = gitRoot(process.cwd());
  const root = path.resolve(rest[0] ?? path.join(top ?? process.cwd(), 'docs'));
  if (statSync(root, { throwIfNoEntry: false })?.isFile()) fail(t('cli.initIsFile', { path: root }));
  // `none` turns templates off; the German spelling from earlier versions still works
  const names = typeof opts.templates === 'string'
    ? (opts.templates === 'none' || opts.templates === 'keine' ? [] : opts.templates.split(',').map((x) => x.trim()).filter(Boolean)) // i18n-ok
    : undefined;
  let r;
  try { r = initDocs(root, { de: path.join(handbookDir, 'components'), en: examplesDir }, { dir: path.join(handbookDir, 'templates'), names }, { lang }); }
  catch (e) { fail((e as Error).message); }
  const rel = path.relative(process.cwd(), root) || '.';
  console.log(t('cli.initHeader', { path: rel }));
  const width = Math.max(t('cli.initCreated').length, t('cli.initKept').length);
  for (const c of r.created) console.log(`  ${t('cli.initCreated').padEnd(width)}  ${c}`);
  for (const k of r.kept) console.log(`  ${t('cli.initKept').padEnd(width)}  ${k}`);
  console.log('\n' + t('cli.initOpen', { command: `dyadox ${rel === 'docs' && top ? '' : rel}`.trimEnd() }) + '\n' + t('cli.initCheck', { command: `dyadox check ${rel}` }));
}

const ALLOW_SCRIPTS = 'allow-scripts';

/** May render, diff and build run the scripts in the docs: with --allow-scripts or if the folder is trusted in the app. */
async function scriptsAllowed(opts: Record<string, string | true>, root: string): Promise<boolean> {
  return !!opts[ALLOW_SCRIPTS] || await folderTrusted(root);
}

/** `dyadox render <file> [--block n] [--theme dark] [--width px] [--scale n] [--out file] [--allow-scripts] [--json]` */
async function render(argv: string[]) {
  const { opts, rest } = parseOpts(argv, ['block', 'theme', 'width', 'scale', 'out'], ['json', ALLOW_SCRIPTS]);
  if (rest.length !== 1) fail(t('cli.renderOneFile'));
  const { root, file } = target(rest);
  if (!file) fail(t('cli.renderNeedsFile'));
  if (!/\.(md|viz)$/.test(file)) fail(t('cli.renderFileTypes'));
  const num = (k: string, min: number, max: number) => {
    if (opts[k] === undefined) return undefined;
    const n = Number(opts[k]);
    if (!Number.isFinite(n) || n < min || n > max) fail(t('cli.numberRange', { name: k, min, max }));
    return n;
  };
  const theme = opts.theme as string | undefined;
  if (theme && theme !== 'dark' && theme !== 'light') fail(t('cli.themeValues'));
  const result = await renderPage(root, distDir, {
    file, block: num('block', 1, 999), theme: theme as 'light' | 'dark' | undefined,
    width: num('width', 200, 4000), scale: num('scale', 1, 4), out: opts.out as string | undefined,
    scripts: await scriptsAllowed(opts, root),
  });
  process.stdout.write(opts.json ? JSON.stringify(result, null, 2) + '\n' : formatRender(result, process.cwd()));
  process.exitCode = result.errors.length || result.pending.length || result.broken.length ? 1 : 0;
}

/** `dyadox drift [folder] [--base ref | --all] [--fix] [--strict] [--format f] [--output file]` */
function drift(argv: string[]) {
  const { opts, rest } = parseOpts(argv, ['base', 'format', 'output'], ['all', 'fix', 'strict', 'json']);
  const format = (opts.json ? 'json' : (opts.format as string | undefined) ?? 'text') as Format;
  if (!FORMATS.includes(format)) fail(t('cli.formatValues', { formats: FORMATS.join(', ') }));
  const { root, file } = target(rest);
  if (file) fail(t('cli.driftNeedsFolder'));
  const top = gitTop(root);
  if (!top) fail(t('cli.driftNoGit', { path: path.relative(process.cwd(), root) || '.' }));
  if (opts.all && opts.base) fail(t('cli.driftAllOrBase'));
  if (opts.all && isShallow(root)) fail(t('cli.driftShallow'));
  const base = opts.all ? { commit: 'HEAD', ref: 'HEAD' } : resolveBase(root, opts.base as string | undefined);
  const result = runDrift(root, { commit: base.commit, base: base.ref, fix: !!opts.fix, all: !!opts.all });
  const prefix = path.relative(top!, root).split(path.sep).join('/');
  const report = format === 'gitlab' ? formatGitlab(result, prefix)
    : format === 'sarif' ? formatSarif(result, prefix, VERSION)
    : format === 'junit' ? formatJunit(result, prefix)
    : format === 'json' ? JSON.stringify({ base: result.base, commit: result.commit, issues: result.issues, adjusted: result.adjusted, fixed: result.fixed, all: result.all }, null, 2) + '\n'
    : formatDrift(result);
  if (opts.output) {
    writeFileSync(path.resolve(opts.output as string), report);
    process.stdout.write(formatDrift(result));
  } else process.stdout.write(report);
  process.exitCode = errorCount(result) || (opts.strict && result.issues.length) ? 1 : 0;
}

/** `dyadox diff [folder] [--base ref] [--out folder] [--no-images] [--theme dark] [--allow-scripts] [--json]` */
async function diff(argv: string[]) {
  const { opts, rest } = parseOpts(argv, ['base', 'out', 'theme'], ['no-images', 'json', ALLOW_SCRIPTS]);
  const { root, file } = target(rest);
  if (file) fail(t('cli.diffNeedsFolder'));
  const theme = opts.theme as string | undefined;
  if (theme && theme !== 'dark' && theme !== 'light') fail(t('cli.themeValues'));
  if (!gitTop(root)) fail(t('cli.diffNoGit', { path: path.relative(process.cwd(), root) || '.' }));
  const base = resolveBase(root, opts.base as string | undefined);
  const out = path.resolve((opts.out as string | undefined) ?? outDir(root, 'diff'));
  const result = await runDiff(root, {
    commit: base.commit, base: base.ref, out, images: !opts['no-images'], theme: theme as 'light' | 'dark' | undefined,
    scripts: await scriptsAllowed(opts, root), renderer: () => openRenderer(distDir),
  });
  process.stdout.write(opts.json ? JSON.stringify(result, null, 2) + '\n' : formatDiffText(result, process.cwd(), out));
}

/** `dyadox build [folder] [--out folder] [--theme dark] [--no-html] [--allow-scripts] [--json]` */
async function build(argv: string[]) {
  const { opts, rest } = parseOpts(argv, ['out', 'theme'], ['no-html', 'json', ALLOW_SCRIPTS]);
  const { root, file } = target(rest);
  if (file) fail(t('cli.buildNeedsFolder'));
  const theme = opts.theme as string | undefined;
  if (theme && theme !== 'dark' && theme !== 'light') fail(t('cli.themeValues'));
  const out = path.resolve((opts.out as string | undefined) ?? outDir(root, 'build'));
  const result = await runBuild(root, distDir, {
    out, theme: theme as 'light' | 'dark' | undefined, noHtml: !!opts['no-html'], scripts: await scriptsAllowed(opts, root),
    log: opts.json ? undefined : (m) => process.stderr.write(m + '\n'),
  });
  process.stdout.write(opts.json ? JSON.stringify(result, null, 2) + '\n' : formatBuild(result, process.cwd()) + '\n');
  process.exitCode = result.problems.length ? 1 : 0;
}

/** `dyadox publish [folder] [--hub url] [--token t] [--space slug] [--preview ref] [--edit-url u] [--dry-run]` */
async function publish(argv: string[]) {
  const { opts, rest } = parseOpts(argv, ['hub', 'token', 'space', 'preview', 'edit-url'], ['dry-run']);
  const { root, file } = target(rest);
  if (file) fail(t('cli.publishNeedsFolder'));
  const result = await runPublish({
    root, version: VERSION, dryRun: !!opts['dry-run'],
    hub: opts.hub as string | undefined, token: opts.token as string | undefined, space: opts.space as string | undefined,
    preview: opts.preview as string | undefined, editUrl: opts['edit-url'] as string | undefined,
  });
  const { lines, ok } = formatPublish(result);
  process.stdout.write(lines.join('\n') + '\n');
  process.exitCode = ok ? 0 : 1;
}

initServerLocale();
main(process.argv.slice(2)).catch((e) => fail((e as Error).message));

/** Docs folder for commands without a folder argument: --root, otherwise the docs above the current folder, otherwise like when opening. */
function docRoot(opt: string | true | undefined): string {
  if (typeof opt === 'string') return resolveProject(opt);
  return docRootAbove(process.cwd()) ?? resolveProject(undefined);
}

/** `dyadox new <template> "Title" [--folder f] [--supersedes page] [--root folder] [--json]` */
function newPage(argv: string[]) {
  const { opts, rest } = parseOpts(argv, ['folder', 'supersedes', 'root'], ['json']);
  if (rest.length < 2) fail(t('cli.newUsage'));
  const root = docRoot(opts.root);
  try {
    const r = runNew(root, rest[0], rest.slice(1).join(' '), { folder: opts.folder as string | undefined, supersedes: opts.supersedes as string | undefined });
    if (opts.json) return void process.stdout.write(JSON.stringify({ ...r, root }, null, 2) + '\n');
    const rel = path.relative(process.cwd(), path.join(root, r.path)) || r.path;
    console.log(rel);
    if (r.superseded) console.error(t('cli.newSuperseded', { file: r.superseded }));
  } catch (e) { fail((e as Error).message); }
}

/** `dyadox adr import <folder> [--write]` */
function adr(argv: string[]) {
  const { opts, rest } = parseOpts(argv, [], ['write']);
  if (rest[0] !== 'import' || rest.length !== 2) fail(t('cli.adrUsage'));
  const abs = path.resolve(rest[1]);
  const root = docRootAbove(abs) ?? resolveProject(undefined);
  const dir = path.relative(root, abs).split(path.sep).join('/');
  if (dir.startsWith('..')) fail(t('cli.adrOutside', { path: abs, root }));
  try {
    const changes = planAdrImport(root, dir);
    if (opts.write) writeAdrImport(root, changes);
    process.stdout.write(formatAdrImport(changes, !!opts.write));
  } catch (e) { fail((e as Error).message); }
}

/** `dyadox mcp [folder] [--read-only]`: MCP server on stdin/stdout, see server/mcp.ts. `--tools` prints the read-only tools. */
async function mcp(argv: string[]) {
  const { opts, rest } = parseOpts(argv, [], ['read-only', 'tools']);
  // The Dyadox Hub serves the same read tools over HTTP and embeds this list, so the descriptions exist only once
  if (opts.tools) return void process.stdout.write(JSON.stringify(mcpTools(true), null, 2) + '\n');
  if (rest.length > 1) fail(t('cli.oneFolder'));
  // Clients often start servers in the home folder: without a folder only use a recognizable docs folder
  const root = rest[0] ? resolveProject(rest[0]) : docRootAbove(process.cwd()) ?? resolveProject(undefined);
  console.error(t('cli.mcpStarted', { path: root }));
  await startMcp({ root, distDir, readOnly: !!opts['read-only'], version: VERSION });
}

/** `dyadox convert [folder|file] [--write] [--json]`: Mermaid blocks → Dyadox diagrams, see server/convert.ts. */
function convert(argv: string[]) {
  const { opts, rest } = parseOpts(argv, ['to'], ['write', 'json']);
  const { root, file } = target(rest);
  if (opts.to) {
    if (opts.to !== 'mermaid') fail(t('cli.convertTarget', { to: String(opts.to) }));
    const items = runExport(root, file ? [file] : undefined);
    if (opts.json) return void process.stdout.write(JSON.stringify(items, null, 2) + '\n');
    const { mermaid, report } = formatExport(items);
    process.stdout.write(mermaid);
    return void process.stderr.write(report);
  }
  const result = runConvert(root, { files: file ? [file] : undefined, write: !!opts.write });
  process.stdout.write(opts.json ? JSON.stringify(result, null, 2) + '\n' : formatConvert(result));
}
