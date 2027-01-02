// What is wrong in a text: component tags, their attributes and shorthand, front matter, Mermaid blocks. One set of
// rules for `dyadox check` (server/checkComponents.ts) and for the marks while writing (editors/problems.ts), so that
// both say the same. No DOM and no store: runs in the app, in the CLI and in tests.
import type { LineProblem, PluginDef } from './registry';
import { attrSpans, findClose, findElements, type TagMatch } from './scan';
import { findFences } from './codeInfo';
import { closest } from './linkCheck';
import { readFrontmatter } from './frontmatter';
import { mermaidType } from './mermaidBlocks';
import { KEYWORDS, canonicalKeyword, type KeywordGroupName } from './i18n/keywords';
import { t } from './i18n';

export interface Problem {
  /** The characters it is about, as positions in the text; both equal if there are none */
  from: number;
  to: number;
  /** Where exactly the reader stopped, if that is not `from` (a mark of one character would be easy to miss) */
  at?: number;
  severity: 'error' | 'warning';
  code: string;
  message: string;
  /** The component whose shorthand it is about */
  tag?: string;
  /** The probably right word */
  suggestion?: string;
  /** Changes that put the suggestion in place, and the text a button names them with */
  fix?: { label: string; changes: { from: number; to: number; insert: string }[] };
  /** The component or code block around it: drawn in the page editor, its text only shows when asked for */
  block?: { from: number; to: number };
}

/** What the check needs to know about a type. */
export type TagRules = Pick<PluginDef, 'alias' | 'attributes' | 'validate' | 'htmlContent'>;
export interface TagTable {
  /** By tag name, without regard to case, with or without `sd-` */
  type(name: string): TagRules | undefined;
  names(): string[];
  /** Why a tag has no type, if there is more to say than "unknown" */
  missing?(name: string): { code: string; message: string } | undefined;
  /** Types to name along with an unknown one (for a report; the editor suggests them while typing) */
  list?: string[];
}

// ---------------------------------------------------------------------------------------------
// Tags

/** HTML and SVG elements: everything else is either a component or a typo. */
const HTML_TAGS = new Set((
  'a abbr address area article aside audio b base bdi bdo blockquote body br button canvas caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd label legend li link main map mark menu meta meter nav noscript object ol optgroup option output p param picture pre progress q rp rt ruby s samp script search section select slot small source span strong style sub summary sup table tbody td template textarea tfoot th thead time title tr track u ul var video wbr center font big tt strike nobr marquee '
  + 'svg g path rect circle ellipse line polyline polygon text tspan textpath defs use symbol marker lineargradient radialgradient stop clippath mask pattern filter foreignobject image desc animate animatemotion animatetransform set fegaussianblur feoffset feblend fecolormatrix femerge femergenode feflood fecomposite '
  + 'math mi mn mo ms mrow msup msub mfrac msqrt '
  + 'part '   // <part> in diagrams, part of the format
  + 'column'  // <column> in <columns>, part of the format
).split(/\s+/).filter(Boolean));

const GLOBAL_ATTRS = new Set(['id', 'class', 'style', 'title', 'hidden', 'lang', 'dir', 'slot', 'tabindex', 'role']);
const isGlobalAttr = (a: string) => GLOBAL_ATTRS.has(a) || a.startsWith('data-') || a.startsWith('aria-');
/** Components without content whose closing tag may be missing (as in core/scan.ts). */
const OPTIONAL_CLOSE = new Set(['code-file']);

