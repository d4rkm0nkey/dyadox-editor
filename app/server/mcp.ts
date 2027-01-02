// `dyadox mcp [folder]`: MCP server over stdio (JSON-RPC, one message per line).
//
// Gives any MCP client (Claude Desktop, Claude Code, Cursor, …) the same tools as the assistant in the app
// (src/ai/toolSpecs.ts), plus the feedback tools of the CLI: check, render (as an image) and the component
// reference. Writes go straight to disk; the open app shows them live. After every write the changed file
// is checked and the findings go back to the model in the same result, so the agent corrects itself.
//
// No SDK: the protocol part needed here (initialize, tools/list, tools/call, ping) is small,
// and the package stays free of runtime dependencies.
// Tool descriptions and results are for the model only: fixed English, not translated.
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { TOOLS, WRITE_TOOLS, MAX_READ_LINES, pageTree, withHeader } from '../src/ai/toolSpecs';
import { formatOutline, findSection, numbered, lines, applyEdit } from '../src/ai/doc';
import { SearchIndex } from '../src/core/search';
import { walk, readTypes, type CheckIssue } from './check';
import { checkDocs } from './checkMermaid';
import { generateSection, readTemplatesIn, projectDocLang, typesInLang } from './agentDocs';
import { openRenderer, type Renderer } from './render';
import { folderTrusted } from './prefs';
import { setDocLang } from '../src/core/i18n/docLang';
import { IGNORED } from './storage/fsStorage';
import { StorageError } from './storage/storage';
import { pathToRead, pathToWrite } from './storage/inside';
import { runConvert } from './convert';

/** Protocol versions this server understands, newest first. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

/** Files the write tools may change (text formats of a Dyadox docs folder). */
const WRITABLE = /\.(md|viz|ya?ml|css)$/;

export interface McpOptions {
  root: string;
  /** Built frontend, needed for render */
  distDir: string;
  /** Without write tools */
  readOnly?: boolean;
  version: string;
}

interface Tool { name: string; description: string; inputSchema: Record<string, unknown>; annotations?: Record<string, unknown> }
type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
export interface ToolResult { content: Content[]; isError?: boolean }

const str = (description: string) => ({ type: 'string', description });
const num = (description: string) => ({ type: 'number', description });

