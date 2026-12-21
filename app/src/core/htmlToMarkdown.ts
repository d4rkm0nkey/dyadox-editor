// HTML to Markdown, for pasting from Word, Google Docs, Confluence and the browser into the visual mode
// (editors/pasteHtml.ts) and for the Confluence import (docs/29-confluence-abloesung.md). It works on a minimal
// node interface: in the browser a tree from DOMParser, in Node one from core/htmlTree.ts.
// Kept: headings, paragraphs, line breaks, bold, italic, strikethrough, code, links, images with an address,
// lists (also Word's paragraph lists), task lists, quotes, code blocks, tables and rules. Dropped: colours, fonts,
// sizes, underline, styles and classes; what has no Markdown keeps its text.

export interface HNode {
  /** 1 element, 3 text; other kinds (comments) are skipped. */
  readonly nodeType: number;
  readonly nodeName: string;
  readonly nodeValue: string | null;
  readonly childNodes: ArrayLike<HNode>;
  getAttribute?(name: string): string | null;
}

export interface Converted {
  markdown: string;
  /** One paragraph without block syntax: goes into the text at the cursor rather than as blocks of its own. */
  inline: boolean;
}

type Kind = 'p' | 'block';
interface Block { kind: Kind; text: string }

const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'META', 'LINK', 'TEMPLATE', 'NOSCRIPT', 'XML', 'SVG', 'BUTTON', 'SELECT', 'TEXTAREA', 'IFRAME', 'OBJECT']);
const BLOCKS = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'FIGURE', 'FIGCAPTION', 'ADDRESS',
  'CENTER', 'BODY', 'HTML', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'TABLE', 'THEAD', 'TBODY', 'TFOOT',
  'TR', 'TD', 'TH', 'HR', 'DL', 'DT', 'DD', 'DETAILS', 'SUMMARY', 'FORM', 'FIELDSET', 'CAPTION']);

const name = (n: HNode) => n.nodeName.toUpperCase();
const attr = (n: HNode, a: string) => n.getAttribute?.(a) ?? null;
const style = (n: HNode) => (attr(n, 'style') ?? '').toLowerCase().replace(/\s+/g, '');
const kids = (n: HNode) => Array.from(n.childNodes);
const isElement = (n: HNode) => n.nodeType === 1;
const isBlock = (n: HNode) => isElement(n) && BLOCKS.has(name(n));

/** All text below a node, as is. */
function textOf(n: HNode): string {
  if (n.nodeType === 3) return n.nodeValue ?? '';
  if (!isElement(n) || SKIP.has(name(n))) return '';
  if (name(n) === 'BR') return '\n';
  return kids(n).map(textOf).join('');
}

/** Word's list paragraphs: `mso-list: l0 level2 lfo1`; their bullet is in a span with `mso-list: Ignore`. */
const msoList = (n: HNode) => (isElement(n) && name(n) === 'P' && /mso-list:(l\d+)level(\d+)/.exec(style(n))) || null;
const msoIgnore = (n: HNode) => /mso-list:ignore/.test(style(n));

// ---------------------------------------------------------------------------------------------
// Inline

interface Inline { bold: boolean; italic: boolean; strike: boolean; link: boolean; cell: boolean }

