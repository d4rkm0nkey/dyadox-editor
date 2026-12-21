// A small HTML parser for Node, where there is no DOMParser: for the tests of core/htmlToMarkdown.ts and the
// Confluence import. It is forgiving rather than complete: void elements, comments, raw text in <script>/<style>,
// the usual implied end tags (p, li, td, tr) and the common character references.
// The browser uses DOMParser instead (editors/pasteHtml.ts).
import type { HNode } from './htmlToMarkdown';

interface Node extends HNode { childNodes: Node[]; parent: Node | null; attrs?: Record<string, string> }

const VOID = new Set(['AREA', 'BASE', 'BR', 'COL', 'EMBED', 'HR', 'IMG', 'INPUT', 'LINK', 'META', 'SOURCE', 'TRACK', 'WBR']);
const RAW = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'TITLE']);
/** Opening one of these closes an open <p>. */
const CLOSES_P = new Set(['P', 'DIV', 'UL', 'OL', 'TABLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'BLOCKQUOTE', 'HR', 'SECTION', 'DL', 'FIGURE']);

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', shy: '\u00ad', ndash: '–', mdash: '—', hellip: '…',
  laquo: '«', raquo: '»', bdquo: '„', ldquo: '“', rdquo: '”', sbquo: '‚', lsquo: '‘', rsquo: '’', euro: '€', copy: '©', reg: '®',
  trade: '™', deg: '°', middot: '·', bull: '•', times: '×', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', // i18n-ok: character references, not text
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);?/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED[e] ?? m;
  });
}

function element(tag: string, attrs: Record<string, string>, parent: Node | null): Node {
  return { nodeType: 1, nodeName: tag, nodeValue: null, childNodes: [], parent, attrs, getAttribute: (a) => attrs[a.toLowerCase()] ?? null };
}

const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

/** Parses HTML into a tree; the returned node is the body (or the whole fragment). */
export function parseHtml(html: string): HNode {
  const root = element('BODY', {}, null);
  let cur = root;
  const open = (tag: string) => {
    for (let n: Node | null = cur; n; n = n.parent) if (n.nodeName === tag) return n;
    return null;
  };
  const closeTo = (n: Node) => { cur = n.parent ?? root; };
  /** Whether an element of `tags` is open between `n` and the current element (a nested list or table). */
  const hasBetween = (n: Node, tags: string[]) => {
    for (let x: Node | null = cur; x && x !== n; x = x.parent) if (tags.includes(x.nodeName)) return true;
    return false;
  };
  const TOKEN = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\?[^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|[^<]+|</g;
  let m: RegExpExecArray | null;
  while ((m = TOKEN.exec(html))) {
    const [tok, end, start, rawAttrs] = m;
    if (start) {
      const tag = start.toUpperCase();
      if (tag === 'HTML' || tag === 'BODY') continue;
      if (tag === 'HEAD') {
        // Skip the head with its contents
        const close = html.toLowerCase().indexOf('</head', TOKEN.lastIndex);
        if (close >= 0) TOKEN.lastIndex = close;
        continue;
      }
      if (CLOSES_P.has(tag)) { const p = open('P'); if (p) closeTo(p); }
      if (tag === 'LI') { const li = open('LI'); if (li && !hasBetween(li, ['UL', 'OL'])) closeTo(li); }
      if (tag === 'TD' || tag === 'TH') { const c = open('TD') ?? open('TH'); if (c && !hasBetween(c, ['TABLE'])) closeTo(c); }
      if (tag === 'TR') { const r = open('TR'); if (r && !hasBetween(r, ['TABLE'])) closeTo(r); }
      const attrs: Record<string, string> = {};
      for (const a of (rawAttrs ?? '').matchAll(ATTR)) attrs[a[1].toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? '');
      const el = element(tag, attrs, cur);
      cur.childNodes.push(el);
      if (RAW.has(tag)) {
        const close = html.toLowerCase().indexOf(`</${start.toLowerCase()}`, TOKEN.lastIndex);
        const text = html.slice(TOKEN.lastIndex, close < 0 ? html.length : close);
        el.childNodes.push({ nodeType: 3, nodeName: '#text', nodeValue: text, childNodes: [], parent: el });
        TOKEN.lastIndex = close < 0 ? html.length : close;
        continue;
      }
      if (!VOID.has(tag) && !m[4]) cur = el;
    } else if (end) {
      const n = open(end.toUpperCase());
      if (n) closeTo(n);
    } else if (tok.startsWith('<!--')) {
      cur.childNodes.push({ nodeType: 8, nodeName: '#comment', nodeValue: tok, childNodes: [], parent: cur });
    } else if (!tok.startsWith('<!') && !tok.startsWith('<?')) {
      cur.childNodes.push({ nodeType: 3, nodeName: '#text', nodeValue: decodeEntities(tok), childNodes: [], parent: cur });
    }
  }
  return root;
}