/** Replace code, inline code and front matter with spaces (lines and positions stay the same). */
export function maskCode(text: string): string {
  const chars = text.split('');
  const blank = (from: number, to: number) => { for (let i = from; i < to; i++) if (chars[i] !== '\n') chars[i] = ' '; };
  // Front matter (YAML): description: "… <name> …" is text, not a tag
  const fm = /^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/.exec(text);
  if (fm) blank(0, fm[0].length);
  for (const f of findFences(text)) blank(f.from, f.to);
  // `inline code` within a line, backtick runs of equal length open and close
  for (const m of chars.join('').matchAll(/(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/g)) blank(m.index!, m.index! + m[0].length);
  return chars.join('');
}

/** Is `value` another spelling of an allowed value (format keyword alias, e.g. `ja` for `yes`)? */
function sameKeyword(value: string, allowed: string[]): boolean {
  return (Object.keys(KEYWORDS) as KeywordGroupName[]).some((g) => {
    const c = canonicalKeyword(g, value);
    return c !== undefined && allowed.some((v) => canonicalKeyword(g, v) === c);
  });
}

/** Place of a problem of the shorthand in a text whose content starts at `start`. */
function place(raw: string, start: number, p: LineProblem): { from: number; to: number } {
  let at = 0;
  for (let i = 0; i < p.line; i++) {
    const nl = raw.indexOf('\n', at);
    if (nl < 0) break;
    at = nl + 1;
  }
  const nl = raw.indexOf('\n', at);
  const line = raw.slice(at, nl < 0 ? raw.length : nl);
  const [from, to] = p.span ?? [line.length - line.trimStart().length, line.trimEnd().length];
  return from < to ? { from: start + at + from, to: start + at + to } : { from: start + at, to: start + at };
}

/** Problems in the content of a component, as positions from `start` on (0: `raw` is the whole text). */
export function contentProblems(raw: string, attrs: Record<string, string>, type: TagRules, table: TagTable, start = 0): Problem[] {
  const out: Problem[] = (type.validate?.(raw, attrs) ?? []).map((p) => {
    const at = place(raw, start, p);
    return {
      ...at, severity: p.severity ?? 'error', code: 'syntax', message: p.message, tag: type.alias,
      ...(p.fix !== undefined && at.from < at.to ? { fix: { label: p.fix, changes: [{ ...at, insert: p.fix }] } } : {}),
    };
  });
  if (type.htmlContent) for (const p of tagProblems(raw, table)) out.push(start ? shifted(p, start) : p);
  return out;
}

/** The same problem in a text in which everything stands `by` characters later. */
export function shifted(p: Problem, by: number): Problem {
  const move = <T extends { from: number; to: number }>(x: T): T => ({ ...x, from: x.from + by, to: x.to + by });
  return { ...move(p), ...(p.fix ? { fix: { ...p.fix, changes: p.fix.changes.map(move) } } : {}), ...(p.block ? { block: move(p.block) } : {}) };
}

/** Problems of all component tags in a page, a .viz file or the HTML content of a component. */
export function tagProblems(text: string, table: TagTable): Problem[] {
  const out: Problem[] = [];
  const masked = maskCode(text);
  const isCandidate = (name: string) => !!table.type(name) || !HTML_TAGS.has(name.toLowerCase());
  const visit = (from: number, to: number) => {
    for (const el of findElements(masked, isCandidate, from, to)) out.push(...elementProblems(el));
  };

  const elementProblems = (el: TagMatch): Problem[] => {
    const tag = el.name.toLowerCase();
    const type = table.type(tag);
    /** The opening tag without what follows the name */
    const head = { from: el.outerStart, to: el.outerStart + 1 + el.name.length };
    const closed = el.selfClosing || !!findClose(masked, el.name, el.innerStart);
    const block = { from: el.outerStart, to: closed ? el.outerEnd : el.innerStart };
    if (!type) {
      const why = table.missing?.(tag.replace(/^sd-/, ''));
      if (why) return [{ ...head, block, severity: 'error', ...why }];
      const near = closest(tag, table.names());
      const known = !table.list ? '' : table.list.length ? t('content.unknownComponentKnown', { names: [...table.list].sort().join(', ') }) : t('content.unknownComponentNone');
      const changes = [{ from: head.from + 1, to: head.to, insert: near ?? '' }];
      if (closed && !el.selfClosing) changes.push({ from: el.innerEnd + 2, to: el.innerEnd + 2 + el.name.length, insert: near ?? '' });
      return [{
        ...head, block, severity: 'error', code: 'unknown-component', message: t('content.unknownComponent', { tag: el.name, known }),
        ...(near ? { suggestion: `<${near}>`, fix: { label: `<${near}>`, changes } } : {}),
      }];
    }
    // Closing tag missing: the scanner then takes the rest of the file as content
    if (!closed && !OPTIONAL_CLOSE.has(type.alias)) {
      return [{ ...head, block, severity: 'error', code: 'unclosed-component', message: t('content.unclosedComponent', { tag: el.name }) }];
    }
    const found: Problem[] = [];
    const known = type.attributes ?? {};
    const spans = attrSpans(text, el);
    el.attrs.forEach((a, i) => {
      const s = spans[i], spec = known[a.name];
      if (!spec) {
        if (isGlobalAttr(a.name)) return;
        const names = Object.keys(known), near = closest(a.name, names);
        found.push({
          from: s.from, to: s.from + a.name.length, severity: 'error', code: 'unknown-attribute',
          message: t('content.unknownAttribute', { tag: type.alias, name: a.name, options: names.length ? t('content.attributeOptions', { values: names.join(', ') }) : t('content.noAttributes') }),
          ...(near ? { suggestion: near, fix: { label: near, changes: [{ from: s.from, to: s.from + a.name.length, insert: near }] } } : {}),
        });
      } else if (spec.type === 'enum' && spec.values?.length && !spec.values.includes(a.value) && !sameKeyword(a.value, spec.values)) {
        const near = closest(a.value, spec.values);
        found.push({
          from: s.from, to: s.to, severity: 'error', code: 'attribute-value',
          message: t('content.attributeValue', { name: a.name, tag: type.alias, value: a.value, values: spec.values.join(', ') }),
          ...(near ? { suggestion: near, fix: { label: near, changes: [{ from: s.valueFrom, to: s.valueTo, insert: near }] } } : {}),
        });
      } else if (spec.type === 'number' && a.value.trim() !== '' && !Number.isFinite(Number(a.value.replace(',', '.')))) {
        found.push({ from: s.from, to: s.to, severity: 'warning', code: 'attribute-value', message: t('content.attributeNotNumber', { name: a.name, tag: type.alias, value: a.value }) });
      }
    });
    if (!el.selfClosing) {
      const attrs = Object.fromEntries(el.attrs.map((a) => [a.name, a.value]));
      // Without HTML inside: that is visited here, where code around it is already masked
      for (const p of contentProblems(text.slice(el.innerStart, el.innerEnd), attrs, { ...type, htmlContent: false }, table, el.innerStart)) {
        // About the component as a whole (an attribute is missing, the content is empty): at its tag
        found.push(p.from < p.to ? p : { ...p, ...head });
      }
      if (type.htmlContent) visit(el.innerStart, el.innerEnd);
    }
    return found.map((p) => ({ ...p, block }));
  };

  visit(0, text.length);
  return out.sort((a, b) => a.from - b.from);
}

// ---------------------------------------------------------------------------------------------
// Front matter and Mermaid

/** The front matter of a page is no readable YAML. */
export function frontmatterProblems(text: string): Problem[] {
  const { error, at, range } = readFrontmatter(text);
  if (!error || !range) return [];
  const pos = at ?? range.bodyFrom;
  const from = text.lastIndexOf('\n', pos - 1) + 1, nl = text.indexOf('\n', pos);
  return [{ from, to: nl < 0 ? text.length : nl, severity: 'warning', code: 'frontmatter-yaml', message: t('content.frontmatterYaml', { error }), block: { from: range.from, to: range.to } }];
}

/** What Mermaid says about a block it cannot read (`e`: what its parser threw), as a place in the code of the block. */
export function mermaidProblem(e: unknown, code: string): Problem {
  const x = e as { code?: string; offset?: number; length?: number; shortMessage?: string; message?: string };
  const problem = (from: number, to: number, message: string): Problem => ({ from, to, severity: 'warning', code: 'mermaid', message });
  if (x.code === 'UNSUPPORTED_DIAGRAM') {
    const type = mermaidType(code), from = Math.max(0, code.indexOf(type));
    return problem(from, from + type.length, t('content.mermaidUnknown', { type }));
  }
  const at = Math.min(x.offset ?? 0, code.length);
  const lineFrom = code.lastIndexOf('\n', at - 1) + 1, nl = code.indexOf('\n', at), lineTo = nl < 0 ? code.length : nl;
  // Often it is only the character at which Mermaid stopped, or the end of the line: then mark the rest or all of the line
  const to = Math.min(lineTo, at + (x.length ?? 0));
  const line = code.slice(lineFrom, lineTo), all = lineFrom + line.length - line.trimStart().length;
  const message = t('content.mermaidSyntax', { message: (x.shortMessage || x.message || String(e)).split('\n')[0] });
  return to - at > 1 ? problem(at, to, message) : { ...problem(Math.min(all, at), lineTo, message), at };
}
