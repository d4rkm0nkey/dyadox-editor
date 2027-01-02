// ```mermaid code blocks: the small part that is needed everywhere (page, editor, check). Drawing is in
// mermaidElement.ts and mermaidDraw.ts, converting to a Dyadox diagram in mermaid.ts.
import { findFences, fenceBody, type Fence } from './codeInfo';

/** Is this the info string of a Mermaid block ("mermaid", also with options after it)? */
export const isMermaidInfo = (info: string): boolean => info.trim().split(/[\s{]+/)[0].toLowerCase() === 'mermaid';

/** First word of a Mermaid text, without front matter and comments before it: 'flowchart', 'gitGraph'. */
export function mermaidType(code: string): string {
  const body = code.replace(/\r\n?/g, '\n').replace(/^\s*---\n[\s\S]*?\n---[ \t]*(?=\n|$)/, '');
  for (const line of body.split('\n')) {
    const word = line.replace(/%%.*$/, '').trim().split(/[\s;]+/)[0];
    if (word) return word.replace(/:$/, '');
  }
  return '';
}

/** A Mermaid text as a code block. A fence in the text itself makes the one around it longer. */
export function mermaidFence(code: string): string {
  const longest = Math.max(2, ...[...code.matchAll(/^\s*(`{3,})/gm)].map((m) => m[1].length));
  const f = '`'.repeat(longest + 1);
  return `${f}mermaid\n${code.replace(/\n$/, '')}\n${f}`;
}

/** A closed Mermaid block with content: these are drawn. An empty one stays text, so that one can write into it. */
export const isMermaidFence = (text: string, f: Fence, offset = 0): boolean => f.closeFrom >= 0 && isMermaidInfo(f.info) && !!fenceBody(text, f, offset).trim();

/** The Mermaid block that starts at `start` (its line), if there is one. */
export function mermaidAt(text: string, start: number): Fence | undefined {
  const f = findFences(text.slice(start), start)[0];
  return f?.from === start && f.closeFrom >= 0 && isMermaidInfo(f.info) ? f : undefined;
}