/** Escapes what Markdown would read as syntax within a line. */
function escape(s: string): string {
  return s
    .replace(/[\\`*[\]]/g, '\\$&')
    .replace(/(^|[^\p{L}\p{N}])_|_(?=[^\p{L}\p{N}]|$)/gu, (m) => m.replace('_', '\\_'))
    .replace(/<(?=[a-zA-Z/!?])/g, '\\<')
    .replace(/~~/g, '\\~\\~');
}

/** Wraps text in a mark, the spaces at its edges outside of it; nothing for text without content. */
function wrap(mark: string, s: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!;
  return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : s;
}

function inline(n: HNode, f: Inline): string {
  if (n.nodeType === 3) return escape((n.nodeValue ?? '').replace(/[\s\u00a0]+/g, ' '));
  if (!isElement(n) || SKIP.has(name(n))) return '';
  const tag = name(n), st = style(n);
  if (msoIgnore(n)) return '';
  const inner = (g: Inline = f) => kids(n).map((c) => inline(c, g)).join('');
  switch (tag) {
    case 'BR': return '<br>';
    case 'IMG': {
      const src = attr(n, 'src') ?? '', alt = (attr(n, 'alt') ?? '').replace(/[\s\u00a0]+/g, ' ').trim();
      // Pictures inside the clipboard (data:, file:, cid:) are not files of the page: their description stays
      if (!src || /^(data|file|cid|blob):/i.test(src)) return escape(alt);
      return `![${escape(alt)}](${target(src)})`;
    }
    case 'INPUT': return '';
    case 'CODE': case 'KBD': case 'SAMP': case 'TT': {
      const code = textOf(n).replace(/[\s\u00a0]+/g, ' ');
      if (!code.trim()) return code;
      const ticks = '`'.repeat(Math.max(0, ...(code.match(/`+/g) ?? []).map((x) => x.length)) + 1);
      const pad = code.startsWith('`') || code.endsWith('`') ? ' ' : '';
      return `${ticks}${pad}${code}${pad}${ticks}`;
    }
    case 'A': {
      const href = attr(n, 'href') ?? '';
      if (f.link || !href || /^javascript:/i.test(href)) return inner();
      const text = inner({ ...f, link: true });
      return text.trim() ? wrapLink(text, href) : '';
    }
  }
  // Formatting by element or by style (Google Docs: <span style="font-weight:700">, its wrapper <b style="font-weight:normal">)
  const weight = /font-weight:(\w+)/.exec(st)?.[1];
  const bold = weight ? weight === 'bold' || weight === 'bolder' || +weight >= 600 : tag === 'B' || tag === 'STRONG';
  const italic = /font-style:(italic|oblique)/.test(st) || ((tag === 'I' || tag === 'EM') && !/font-style:normal/.test(st));
  const strike = /text-decoration[\w-]*:[^;]*line-through/.test(st) || tag === 'S' || tag === 'DEL' || tag === 'STRIKE';
  const g = { ...f, bold: f.bold || bold, italic: f.italic || italic, strike: f.strike || strike };
  let s = inner(g);
  if (strike && !f.strike) s = wrap('~~', s);
  if (italic && !f.italic) s = wrap('*', s);
  if (bold && !f.bold) s = wrap('**', s);
  // A block inside a line (a <div> in a table cell or list item): a line break between them
  if (isBlock(n) && f.cell) s = `${s}<br>`;
  else if (isBlock(n)) s = ` ${s} `;
  return s;
}

/** A link target: with spaces in angle brackets. */
function target(href: string): string {
  return /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href;
}

function wrapLink(text: string, href: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  return `${m[1]}[${m[2]}](${target(href)})${m[3]}`;
}

/** The inline content of nodes as one line: spaces collapsed, around line breaks trimmed, adjacent marks merged. */
function line(nodes: HNode[], f: Partial<Inline> = {}): string {
  const g: Inline = { bold: false, italic: false, strike: false, link: false, cell: false, ...f };
  return nodes.map((n) => inline(n, g)).join('')
    .replace(/(\S)\*\*\*\*(?=\S)/g, '$1').replace(/(\S)~~~~(?=\S)/g, '$1')
    .replace(/ {2,}/g, ' ')
    .replace(/\s*<br>\s*/g, '<br>')
    .replace(/^(<br>|\s)+|(<br>|\s)+$/g, '');
}

// ---------------------------------------------------------------------------------------------
// Blocks

