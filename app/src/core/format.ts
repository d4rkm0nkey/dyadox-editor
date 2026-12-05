// Format version of a documentation (specification: FORMAT.md in the package).
//
// Format 1 applies to everything without a declaration. A later, not backward compatible version marks itself with
// `format: 2` in the front matter of a page or at the top of a description file (*.plugin.yaml). Older versions
// of SuperDoc report that in `superdoc check` instead of silently reading the file wrongly. Extensions that do not
// change old files (new types, attributes, values) need no new format version.

export const FORMAT_VERSION = 1;

export interface DeclaredFormat { value: string; version: number | null; line: number }

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?=\r?\n|$)/;
const FORMAT_LINE = /^format\s*:\s*["']?([^"'#\s]*)["']?\s*(?:#.*)?$/m;

/** `format:` from the front matter (.md) or the top level (.plugin.yaml); null without a declaration. */
export function declaredFormat(text: string, kind: 'md' | 'yaml'): DeclaredFormat | null {
  const head = kind === 'md' ? FRONTMATTER.exec(text) : null;
  if (kind === 'md' && !head) return null;
  const body = kind === 'md' ? head![1] : text;
  const m = FORMAT_LINE.exec(body);
  if (!m) return null;
  const before = body.slice(0, m.index);
  const line = before.split('\n').length + (kind === 'md' ? 1 : 0);
  const version = /^[1-9]\d*$/.test(m[1]) ? Number(m[1]) : null;
  return { value: m[1], version, line };
}
