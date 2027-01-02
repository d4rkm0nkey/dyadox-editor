// Code blocks in the live preview and in read mode:
// - Header line as a widget (language or title="…", line count, copy, collapse) as long as the
//   cursor is not inside the block; then the fences appear as raw text.
// - Collapsing from 16 lines on (or via `collapse` / `collapse=false`), line numbers (`lines`),
//   marked lines (`{3-5,9}`) and diff coloring (```diff ts).
// The code itself stays normal, editable text; the highlighting per language comes from the
// Markdown parser (core/codeHighlight.ts). Line numbers are CSS (::before), they are never copied.
import { EditorView, Decoration, WidgetType, type DecorationSet } from '@codemirror/view';
import { StateField, StateEffect, type EditorState, type Range, type Extension } from '@codemirror/state';
import { iconEl } from '../ui/iconDom';
import { showNotice } from '../core/commands';
import { segment } from '../core/scan';
import { isPluginTag } from '../core/registry';
import { parseInfo, findFences, fenceBody, showLineNumbers, startsCollapsed, diffKind, COLLAPSED_LINES, type Fence } from '../core/codeInfo';
import { languageFor } from '../core/codeHighlight';
import { isMermaidFence } from '../core/mermaidBlocks';
import { blockTouched } from './blockTouched';
import { engagement, engagedChanged, isEngaged } from './engaged';
import { isVisual, shownAsText } from './visual';
import { spaced } from './blockSpace';
import { t } from '../core/i18n';

/** Fenced code at the top level (not in HTML blocks or components that have their own widgets). */
export function codeFences(text: string): Fence[] {
  const out: Fence[] = [];
  for (const s of segment(text, isPluginTag)) {
    if (s.kind === 'md') out.push(...findFences(text.slice(s.start, s.end), s.start));
  }
  return out;
}

/** The code block `pos` lies in (fences included). */
export function codeBlockAt(state: EditorState, pos: number): Fence | undefined {
  return codeFences(state.doc.toString()).find((f) => pos >= f.from && pos <= f.to);
}

function copyText(text: string) {
  const done = () => showNotice(t('editor.codeCopied'));
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => showNotice(t('editor.copyNoPermission')));
  else showNotice(t('editor.copyImpossible'));
}

/** Copies the content of the code block at the cursor (without fences and line numbers). */
export function copyCodeBlock(view: EditorView, pos = view.state.selection.main.head): boolean {
  const f = codeBlockAt(view.state, pos);
  if (!f) return false;
  copyText(fenceBody(view.state.doc.toString(), f));
  return true;
}

// ---------------------------------------------------------------------------------------------
// Collapse/expand: what the user toggled per block (key: start of the block)

const setFold = StateEffect.define<{ pos: number; open: boolean }>();

const foldState = StateField.define<Map<number, boolean>>({
  create: () => new Map(),
  update(m, tr) {
    let out = m;
    if (tr.docChanged && m.size) {
      out = new Map();
      for (const [p, v] of m) out.set(tr.changes.mapPos(p), v);
    }
    for (const e of tr.effects) {
      if (!e.is(setFold)) continue;
      if (out === m) out = new Map(m);
      out.set(e.value.pos, e.value.open);
    }
    return out;
  },
});

function isCollapsed(state: EditorState, f: Fence): boolean {
  const own = state.field(foldState).get(f.from);
  return own !== undefined ? !own : startsCollapsed(parseInfo(f.info), f.lineStarts.length);
}

/** Toggles the block at `pos`. */
function toggleFold(view: EditorView, pos: number) {
  const f = codeBlockAt(view.state, pos);
  if (!f) return;
  view.dispatch({ effects: setFold.of({ pos: f.from, open: isCollapsed(view.state, f) }) });
}

// ---------------------------------------------------------------------------------------------
// Widgets

function button(icon: string, title: string, text = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.replaceChildren(iconEl(icon, 14));
  if (text) b.append(text);
  b.title = title;
  b.setAttribute('aria-label', title);
  return b;
}

const lineCount = (n: number) => t('editor.codeLines', { n });

