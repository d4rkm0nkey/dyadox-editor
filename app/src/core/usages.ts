// Usages of a diagram type in the documentation: where does <name> … </name> stand?
// Code blocks (``` … ```) and inline code (`<name>`) do not count, otherwise guides and
// AGENTS.md would be full of false hits. Nested usages (e.g. in a card) count too.
// The pure part (findUsages) is testable without DOM and store.
import { readElement, type Attr } from './scan';

export interface Usage {
  file: string;
  /** Position of the opening tag and end of the closing one */
  start: number;
  end: number;
  innerStart: number;
  innerEnd: number;
  /** Line (from 1) of the opening tag */
  line: number;
  attrs: Attr[];
}

/** Replace code blocks and inline code with spaces (length and lines stay the same). */
export function maskCode(text: string): string {
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  // Fenced blocks: fence up to the matching fence (or end of file)
  let out = text.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|(?![\s\S]))/gm, blank);
  // Inline code within one line
  out = out.replace(/(`+)[^`\n]+?\1/g, blank);
  return out;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** All places in `text` where one of the names stands as a tag. */
export function findUsages(file: string, text: string, names: string[]): Usage[] {
  if (!names.length) return [];
  const masked = maskCode(text);
  const re = new RegExp(`<(${names.map(esc).join('|')})(?=[\\s/>])`, 'gi');
  const out: Usage[] = [];
  for (let m = re.exec(masked); m; m = re.exec(masked)) {
    const el = readElement(text, m.index);
    if (!el) continue;
    out.push({
      file, start: el.outerStart, end: el.outerEnd, innerStart: el.innerStart, innerEnd: el.innerEnd,
      line: text.slice(0, el.outerStart).split('\n').length, attrs: el.attrs,
    });
  }
  return out;
}

/** Short context for a usage: the heading above, otherwise the first content line. */
export function usageContext(text: string, u: Usage): string {
  const before = text.slice(0, u.start).split('\n').reverse();
  const heading = before.find((l) => /^#{1,6}\s/.test(l));
  if (heading) return heading.replace(/^#+\s*/, '').trim();
  const first = text.slice(u.innerStart, u.innerEnd).split('\n').map((l) => l.trim()).find(Boolean);
  return first ?? '';
}