/** Escapes what Markdown would read as a block at the start of a line of a paragraph. */
function escapeStart(s: string): string {
  return s
    .replace(/^(#{1,6})(\s|$)/, '\\$1$2')
    .replace(/^([>+-])(\s|$)/, '\\$1$2')
    .replace(/^(\d+)([.)])(\s|$)/, '$1\\$2$3')
    .replace(/^([=-]{3,})\s*$/, '\\$1')
    .replace(/^\|/, '\\|');
}

function indent(s: string, by: string, first = by): string {
  return s.split('\n').map((l, i) => (i ? (l ? by + l : l) : first + l)).join('\n');
}

function blocks(nodes: HNode[], out: Block[] = []): Block[] {
  let run: HNode[] = [];
  const flush = () => {
    const text = line(run);
    run = [];
    if (text) out.push({ kind: 'p', text: escapeStart(text) });
  };
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!isBlock(n) && !msoList(n)) {
      // An inline element around blocks (Google Docs wraps everything in <b style="font-weight:normal">): its content
      if (isElement(n) && !SKIP.has(name(n)) && hasBlock(n)) {
        flush();
        blocks(kids(n), out);
      } else run.push(n);
      continue;
    }
    flush();
    if (msoList(n)) {
      // One list: its paragraphs share Word's list id (l0, l1, …)
      const id = msoList(n)![1], items: HNode[] = [];
      for (; i < nodes.length; i++) {
        if (msoList(nodes[i])?.[1] === id) items.push(nodes[i]);
        else if (!(nodes[i].nodeType === 3 && !(nodes[i].nodeValue ?? '').trim()) && nodes[i].nodeType !== 8) break;
      }
      i--;
      out.push({ kind: 'block', text: wordList(items) });
      continue;
    }
    block(n, out);
  }
  flush();
  return out;
}

function hasBlock(n: HNode): boolean {
  return kids(n).some((c) => isBlock(c) || !!msoList(c) || (isElement(c) && hasBlock(c)));
}

