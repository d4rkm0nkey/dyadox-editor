// Code highlighting by language, for all paths: CodeMirror (Live Preview, reading, text mode)
// via codeLanguageWrap, rendered HTML (markdown-it, <code-file>) via codeHtml.
// The parsers come from @codemirror/language-data and are only loaded once a language occurs.
import { LanguageDescription, ParseContext } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { parseMixed } from '@lezer/common';
import { classHighlighter, highlightCode } from '@lezer/highlight';
import type { MarkdownConfig } from '@lezer/markdown';
import { parseInfo, diffKind, showLineNumbers, type CodeInfo } from './codeInfo';

/** Short names common in Markdown but missing in language-data. */
const ALIAS: Record<string, string> = {
  console: 'shell', shellsession: 'shell', ps1: 'powershell', pwsh: 'powershell', py: 'python',
  kt: 'kotlin', rs: 'rust', golang: 'go', docker: 'dockerfile', tf: 'hcl', 'c#': 'csharp', vb: 'vb.net',
  plantuml: '', text: '', txt: '', plain: '', plaintext: '',
};

/** Language for an info string: first the name, otherwise the extension of the title (title="Program.cs"). */
export function languageFor(info: CodeInfo): LanguageDescription | null {
  const name = info.lang.toLowerCase();
  const alias = ALIAS[name];
  if (alias === '') return null;
  if (name) {
    const found = LanguageDescription.matchLanguageName(languages, alias ?? name, true);
    if (found) return found;
  }
  return info.title ? LanguageDescription.matchFilename(languages, info.title) : null;
}

/** Language for a file name (for <code-file>). */
export function languageForFile(file: string): LanguageDescription | null {
  return LanguageDescription.matchFilename(languages, file.split('/').pop() ?? file);
}

/** All known languages (for completion after ```). */
export function allLanguages(): readonly LanguageDescription[] {
  return languages;
}

/**
 * Markdown extension: fenced code is read with the parser of its language.
 * Own version instead of `markdown({ codeLanguages })`, because there only the first word of the info string
 * arrives; for ```diff ts and title="…" we need all of it.
 */
export const codeLanguageWrap: MarkdownConfig = {
  wrap: parseMixed((node, input) => {
    if (node.type.name !== 'FencedCode') return null;
    const infoNode = node.node.getChild('CodeInfo');
    if (!infoNode) return null;
    const desc = languageFor(parseInfo(input.read(infoNode.from, infoNode.to)));
    if (!desc) return null;
    const parser = desc.support ? desc.support.language.parser : ParseContext.getSkippingParser(desc.load());
    return { parser, overlay: (n) => n.type.name === 'CodeText' };
  }),
};

/** Loads the language if needed (for rendered HTML, which does not redraw by itself). */
export async function ensureLanguage(desc: LanguageDescription | null): Promise<void> {
  if (desc && !desc.support) {
    try { await desc.load(); } catch { /* continue without highlighting */ }
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface CodeHtmlOptions {
  /** Language; without loaded support only the text is shown (and loading is triggered). */
  desc: LanguageDescription | null;
  diff?: boolean;
  /** marked lines, counted like the numbers (i.e. from `firstLine`) */
  marks?: number[];
  numbers?: boolean;
  /** Number of the first line (40 for <code-file lines="40-72">) */
  firstLine?: number;
}

/**
 * Code as HTML with classes (`tok-…`, colors in theme/doc.css). Every line is its own
 * <span class="sd-cl">, so that marking, diff coloring and numbers (via CSS, so never in the copied
 * text) work per line.
 */
export function codeHtml(code: string, o: CodeHtmlOptions): string {
  const first = o.firstLine ?? 1;
  const marks = new Set(o.marks ?? []);
  const lines: string[] = [''];
  const put = (s: string) => { lines[lines.length - 1] += s; };
  const parser = o.desc?.support?.language.parser;
  if (o.desc && !o.desc.support) void ensureLanguage(o.desc);
  if (parser) {
    try {
      highlightCode(code, parser.parse(code), classHighlighter,
        (text, classes) => put(classes ? `<span class="${classes}">${esc(text)}</span>` : esc(text)),
        () => lines.push(''));
    } catch {
      lines.length = 0;
      lines.push(...code.split('\n').map(esc));
    }
  } else {
    lines.length = 0;
    lines.push(...code.split('\n').map(esc));
  }
  const raw = code.split('\n');
  const width = String(first + lines.length - 1).length;
  const body = lines.map((l, i) => {
    const n = first + i;
    const cls = ['sd-cl'];
    if (marks.has(n)) cls.push('sd-cl-mark');
    const d = o.diff ? diffKind(raw[i] ?? '') : null;
    if (d) cls.push(`sd-cl-${d}`);
    return `<span class="${cls.join(' ')}"${o.numbers ? ` data-ln="${n}"` : ''}>${l}\n</span>`;
  }).join('');
  return `<pre class="sd-code${o.numbers ? ' sd-code-ln' : ''}" style="--sd-ln-w:${width}ch"><code>${body}</code></pre>`;
}

/** For markdown-it: fenced code with info string → HTML (language, diff, {3-5}, lines). */
export function fenceHtml(code: string, infoString: string): string {
  const info = parseInfo(infoString);
  const text = code.endsWith('\n') ? code.slice(0, -1) : code;
  const numbers = showLineNumbers(info, text.split('\n').length);
  const html = codeHtml(text, { desc: languageFor(info), diff: info.diff, marks: info.marks, numbers });
  return info.title ? `<div class="sd-code-title">${esc(info.title)}</div>${html}` : html;
}