class HeaderWidget extends WidgetType {
  constructor(readonly label: string, readonly lines: number, readonly foldable: boolean, readonly collapsed: boolean, readonly hasTitle: boolean) { super(); }
  eq(o: HeaderWidget) {
    return o.label === this.label && o.lines === this.lines && o.foldable === this.foldable && o.collapsed === this.collapsed && o.hasTitle === this.hasTitle;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-codehead';
    const name = document.createElement('span');
    name.className = 'cm-lp-codename';
    name.replaceChildren(iconEl(this.hasTitle ? 'file-code' : 'code', 14), this.label);
    const meta = document.createElement('span');
    meta.className = 'cm-lp-codemeta';
    meta.textContent = lineCount(this.lines);
    // Click on the header line: show raw text (cursor into the first code line)
    wrap.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement).closest('button') || !view.state.facet(EditorView.editable)) return;
      e.preventDefault();
      const line = view.state.doc.lineAt(view.posAtDOM(wrap));
      const next = line.number < view.state.doc.lines ? view.state.doc.line(line.number + 1) : line;
      view.focus();
      view.dispatch({ selection: { anchor: next.from } });
    });
    if (view.state.facet(EditorView.editable)) wrap.title = t('editor.clickToEdit');
    const copy = button('copy', t('editor.codeCopy'));
    copy.onclick = (e) => { e.preventDefault(); copyCodeBlock(view, view.posAtDOM(wrap)); };
    wrap.append(name, meta);
    const tools = document.createElement('span');
    tools.className = 'cm-lp-codetools';
    tools.append(copy);
    if (this.foldable) {
      const fold = button(this.collapsed ? 'chevron-down' : 'chevron-up', this.collapsed ? t('editor.codeShowAll') : t('editor.collapse'), this.collapsed ? t('editor.expand') : t('editor.collapse'));
      fold.classList.add('with-text');
      fold.onclick = (e) => { e.preventDefault(); toggleFold(view, view.posAtDOM(wrap)); };
      tools.append(fold);
    }
    wrap.append(tools);
    return spaced(wrap, 6, 0);
  }
  ignoreEvent() { return true; }
}

class FoldWidget extends WidgetType {
  constructor(readonly hidden: number) { super(); }
  eq(o: FoldWidget) { return o.hidden === this.hidden; }
  toDOM(view: EditorView) {
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-codefold';
    const b = button('chevron-down', t('editor.codeShowAll'), t('editor.codeShowMore', { n: this.hidden }));
    b.onclick = (e) => { e.preventDefault(); toggleFold(view, view.posAtDOM(wrap)); };
    wrap.append(b);
    return spaced(wrap, 0, 6);
  }
  ignoreEvent() { return true; }
}

// ---------------------------------------------------------------------------------------------
// Decorations

function codeDecorations(state: EditorState): DecorationSet {
  const text = state.doc.toString();
  // Only once the user has used the cursor (editors/engaged.ts): a block at the very start stays rendered on opening
  const editable = state.facet(EditorView.editable) && isEngaged(state);
  const sel = state.selection.main;
  // Cursor in the block (also at the very start or end, otherwise one types invisibly into the fence) or a
  // touching selection shows the raw text. In read mode the header line always stays.
  const visual = isVisual(state);
  const touching = (from: number, to: number) => (visual ? shownAsText(state, from, to)
    : editable && (sel.empty ? sel.head >= from && sel.head <= to : sel.from <= to && sel.to >= from));
  const out: Range<Decoration>[] = [];

  for (const f of codeFences(text)) {
    // Drawn as a diagram by the live preview
    if (isMermaidFence(text, f) && !blockTouched(state, f.from, f.to)) continue;
    const info = parseInfo(f.info);
    const n = f.lineStarts.length;
    const raw = f.closeFrom < 0 || touching(f.from, f.to);
    const numbers = showLineNumbers(info, n);
    const marks = new Set(info.marks);
    const width = `${String(n).length}ch`;
    const collapsed = !raw && isCollapsed(state, f);
    const visible = collapsed ? COLLAPSED_LINES : n;

    if (raw) {
      out.push(Decoration.line({ class: 'cm-lp-codeblock cm-lp-codefence cm-lp-codeopen' }).range(f.from));
    } else {
      const desc = languageFor(info);
      const langName = desc?.name ?? info.lang;
      const label = info.title ?? (info.diff && info.lang !== 'diff' ? `diff · ${langName}` : langName || 'Code');
      const foldable = startsCollapsed({ ...info, collapse: true }, n);
      out.push(Decoration.replace({ widget: new HeaderWidget(label, n, foldable, collapsed, !!info.title), block: true }).range(f.from, f.openEnd));
    }

    for (let i = 0; i < visible; i++) {
      const at = f.lineStarts[i];
      const lineText = state.doc.lineAt(at).text;
      const cls = ['cm-lp-codeblock'];
      if (marks.has(i + 1)) cls.push('cm-lp-code-mark');
      const d = info.diff ? diffKind(lineText.trimStart()) : null;
      if (d) cls.push(`cm-lp-code-${d}`);
      if (numbers) {
        cls.push('cm-lp-ln');
        out.push(Decoration.line({ class: cls.join(' '), attributes: { 'data-ln': String(i + 1), style: `--ln-w: ${width}` } }).range(at));
      } else {
        out.push(Decoration.line({ class: cls.join(' ') }).range(at));
      }
    }

    if (collapsed) {
      out.push(Decoration.replace({ widget: new FoldWidget(n - visible), block: true }).range(f.lineStarts[visible], f.to));
    } else if (f.closeFrom >= 0) {
      // The closing fence line shrinks to the bottom padding (a line decoration, so the height map stays right)
      // and only opens when the cursor or selection reaches it: a click into the code does not shift anything
      const open = touching(f.closeFrom, f.to);
      out.push(Decoration.line({ class: `cm-lp-codeblock cm-lp-codeclose ${open ? 'cm-lp-codefence' : 'cm-lp-codeshut'}` }).range(f.closeFrom));
    }
  }
  return Decoration.set(out, true);
}