function block(n: HNode, out: Block[]) {
  const tag = name(n);
  const h = /^H([1-6])$/.exec(tag);
  if (h) {
    // Word and Confluence often make headings bold as well: the heading is enough
    let text = line(kids(n));
    if (/^\*\*[^*]+\*\*$/.test(text)) text = text.slice(2, -2);
    if (text) out.push({ kind: 'block', text: `${'#'.repeat(+h[1])} ${text.replace(/<br>/g, ' ')}` });
  } else if (tag === 'UL' || tag === 'OL') {
    const text = list(n);
    if (text) out.push({ kind: 'block', text });
  } else if (tag === 'LI') {
    const text = list({ nodeType: 1, nodeName: 'UL', nodeValue: null, childNodes: [n] });
    if (text) out.push({ kind: 'block', text });
  } else if (tag === 'BLOCKQUOTE') {
    const inner = join(blocks(kids(n)));
    if (inner) out.push({ kind: 'block', text: inner.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n') });
  } else if (tag === 'PRE') {
    const code = textOf(n).replace(/\u00a0/g, ' ').replace(/\n$/, '');
    const fence = '`'.repeat(Math.max(3, ...(code.match(/`{3,}/g) ?? []).map((x) => x.length + 1)));
    out.push({ kind: 'block', text: `${fence}${language(n)}\n${code}\n${fence}` });
  } else if (tag === 'TABLE') {
    const text = table(n);
    if (text) out.push({ kind: 'block', text });
  } else if (tag === 'HR') {
    out.push({ kind: 'block', text: '---' });
  } else {
    blocks(kids(n), out);
  }
}

/** The language of a code block: class="language-x" (also on its <code>) or Confluence's "brush: x". */
function language(n: HNode): string {
  const own = (x: HNode) => {
    const cls = attr(x, 'class') ?? '', params = attr(x, 'data-syntaxhighlighter-params') ?? '';
    return /(?:^|\s)(?:language|lang)-([\w+#-]+)/.exec(cls)?.[1] ?? /brush:\s*([\w+#-]+)/.exec(params + ' ' + cls)?.[1] ?? '';
  };
  return own(n) || kids(n).filter(isElement).map(own).find(Boolean) || '';
}

function join(bs: Block[]): string {
  return bs.map((b) => b.text).join('\n\n');
}

function list(n: HNode): string {
  const ordered = name(n) === 'OL';
  let num = Math.max(0, parseInt(attr(n, 'start') ?? '1', 10) || 1);
  const items: string[] = [];
  for (const li of kids(n)) {
    if (!isElement(li)) continue;
    if (name(li) === 'UL' || name(li) === 'OL') {
      // A list directly inside a list (not in an item): it belongs to the item before
      const sub = list(li);
      if (sub && items.length) items[items.length - 1] += '\n' + indent(sub, ' '.repeat(ordered ? `${num - 1}. `.length : 2));
      else if (sub) items.push(sub);
      continue;
    }
    const marker = ordered ? `${num++}. ` : '- ';
    let children = kids(li);
    let task = '';
    const box = findCheckbox(children);
    if (box) {
      task = attr(box, 'checked') !== null ? '[x] ' : '[ ] ';
      children = children.filter((c) => c !== box);
    }
    const bs = blocks(children);
    // Paragraphs of a tight item stay on lines of their own without a blank line before a nested list
    let text = '';
    bs.forEach((b, i) => { text += i === 0 ? b.text : (b.kind === 'block' && /^(\s*)([-*+]|\d+[.)]) /.test(b.text) ? '\n' : '\n\n') + b.text; });
    items.push(indent(task + text, ' '.repeat(marker.length), marker));
  }
  return items.join('\n');
}

function findCheckbox(nodes: HNode[]): HNode | undefined {
  for (const c of nodes) {
    if (!isElement(c)) continue;
    if (name(c) === 'INPUT' && (attr(c, 'type') ?? '').toLowerCase() === 'checkbox') return c;
    if (name(c) === 'P' || name(c) === 'LABEL' || name(c) === 'SPAN') {
      const inner = findCheckbox(kids(c));
      if (inner) return inner;
    }
    break;
  }
  return undefined;
}

/** Word's list paragraphs as a Markdown list: levels by indentation, numbered if the bullet is a number or letter. */
function wordList(items: HNode[]): string {
  const lines: string[] = [];
  const widths: number[] = [];
  const counters: number[] = [];
  for (const p of items) {
    const level = Math.max(1, +msoList(p)![2]);
    const bullet = kids(p).map(function find(c: HNode): string {
      return msoIgnore(c) ? textOf(c) : isElement(c) ? kids(c).map(find).join('') : '';
    }).join('').replace(/[\s\u00a0]+/g, '').trim();
    const ordered = /^[\da-zA-Z]+[.)]$/.test(bullet);
    widths.length = level;
    counters.length = level;
    counters[level - 1] = (counters[level - 1] ?? 0) + 1;
    const marker = ordered ? `${counters[level - 1]}. ` : '- ';
    widths[level - 1] = marker.length;
    let pad = '';
    for (let i = 0; i < level - 1; i++) pad += ' '.repeat(widths[i] ?? 2);
    lines.push(pad + marker + line(kids(p)));
  }
  return lines.join('\n');
}

function table(n: HNode): string {
  const rows: HNode[] = [];
  const collect = (x: HNode) => {
    for (const c of kids(x)) {
      if (!isElement(c)) continue;
      const t = name(c);
      if (t === 'TR') rows.push(c);
      else if (t === 'THEAD' || t === 'TBODY' || t === 'TFOOT') collect(c);
    }
  };
  collect(n);
  const cells = rows.map((r) => kids(r).filter((c) => isElement(c) && (name(c) === 'TD' || name(c) === 'TH')).flatMap((c) => {
    const text = line(kids(c), { cell: true }).replace(/\|/g, '\\|').replace(/\n/g, ' ');
    const span = Math.max(1, Math.min(20, parseInt(attr(c, 'colspan') ?? '1', 10) || 1));
    return [text, ...Array<string>(span - 1).fill('')];
  })).filter((r) => r.length);
  if (!cells.length) return '';
  const cols = Math.max(...cells.map((r) => r.length));
  const row = (r: string[]) => `| ${Array.from({ length: cols }, (_, i) => r[i] ?? '').join(' | ')} |`.replace(/ {2}\|/g, ' |');
  return [row(cells[0]), `|${Array<string>(cols).fill('---').join('|')}|`, ...cells.slice(1).map(row)].join('\n');
}

/** Converts the children of `root` (the body of a pasted fragment) to Markdown. */
export function htmlToMarkdown(root: HNode): Converted {
  const bs = blocks(kids(root));
  const markdown = join(bs).replace(/\n{3,}/g, '\n\n').trim();
  return { markdown, inline: bs.length === 1 && bs[0].kind === 'p' };
}
