// Tool layer for the AI (see docs/14-cloud.md, section on giving the AI tools instead of simply all notes).
// The AI accesses the documentation only through these tools. Later an MCP server and the cloud use the same tools.
// Reading is selective (outline, section, line range), and so is changing (one place, one section).
// Changes go into the change set (changes.ts), never directly into the file.
// Tool descriptions and tool results are for the model only: fixed English, not translated.
// describeCall() is shown to the user and is translated.
import { state, getCached } from '../core/store';
import { ext, resolveLink, basename } from '../core/paths';
import { titleOf, type Hit } from './search';
import { liveIndex } from '../core/liveSearch';
import { formatOutline, findSection, numbered, lines } from './doc';
import { viewText, propose, proposeNewPage, changes } from './changes';
import { TOOLS, WRITE_TOOLS, MAX_READ_LINES, pageTree as treeOf, withHeader } from './toolSpecs';
import { hostAi, isForeign } from './host';
import type { ToolSpec } from './llm';
import { readOnly } from '../core/lock';
import { t } from '../core/i18n';

/** Short description of a call for display in the chat */
export function describeCall(name: string, a: Record<string, unknown>): string {
  const page = typeof a.path === 'string' ? titleOf(a.path) : '';
  switch (name) {
    case 'list_pages': return t('ai.callListPages');
    case 'search_pages': return t('ai.callSearch', { query: String(a.query) });
    case 'get_outline': return t('ai.callOutline', { page });
    case 'read_section': return t('ai.callReadSection', { page, section: String(a.section) });
    case 'read_lines': return t('ai.callReadLines', { page, from: String(a.from ?? 1), to: String(a.to ?? '…') });
    case 'replace_text': return t('ai.callReplaceText', { page });
    case 'replace_section': return t('ai.callReplaceSection', { page, section: String(a.section) });
    case 'insert_text': return a.section ? t('ai.callInsertSection', { page, section: String(a.section) }) : t('ai.callInsert', { page });
    case 'create_page': return t('ai.callCreatePage', { path: String(a.path) });
    default: return name;
  }
}

/** Start of every error result of runTool (the assistant marks such calls as failed). */
export const ERROR_PREFIX = 'Error: ';

export { TOOLS, WRITE_TOOLS, MAX_READ_LINES };

/** The tools for the open files: none that write while they are read only; with a page's assistant they reach its other documentation. */
export function availableTools(): ToolSpec[] {
  const tools = readOnly.value === null ? TOOLS : TOOLS.filter((x) => !WRITE_TOOLS.has(x.function.name));
  if (!hostAi.value?.search) return tools;
  return tools.map((x) => (x.function.name !== 'search_pages' ? x : {
    ...x, function: { ...x.function, description: `${x.function.description} Also finds pages of other spaces; their paths start with "space:" and work in get_outline, read_section and read_lines.` },
  }));
}

// ---------------------------------------------------------------------------------------------
// Search

/** Diagrams (.viz) point to the page that embeds them; the link leads there. */
function owningPage(viz: string): string {
  for (const f of state.files) {
    if (f.type !== 'file' || ext(f.path) !== '.md') continue;
    const t = getCached(f.path) ?? '';
    if (t.includes(basename(viz)) && [...t.matchAll(/\]\(\s*<?([^)\s>]+)/g)].some((m) => resolveLink(f.path, m[1]) === viz)) return f.path;
  }
  return viz;
}

export function searchPages(query: string, limit = 5): Hit[] {
  return liveIndex().searchPages(query, limit).map((h) => {
    if (ext(h.path) !== '.viz') return h;
    const page = owningPage(h.path);
    return { ...h, path: page, title: titleOf(page), line: 1, headings: [...h.headings, t('ai.searchDiagramHeading', { title: titleOf(h.path) })] };
  });
}

export function allFiles(): string[] {
  return [...new Set([...state.files.filter((f) => f.type === 'file').map((f) => f.path), ...changes.list.map((p) => p.path)])];
}

// ---------------------------------------------------------------------------------------------
// Execution

function pageTree(): string {
  return treeOf(allFiles());
}

function need(a: Record<string, unknown>, key: string): string {
  const v = a[key];
  if (typeof v !== 'string' || (!v && key !== 'new_text')) throw new Error(`Parameter "${key}" is missing.`);
  return v;
}

/** Pages of other documentation, as read for the current call (see runToolAsync). */
const foreign = new Map<string, string>();