/** Tools only the MCP server has: feedback for the agent. */
const EXTRA: Tool[] = [
  {
    name: 'get_component_docs',
    description: 'Rules of the Dyadox format and all diagram types (components) of these docs with attributes and an example each. Read this before writing or changing a diagram.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'check_docs',
    description: 'Checks the docs like `dyadox check`: unknown components, wrong attributes, shorthand errors, broken links and anchors, hard line breaks. Returns findings with file, line, message and suggestion.',
    inputSchema: { type: 'object', properties: { path: str('Only this file (relative to the docs); omit for all') } },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'render',
    description: 'Renders a page (.md) or diagram (.viz) as an image, exactly as the app shows it, plus layout findings (overlaps, clipped text, too wide, low contrast). Look at the image after writing a diagram and fix the findings.',
    inputSchema: {
      type: 'object',
      properties: {
        path: str('Page or diagram, relative to the docs'),
        block: num('Only the n-th diagram of the page (1-based)'),
        theme: { type: 'string', enum: ['light', 'dark'], description: 'Color scheme (default light)' },
        width: num('Page width in px (default 900)'),
      },
      required: ['path'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'convert_mermaid',
    description: 'Converts the Mermaid blocks of a page into Dyadox diagrams (flowchart → flow, sequenceDiagram → sequence, pie and xychart → bars, gantt → gantt, gitGraph → git-graph) and writes the page. Use it when the user wants Dyadox diagrams instead of Mermaid; Mermaid blocks are allowed and drawn as they are. Mermaid types without a converter are listed with the Dyadox type to write instead.',
    inputSchema: { type: 'object', properties: { path: str('Page or .viz file, relative to the docs') }, required: ['path'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
];

/** Tools of EXTRA that write */
const EXTRA_WRITE = new Set(['convert_mermaid']);

/** All tools of the server, in MCP form. */
export function mcpTools(readOnly = false): Tool[] {
  const shared = TOOLS
    .filter((s) => !readOnly || !WRITE_TOOLS.has(s.function.name))
    .map((s): Tool => {
      const write = WRITE_TOOLS.has(s.function.name);
      let description = s.function.description;
      if (write) description += ' Works on .md, .viz, .yaml and .css files. The result contains the check findings of the changed file.';
      if (s.function.name === 'create_page') description = description.replace('Creates a new page.', 'Creates a new page or diagram file (.md or .viz).');
      return {
        name: s.function.name, description, inputSchema: s.function.parameters,
        annotations: write ? { readOnlyHint: false, destructiveHint: s.function.name !== 'create_page', idempotentHint: false } : { readOnlyHint: true },
      };
    });
  return [...shared, ...EXTRA.filter((x) => !readOnly || !EXTRA_WRITE.has(x.name))];
}

const text = (t: string, isError = false): ToolResult => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) });

function formatIssues(issues: CheckIssue[]): string {
  return issues.map((i) => `${i.file}:${i.line}:${i.column}  ${i.severity}  ${i.message}${i.suggestion ? ` (suggestion: ${i.suggestion})` : ''}`).join('\n');
}

/** State of one server: docs folder, search index, browser for render. */
export class DocsTools {
  private index = new SearchIndex();
  private mtimes = new Map<string, number>();
  private renderer: Promise<Renderer> | null = null;

  constructor(private opts: McpOptions) {}

  get root() { return this.opts.root; }

  /** Path relative to the docs, checked: no way out of the folder, nothing in ignored folders. */
  private rel(p: unknown): string {
    if (typeof p !== 'string' || !p.trim()) throw new Error('Parameter "path" is missing.');
    // Absolute paths count if they lie inside the docs (clients often pass them)
    const clean = p.trim();
    const abs = path.isAbsolute(clean) ? path.resolve(clean) : path.resolve(this.root, clean.replace(/\\/g, '/'));
    const rel = path.relative(this.root, abs).split(path.sep).join('/');
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`Path outside the docs: ${p}`);
    if (rel.split('/').some((s) => IGNORED.has(s))) throw new Error(`Path not allowed: ${p}`);
    return rel;
  }

  private files(): string[] {
    return walk(this.root).filter((p) => fs.statSync(path.join(this.root, p)).isFile());
  }

  /** Symbolic links must not lead out (storage/inside.ts); the message is for the model, so it is English. */
  private at(find: (root: string, rel: string) => string, rel: string): string {
    try {
      return find(this.root, rel);
    } catch (e) {
      if (e instanceof StorageError) throw new Error(`Path not allowed, a symbolic link leads out of the docs here: ${rel}`, { cause: e });
      throw e;
    }
  }

  private read(rel: string): string {
    const abs = path.join(this.root, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      const name = path.posix.basename(rel).toLowerCase();
      const similar = this.files().filter((f) => path.posix.basename(f).toLowerCase() === name);
      throw new Error(`Page not found: ${rel}.${similar.length ? ` Did you mean ${similar.join(', ')}?` : ' list_pages shows all pages.'}`);
    }
    return fs.readFileSync(this.at(pathToRead, rel), 'utf8');
  }

  private write(rel: string, content: string) {
    if (!WRITABLE.test(rel)) throw new Error(`Only .md, .viz, .yaml and .css files can be written: ${rel}`);
    const abs = this.at(pathToWrite, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }

  /** Search index, updated for changed files only. */
  private searchIndex(): SearchIndex {
    const seen = new Set<string>();
    for (const p of this.files()) {
      if (!/\.(md|viz)$/.test(p)) continue;
      seen.add(p);
      const m = fs.statSync(path.join(this.root, p)).mtimeMs;
      if (this.mtimes.get(p) === m) continue;
      this.mtimes.set(p, m);
      this.index.set(p, fs.readFileSync(path.join(this.root, p), 'utf8'));
    }
    for (const p of [...this.mtimes.keys()]) if (!seen.has(p)) { this.mtimes.delete(p); this.index.remove(p); }
    return this.index;
  }

  /** Write, then check the file: the agent gets the findings right away. */
  private async afterWrite(rel: string, verb: string): Promise<ToolResult> {
    const { issues: all } = await checkDocs(this.root, [rel]);
    const issues = all.filter((i) => i.file === rel);
    if (!issues.length) return text(`OK, ${rel} ${verb}. Check: no findings.`);
    const errors = issues.filter((i) => i.severity === 'error').length;
    return text(`OK, ${rel} ${verb}. Check found ${errors} error(s) and ${issues.length - errors} warning(s), please fix:\n${formatIssues(issues)}`);
  }

  async call(name: string, a: Record<string, unknown>): Promise<ToolResult> {
    if (this.opts.readOnly && (WRITE_TOOLS.has(name) || EXTRA_WRITE.has(name))) return text(`Tool ${name} is not available: the server runs read-only.`, true);
    try {
      switch (name) {
        case 'list_pages': return text(pageTree(this.files()));
        case 'search_pages': {
          if (typeof a.query !== 'string' || !a.query.trim()) throw new Error('Parameter "query" is missing.');
          const hits = this.searchIndex().searchPages(a.query, Math.min(10, Number(a.limit ?? 6)));
          if (!hits.length) return text('No hits. Try other terms or list_pages.');
          return text(hits.map((h) => `- ${h.path}${h.headings.length ? ` › ${h.headings.join(' > ')}` : ''} (line ${h.match?.line ?? h.line})\n  ${h.text.replace(/\s+/g, ' ').slice(0, 220)}`).join('\n'));
        }
        case 'get_outline': {
          const p = this.rel(a.path);
          return text(`${p}:\n${formatOutline(this.read(p))}`);
        }
        case 'read_section': {
          const p = this.rel(a.path);
          const t = this.read(p);
          if (typeof a.section !== 'string') throw new Error('Parameter "section" is missing.');
          const h = findSection(t, a.section);
          const to = Math.min(h.end, h.line + MAX_READ_LINES - 1);
          return text(withHeader(p, h.line, to, lines(t).length, numbered(t, h.line, to)) + (to < h.end ? ` (section ends at line ${h.end})` : ''));
        }
        case 'read_lines': {
          const p = this.rel(a.path);
          const t = this.read(p);
          const total = lines(t).length;
          const from = Math.max(1, Math.floor(Number(a.from ?? 1)));
          const to = Math.min(total, from + MAX_READ_LINES - 1, Math.floor(Number(a.to ?? total)));
          if (from > total) return text(`${p} has only ${total} lines.`);
          return text(withHeader(p, from, to, total, numbered(t, from, to)));
        }
        case 'replace_text': {
          const p = this.rel(a.path);
          if (typeof a.old_text !== 'string' || typeof a.new_text !== 'string') throw new Error('Parameters "old_text" and "new_text" are required.');
          this.write(p, applyEdit(this.read(p), { kind: 'replace', old: a.old_text, new: a.new_text }));
          return await this.afterWrite(p, 'changed');
        }
        case 'replace_section': {
          const p = this.rel(a.path);
          if (typeof a.section !== 'string' || typeof a.content !== 'string') throw new Error('Parameters "section" and "content" are required.');
          this.write(p, applyEdit(this.read(p), { kind: 'replace_section', section: a.section, content: a.content }));
          return await this.afterWrite(p, 'changed');
        }
        case 'insert_text': {
          const p = this.rel(a.path);
          if (typeof a.text !== 'string' || !a.text) throw new Error('Parameter "text" is missing.');
          const section = typeof a.section === 'string' && a.section ? a.section : undefined;
          this.write(p, applyEdit(this.read(p), { kind: 'insert', text: a.text, section, position: a.position === 'start' ? 'start' : 'end' }));
          return await this.afterWrite(p, 'changed');
        }
        case 'create_page': {
          const p = this.rel(a.path);
          if (!/\.(md|viz)$/.test(p)) throw new Error('path must end in .md or .viz.');
          if (typeof a.content !== 'string') throw new Error('Parameter "content" is missing.');
          if (fs.existsSync(path.join(this.root, p))) throw new Error(`${p} already exists. Change it with replace_text or replace_section.`);
          this.write(p, a.content.endsWith('\n') ? a.content : a.content + '\n');
          return await this.afterWrite(p, 'created');
        }
        case 'get_component_docs': {
          const lang = projectDocLang(this.root);
          setDocLang(lang);
          return text(generateSection(typesInLang(this.root, readTypes, lang), readTemplatesIn(this.root), lang));
        }
        case 'check_docs': {
          const only = a.path === undefined || a.path === '' ? undefined : [this.rel(a.path)];
          const r = await checkDocs(this.root, only);
          const errors = r.issues.filter((i) => i.severity === 'error').length;
          if (!r.issues.length) return text(`No findings in ${r.files} file(s).`);
          return text(`${errors} error(s), ${r.issues.length - errors} warning(s) in ${r.files} file(s):\n${formatIssues(r.issues)}`);
        }
        case 'render': return await this.render(a);
        case 'convert_mermaid': {
          const p = this.rel(a.path);
          this.read(p);
          if (!/\.(md|viz)$/.test(p)) throw new Error('convert_mermaid needs a .md or .viz file.');
          this.at(pathToWrite, p);
          const r = runConvert(this.root, { files: [p], write: true });
          if (!r.items.length) return text(`No Mermaid blocks in ${p}.`);
          const lines = r.items.map((i) => {
            const loc = `line ${i.line}: ${i.type || '?'}`;
            if (i.converted) {
              const lost = [...new Set(i.dropped.map((d) => d.kind))];
              return `${loc} → <${i.tag}> converted${lost.length ? ` (left out: ${lost.join(', ')})` : ''}`;
            }
            if (i.reason === 'missing-type') return `${loc} not converted: the docs have no type <${i.tag}>`;
            if (i.reason === 'unsupported') return `${loc} no converter yet, stays Mermaid (the Dyadox type would be <${i.tag}>, get_component_docs shows its syntax)`;
            return `${loc} no matching Dyadox type, stays Mermaid`;
          });
          if (!r.files.length) return text(lines.join('\n'));
          const check = (await this.afterWrite(p, 'changed')).content[0] as { text: string };
          return text(`${lines.join('\n')}\n${check.text}`);
        }
        default: return text(`Unknown tool: ${name}`, true);
      }
    } catch (e) {
      return text(`Error: ${(e as Error).message}`, true);
    }
  }

  private async render(a: Record<string, unknown>): Promise<ToolResult> {
    const p = this.rel(a.path);
    if (!/\.(md|viz)$/.test(p)) throw new Error('render needs a .md or .viz file.');
    this.read(p);
    if (!fs.existsSync(path.join(this.opts.distDir, 'index.html'))) throw new Error(`Built frontend missing in ${this.opts.distDir}; render is not available.`);
    const block = a.block === undefined ? undefined : Math.max(1, Math.floor(Number(a.block)));
    const width = a.width === undefined ? undefined : Math.min(4000, Math.max(200, Math.floor(Number(a.width))));
    const theme = a.theme === 'dark' ? 'dark' : undefined;
    // The browser stays open between calls: the first image takes a few seconds, later ones about one
    this.renderer ??= openRenderer(this.opts.distDir);
    let r;
    try { r = await (await this.renderer).render(this.root, { file: p, block, width, theme, scripts: await folderTrusted(this.root) }); }
    catch (e) { this.close(); throw e; }
    const lines: string[] = [`${p}: ${r.width} × ${r.height} px, ${r.blocks} diagram(s)`];
    for (const e of r.errors) lines.push(`error: ${e.replace(/\s+/g, ' ')}`);
    for (const b of r.pending) lines.push(`error: diagram ${b} did not finish drawing`);
    for (const b of r.broken) lines.push(`error: image not found: ${b}`);
    for (const f of r.findings) lines.push(`${f.kind}${f.block ? ` (diagram ${f.block})` : ' (theme)'}: ${f.message}`);
    if (lines.length === 1) lines.push('No layout findings.');
    if (r.blockedScripts) lines.push(`note: ${r.blockedScripts} script(s) in this page did not run, so parts they draw are missing. Only the user can allow scripts, in the app.`);
    const content: Content[] = [{ type: 'text', text: lines.join('\n') }];
    if (r.png && fs.existsSync(r.png)) content.push({ type: 'image', data: fs.readFileSync(r.png).toString('base64'), mimeType: 'image/png' });
    return { content, ...(r.errors.length || r.pending.length || r.broken.length ? { isError: true } : {}) };
  }

  close() {
    const r = this.renderer;
    this.renderer = null;
    r?.then((x) => x.close(), () => {});
  }
}

/** Instructions the client shows the model when it connects. */
function instructions(readOnly: boolean): string {
  return [
    'Dyadox documentation: Markdown pages with embedded diagrams in a short notation, styled by a shared theme.',
    'Find pages with search_pages or list_pages, then read selectively with get_outline and read_section instead of whole files.',
    'Before writing or changing a diagram, call get_component_docs: it lists the diagram types of these docs and their syntax. Do not use Mermaid.',
    readOnly
      ? 'This server is read-only.'
      : 'Every write returns the check findings of the changed file: fix errors right away. After writing a diagram, call render and look at the image.',
    'Paragraphs stay on one line; no hard line breaks inside sentences.',
  ].join('\n');
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON-RPC messages of any MCP client
type Json = Record<string, any>;

/** Answers one JSON-RPC message; returns null for notifications. */
export async function handle(tools: DocsTools, msg: Json, opts: McpOptions): Promise<Json | null> {
  const { id, method, params } = msg;
  const isRequest = id !== undefined && id !== null;
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id, result });
  const err = (code: number, message: string) => ({ jsonrpc: '2.0', id: isRequest ? id : null, error: { code, message } });
  if (msg.jsonrpc !== '2.0' || typeof method !== 'string') return isRequest || method === undefined ? err(-32600, 'Invalid request') : null;
  if (!isRequest) return null;   // notifications (initialized, cancelled …) need no answer
  switch (method) {
    case 'initialize': {
      const wanted = params?.protocolVersion;
      return ok({
        protocolVersion: PROTOCOL_VERSIONS.includes(wanted) ? wanted : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'dyadox', title: 'Dyadox', version: opts.version },
        instructions: instructions(!!opts.readOnly),
      });
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: mcpTools(opts.readOnly) });
    case 'tools/call': {
      const name = params?.name;
      if (typeof name !== 'string' || !mcpTools(opts.readOnly).some((t) => t.name === name)) return err(-32602, `Unknown tool: ${String(name)}`);
      return ok(await tools.call(name, params?.arguments ?? {}));
    }
    default: return err(-32601, `Method not found: ${method}`);
  }
}

/** Runs the server on stdin/stdout until stdin closes. */
export async function startMcp(opts: McpOptions, input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout): Promise<void> {
  // stdout belongs to the protocol: anything else that would print there goes to stderr
  console.log = (...args: unknown[]) => console.error(...args);
  const tools = new DocsTools(opts);
  const send = (m: Json) => void output.write(JSON.stringify(m) + '\n');
  const rl = createInterface({ input, crlfDelay: Infinity });
  const pending = new Set<Promise<unknown>>();
  for await (const line of rl) {
    if (!line.trim()) continue;
    let msg: Json;
    try { msg = JSON.parse(line); }
    catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    // Requests run side by side (a render must not block a search); answers carry their id
    const job = handle(tools, msg, opts)
      .then((r) => { if (r) send(r); })
      .catch((e) => send({ jsonrpc: '2.0', id: msg.id ?? null, error: { code: -32603, message: (e as Error).message } }))
      .finally(() => pending.delete(job));
    pending.add(job);
  }
  await Promise.all(pending);
  tools.close();
}