// ---------------------------------------------------------------------------------------------
// Making the selection visible
//
// drawSelection() paints the selection into a layer BEHIND the text. Code lines and inline code
// have an opaque background (--doc-surface) and hide it: one selects but sees
// nothing. Therefore the selection additionally gets a mark decoration above the text; fully
// selected lines (empty ones too) are tinted as a whole. Outside of code it stays invisible
// (see theme), there the normal layer shows the selection.

const selMark = Decoration.mark({ class: 'cm-lp-sel' });
const selLine = Decoration.line({ class: 'cm-lp-selline' });

function selectionDecorations(state: EditorState): DecorationSet {
  const out: Range<Decoration>[] = [];
  for (const r of state.selection.ranges) {
    if (r.empty) continue;
    out.push(selMark.range(r.from, r.to));
    for (let line = state.doc.lineAt(r.from); ; line = state.doc.line(line.number + 1)) {
      if (line.from >= r.from && line.to < r.to) out.push(selLine.range(line.from));
      if (line.to >= r.to || line.number === state.doc.lines) break;
    }
  }
  return Decoration.set(out, true);
}

const selectionField = StateField.define<DecorationSet>({
  create: selectionDecorations,
  update: (deco, tr) => (tr.docChanged || tr.selection ? selectionDecorations(tr.state) : deco),
  provide: (f) => EditorView.decorations.from(f),
});

const codeField = StateField.define<DecorationSet>({
  create: codeDecorations,
  update: (deco, tr) => (tr.docChanged || tr.selection || tr.reconfigured || tr.effects.some((e) => e.is(setFold)) || engagedChanged(tr) ? codeDecorations(tr.state) : deco),
  provide: (f) => EditorView.decorations.from(f),
});