function page(path: string): string {
  if (isForeign(path)) {
    const text = foreign.get(path);
    if (text === undefined) throw new Error(`Page not found: ${path}. Take the paths from search_pages.`);
    return text;
  }
  const t = viewText(path);
  if (t === undefined) {
    const similar = allFiles().filter((f) => f.toLowerCase().endsWith('/' + basename(path).toLowerCase()) || basename(f).toLowerCase() === basename(path).toLowerCase());
    throw new Error(`Page not found: ${path}.${similar.length ? ` Did you mean ${similar.join(', ')}?` : ' list_pages shows all pages.'}`);
  }
  return t;
}

function changed(path: string): string {
  const mode = changes.mode === 'review' ? 'noted as a suggestion (the user reviews it)' : 'noted (applied at the end)';
  return `OK, change to ${path} ${mode}.`;
}

/** Like runTool, with the pages of other documentation the embedding page offers. */
export async function runToolAsync(name: string, a: Record<string, unknown>): Promise<string> {
  const ai = hostAi.value;
  if (WRITE_TOOLS.has(name) && readOnly.value !== null) return `${ERROR_PREFIX}The pages are read only: ${readOnly.value}`;
  const path = typeof a.path === 'string' ? a.path : '';
  if (isForeign(path)) {
    if (WRITE_TOOLS.has(name)) return `${ERROR_PREFIX}${path} belongs to another space. You can change only pages of the open one.`;
    foreign.clear();
    try {
      const text = await ai?.read?.(path);
      if (typeof text === 'string') foreign.set(path, text);
    } catch (e) {
      return `${ERROR_PREFIX}${(e as Error).message}`;
    }
  }
  const own = runTool(name, a);
  if (name !== 'search_pages' || !ai?.search || own.startsWith(ERROR_PREFIX)) return own;
  try {
    const hits = await ai.search(String(a.query), Math.min(10, Number(a.limit ?? 6)));
    if (!hits.length) return own;
    const found = hits.map((h) => `- ${h.path} "${h.title}"${h.heading && h.heading !== h.title ? ` › ${h.heading}` : ''}\n  ${h.text.replace(/\s+/g, ' ').slice(0, 220)}`).join('\n');
    return `${own}\n\nIn other spaces:\n${found}`;
  } catch {
    return own; // the hits here are worth more than an error about the others
  }
}

/** Runs a tool and returns text for the AI. Errors are returned as text. */
export function runTool(name: string, a: Record<string, unknown>): string {
  try {
    switch (name) {
      case 'list_pages': return pageTree();
      case 'search_pages': {
        const hits = searchPages(need(a, 'query'), Math.min(10, Number(a.limit ?? 6)));
        if (!hits.length) return 'No hits. Try other terms or list_pages.';
        return hits.map((h) => `- ${h.path}${h.headings.length ? ` › ${h.headings.join(' > ')}` : ''} (line ${h.line})\n  ${h.text.replace(/\s+/g, ' ').slice(0, 220)}`).join('\n');
      }
      case 'get_outline': {
        const p = need(a, 'path');
        return `${p}:\n${formatOutline(page(p))}`;
      }
      case 'read_section': {
        const p = need(a, 'path');
        const t = page(p);
        const h = findSection(t, need(a, 'section'));
        const to = Math.min(h.end, h.line + MAX_READ_LINES - 1);
        return withHeader(p, h.line, to, lines(t).length, numbered(t, h.line, to)) + (to < h.end ? ` (section ends at line ${h.end})` : '');
      }
      case 'read_lines': {
        const p = need(a, 'path');
        const t = page(p);
        const total = lines(t).length;
        const from = Math.max(1, Math.floor(Number(a.from ?? 1)));
        const to = Math.min(total, from + MAX_READ_LINES - 1, Math.floor(Number(a.to ?? total)));
        if (from > total) return `${p} has only ${total} lines.`;
        return withHeader(p, from, to, total, numbered(t, from, to));
      }
      case 'replace_text': {
        const p = need(a, 'path');
        page(p);
        propose(p, { kind: 'replace', old: need(a, 'old_text'), new: String(a.new_text ?? '') });
        return changed(p);
      }
      case 'replace_section': {
        const p = need(a, 'path');
        page(p);
        propose(p, { kind: 'replace_section', section: need(a, 'section'), content: need(a, 'content') });
        return changed(p);
      }
      case 'insert_text': {
        const p = need(a, 'path');
        page(p);
        const position = a.position === 'start' ? 'start' : 'end';
        propose(p, { kind: 'insert', text: need(a, 'text'), section: typeof a.section === 'string' && a.section ? a.section : undefined, position });
        return changed(p);
      }
      case 'create_page': {
        const p = need(a, 'path').replace(/^\/+/, '');
        proposeNewPage(p, need(a, 'content'));
        return changed(p);
      }
      default: return `Unknown tool: ${name}`;
    }
  } catch (e) {
    return `${ERROR_PREFIX}${(e as Error).message}`;
  }
}

