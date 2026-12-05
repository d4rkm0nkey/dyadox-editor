// Tool definitions shared by the assistant in the app (tools.ts) and the MCP server (server/mcp.ts).
// Purely functional (no store, no DOM), so that Node can import it.
// Tool descriptions and tool results are for the model only: fixed English, not translated.
import type { ToolSpec } from './llm';
import { dirname } from '../core/paths';
import { titleOf } from '../core/search';

/** At most this many lines per read, so that the AI's context does not fill up */
export const MAX_READ_LINES = 200;

const str = (description: string) => ({ type: 'string', description });
const num = (description: string) => ({ type: 'number', description });
const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []): ToolSpec =>
  ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });

export const TOOLS: ToolSpec[] = [
  fn('list_pages', 'Lists all pages of the documentation as a tree (folders and pages with path).', {}),
  fn('search_pages', 'Full-text search. Returns matching sections with path, heading, line and excerpt.', {
    query: str('Search terms'), limit: num('Maximum number of hits (default 6)'),
  }, ['query']),
  fn('get_outline', 'Outline of a page: headings as a tree with line ranges. Use this first to read selectively.', {
    path: str('Path of the page, e.g. Processes/Returns.md'),
  }, ['path']),
  fn('read_section', 'Reads a section (with subsections) with line numbers.', {
    path: str('Path of the page'), section: str('Heading or path such as "Returns > Responsibility"'),
  }, ['path', 'section']),
  fn('read_lines', `Reads a line range with line numbers (at most ${MAX_READ_LINES} lines).`, {
    path: str('Path of the page'), from: num('first line (1-based, default 1)'), to: num('last line'),
  }, ['path']),
  fn('replace_text', 'Replaces exactly one place. old_text must occur exactly and uniquely (without line numbers). An empty new_text deletes the place.', {
    path: str('Path of the page'), old_text: str('current text, exact'), new_text: str('new text'),
  }, ['path', 'old_text', 'new_text']),
  fn('replace_section', 'Replaces a whole section including its heading and subsections. content starts with the heading line.', {
    path: str('Path of the page'), section: str('Heading or path'), content: str('new section in Markdown'),
  }, ['path', 'section', 'content']),
  fn('insert_text', 'Inserts text: at the start or end of a section or of the page.', {
    path: str('Path of the page'), text: str('Markdown text to insert'),
    section: str('Heading or path (omit = whole page)'),
    position: { type: 'string', enum: ['start', 'end'], description: 'start = directly below the heading, end = at the end (default)' },
  }, ['path', 'text']),
  fn('create_page', 'Creates a new page. Subpages of page X.md belong in the folder X/.', {
    path: str('Path of the new page, ends in .md'), content: str('Content in Markdown, starts with # Title'),
  }, ['path', 'content']),
];

export const WRITE_TOOLS = new Set(['replace_text', 'replace_section', 'insert_text', 'create_page']);

/** Pages as an indented tree; folders without their own page appear as an intermediate level. */
export function pageTree(paths: string[]): string {
  const pages = paths.filter((p) => p.endsWith('.md')).sort();
  const out: string[] = [];
  const shown = new Set<string>();
  for (const p of pages) {
    const parts = dirname(p).split('/').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      const dir = parts.slice(0, i + 1).join('/');
      if (shown.has(dir) || pages.includes(dir + '.md')) continue;
      shown.add(dir);
      out.push(`${'  '.repeat(i)}- ${parts[i]}/`);
    }
    out.push(`${'  '.repeat(parts.length)}- ${titleOf(p)} (${p})`);
  }
  return out.join('\n') || '(no pages)';
}

/** Header and continuation hint around numbered lines. */
export function withHeader(path: string, from: number, to: number, total: number, body: string): string {
  const more = to < total ? `\n… (continue with read_lines from=${to + 1})` : '';
  return `${path}, lines ${from}–${to} of ${total}:\n${body}${more}`;
}