export const codeBlockTheme = EditorView.theme({
  '.cm-line.cm-lp-codeblock': { fontFamily: 'var(--doc-font-mono)', fontSize: '.86em', background: 'var(--doc-surface)', margin: '0 var(--sd-gutter)', padding: '0 12px' },
  '.cm-line.cm-lp-codefence': { color: 'var(--doc-muted)' },
  // On click the fence line replaces the header line and is just as high (6 px space + 31 px header).
  // Otherwise the code moves up on click, and when dragging the selection hits the wrong line.
  '.cm-line.cm-lp-codeopen': { boxSizing: 'border-box', minHeight: '37px', borderTop: '6px solid transparent', backgroundClip: 'padding-box !important',
    paddingTop: '4px', paddingBottom: '4px', borderRadius: 'calc(var(--doc-radius) + 6px) calc(var(--doc-radius) + 6px) 0 0' },
  '.cm-line.cm-lp-codeclose': { borderRadius: '0 0 var(--doc-radius) var(--doc-radius)' },
  '.cm-line.cm-lp-codeshut': { height: '6px', fontSize: '0', lineHeight: '0', overflow: 'hidden' },
  // Selection above the opaque background (see selectionDecorations)
  '.cm-line.cm-lp-codeblock .cm-lp-sel, .cm-lp-code .cm-lp-sel': { background: 'var(--ui-selection)' },
  '.cm-lp-sel .cm-lp-code, .cm-lp-code.cm-lp-sel': { backgroundImage: 'linear-gradient(var(--ui-selection), var(--ui-selection))' },
  '.cm-content .cm-line.cm-lp-codeblock.cm-lp-selline': { backgroundImage: 'linear-gradient(var(--ui-selection), var(--ui-selection)) !important' },
  '.cm-content .cm-line.cm-lp-codeblock.cm-lp-selline .cm-lp-sel': { background: 'none' },
  // The live preview hides the active line highlight (!important); in code the background stays
  '.cm-line.cm-lp-codeblock.cm-activeLine': { background: 'var(--doc-surface) !important' },
  '.cm-line.cm-lp-codeblock.cm-lp-code-mark': { background: 'color-mix(in srgb, var(--ui-accent) 13%, var(--doc-surface)) !important', boxShadow: 'inset 3px 0 0 var(--ui-accent)' },
  '.cm-line.cm-lp-codeblock.cm-lp-code-add': { background: 'color-mix(in srgb, var(--ui-success) 14%, var(--doc-surface)) !important' },
  '.cm-line.cm-lp-codeblock.cm-lp-code-del': { background: 'color-mix(in srgb, var(--ui-danger) 14%, var(--doc-surface)) !important' },
  // Line numbers as ::before: visible, but never in copied or selected text
  '.cm-line.cm-lp-ln': { position: 'relative', paddingLeft: 'calc(26px + var(--ln-w))' },
  '.cm-line.cm-lp-ln::before': { content: 'attr(data-ln)', position: 'absolute', left: '10px', width: 'var(--ln-w)', textAlign: 'right',
    color: 'var(--doc-muted)', opacity: '.7', userSelect: 'none', pointerEvents: 'none' },
  // Barlow sits high in its line box: 2 px more padding above than below, so the space above the name matches the one below the code
  '.cm-lp-codehead': { display: 'flex', alignItems: 'center', gap: '10px', margin: '0 var(--sd-gutter)', padding: '5px 6px 3px 12px', minHeight: '32px',
    background: 'var(--doc-surface)', borderRadius: 'var(--doc-radius) var(--doc-radius) 0 0', borderBottom: '1px solid var(--doc-border)', fontFamily: 'var(--ui-font)', fontSize: '13px',
    color: 'var(--doc-muted)', cursor: 'text', whiteSpace: 'nowrap' },
  '.cm-lp-codename': { display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--doc-text)', fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis' },
  '.cm-lp-codemeta': { color: 'var(--doc-muted)' },
  '.cm-lp-codetools': { marginLeft: 'auto', display: 'inline-flex', gap: '2px', opacity: '.55', transition: 'opacity var(--ui-fast)' },
  '.cm-lp-codehead:hover .cm-lp-codetools, .cm-lp-codetools:focus-within': { opacity: '1' },
  '.cm-lp-codehead button, .cm-lp-codefold button': { display: 'inline-flex', alignItems: 'center', gap: '5px', height: '24px', minWidth: '24px', justifyContent: 'center',
    border: '0', background: 'transparent', color: 'var(--doc-muted)', borderRadius: 'var(--doc-radius-s)', padding: '0 5px', cursor: 'pointer', font: '600 12px var(--ui-font)' },
  '.cm-lp-codehead button.with-text': { padding: '0 8px' },
  '.cm-lp-codehead button:hover, .cm-lp-codefold button:hover': { background: 'var(--ui-hover)', color: 'var(--ui-text)' },
  '.cm-lp-codefold': { margin: '0 var(--sd-gutter)', padding: '2px 8px 4px', background: 'linear-gradient(to bottom, var(--doc-surface), var(--doc-surface))',
    borderRadius: '0 0 var(--doc-radius) var(--doc-radius)', borderTop: '1px dashed var(--doc-border)', fontFamily: 'var(--ui-font)' },
});

/** Everything for code blocks in the live preview (read mode too). */
export function codeBlocks(): Extension {
  return [engagement(), foldState, codeField, selectionField, codeBlockTheme];
}
