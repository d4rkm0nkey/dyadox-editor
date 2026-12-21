// Basic CodeMirror setup for all text editors of the app.
import { EditorView, keymap, type Command, type KeyBinding, highlightActiveLine, drawSelection, placeholder as ph } from '@codemirror/view';
import { EditorState, Compartment, Prec, type ChangeSet, type Extension } from '@codemirror/state';
import { acceptCompletion } from '@codemirror/autocomplete';
import { watch } from 'vue';
import { vimSettings } from '../core/commands';
import { vimExtension, vimLoaded } from './vim';
import { lineNumbersFor, type NumbersKind } from './lineNumbers';
import { getSetting } from '../core/settings';
import { defaultKeymap, indentWithTab, indentMore, indentLess } from '@codemirror/commands';
import { syntaxHighlighting, syntaxTree, HighlightStyle, indentOnInput, bracketMatching } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import type { SyntaxNode } from '@lezer/common';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { javascript } from '@codemirror/lang-javascript';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { htmlBlocks } from './htmlBlocks';
import { yaml } from '@codemirror/lang-yaml';
import { codeLanguageWrap } from '../core/codeHighlight';
import { findInPage } from './find';
import { readOnly } from '../core/lock';

export const highlight = HighlightStyle.define([
  { tag: t.heading, fontWeight: '700' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.link, color: 'var(--ui-accent)' },
  { tag: t.url, color: 'var(--ui-muted)' },
  { tag: [t.keyword, t.tagName], color: 'var(--code-tag)' },
  { tag: [t.attributeName, t.propertyName], color: 'var(--code-attr)' },
  { tag: [t.string, t.attributeValue], color: 'var(--code-string)' },
  { tag: [t.comment, t.meta], color: 'var(--ui-muted)', fontStyle: 'italic' },
  { tag: [t.number, t.bool, t.atom], color: 'var(--code-number)' },
  { tag: t.monospace, fontFamily: 'var(--doc-font-mono)' },
  { tag: t.processingInstruction, color: 'var(--ui-muted)' },
  // Code in code blocks (all languages, see core/codeHighlight.ts); same colors as theme/doc.css
  { tag: [t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword, t.modifier, t.self], color: 'var(--code-tag)' },
  { tag: [t.typeName, t.className, t.namespace, t.macroName], color: 'var(--code-attr)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))], color: 'var(--ui-accent)' },
  { tag: [t.regexp, t.escape, t.special(t.string)], color: 'var(--code-string)' },
  { tag: [t.null, t.literal], color: 'var(--code-number)' },
  { tag: t.inserted, color: 'var(--ui-success)' },
  { tag: t.deleted, color: 'var(--ui-danger)' },
  { tag: t.changed, color: 'var(--ui-warn)' },
  { tag: t.invalid, color: 'var(--ui-danger)' },
]);

export const baseTheme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'var(--ui-editor-bg)', color: 'var(--ui-text)' },
  // No ligatures: in code "->" should look the way it was typed
  '.cm-scroller': { fontFamily: 'var(--doc-font-mono)', lineHeight: '1.6', fontVariantLigatures: 'none' },
  '.cm-content': { caretColor: 'var(--ui-accent)', padding: '10px 0' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--ui-muted)', border: 'none' },
  '.cm-activeLine': { backgroundColor: 'var(--ui-active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--ui-text)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'var(--ui-selection) !important' },
  '.cm-cursor': { borderLeftColor: 'var(--ui-accent)' },
  // Autocompletion in app colors (otherwise light text on light background in dark mode)
  '.cm-tooltip.cm-tooltip-autocomplete, .cm-tooltip.cm-completionInfo': {
    backgroundColor: 'var(--ui-raised)', color: 'var(--ui-text)', border: 'none',
    borderRadius: 'var(--ui-r-l)', boxShadow: 'var(--ui-shadow-2)', overflow: 'hidden', padding: '4px',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--ui-font)', fontSize: '13px', maxHeight: '18em' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '4px 8px !important', color: 'var(--ui-text)', borderRadius: 'var(--ui-r-s)' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--ui-well)', color: 'var(--ui-text)' },
  '.cm-completionDetail': { color: 'var(--ui-muted)', marginLeft: '8px' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected] .cm-completionDetail': { color: 'var(--ui-muted)' },
  '.cm-completionMatchedText': { textDecoration: 'none', fontWeight: '700', color: 'var(--ui-accent)' },
  'li[aria-selected] .cm-completionMatchedText': { color: 'var(--ui-accent)' },
  '.cm-completionInfo': { padding: '6px 10px', whiteSpace: 'pre-wrap', fontSize: '13px', maxWidth: '420px' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > completion-section': {
    display: 'block', border: 'none', opacity: '1', padding: '10px 8px 4px', fontSize: '12px', fontWeight: '600',
    textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--ui-muted)',
  },
  // Rows with an icon (slash menu): icon tile, name, description, as in the diagram picker; about nine rows high
  '.cm-tooltip-autocomplete > ul:has(> li.sd-icon-option)': { width: '360px', maxHeight: '420px' },
  '.cm-tooltip-autocomplete > ul > li.sd-icon-option': {
    display: 'grid', gridTemplateColumns: '32px minmax(0, 1fr)', columnGap: '10px', alignItems: 'center', padding: '5px 8px !important', lineHeight: '1.35',
  },
  'li.sd-icon-option > .sd-icon-wrap': {
    gridRow: 'span 2', width: '32px', height: '32px', alignItems: 'center', justifyContent: 'center',
    borderRadius: 'var(--ui-r-m)', backgroundColor: 'var(--ui-hover)', color: 'var(--ui-muted)',
  },
  'li.sd-icon-option[aria-selected] > .sd-icon-wrap': { backgroundColor: 'var(--ui-accent)', color: 'var(--ui-on-accent)' },
  'li.sd-icon-option .cm-completionLabel': { fontWeight: '600' },
  'li.sd-icon-option .cm-completionDetail': { margin: '0', fontSize: '12px', fontStyle: 'normal', overflow: 'hidden', textOverflow: 'ellipsis' },
});

export type Lang = 'html' | 'css' | 'js' | 'md' | 'text' | 'json' | 'yaml';

export function langExt(lang: Lang): Extension {
  switch (lang) {
    case 'html': return html({ autoCloseTags: true, selfClosingTags: false });
    case 'css': return css();
    case 'js': case 'json': return javascript();
    // GFM base (strikethrough, tables, task lists, bare URLs) like markdown-it in core/render.ts;
    // fenced code with highlighting per language (parsers are loaded on demand)
    case 'md': return markdown({ base: markdownLanguage, extensions: [codeLanguageWrap, htmlBlocks] });
    case 'yaml': return yaml();
    default: return [];
  }
}

export interface CodeEditorOptions {
  parent: HTMLElement;
  doc: string;
  lang: Lang;
  /** The text changed by the person; `changes` turn the previous text into `doc`. */
  onChange?(doc: string, changes: ChangeSet): void;
  /** false: never; 'page': as the setting editor.lineNumbers says (Markdown); default: always (code) */
  lineNumbers?: false | 'page';
  placeholder?: string;
  extensions?: Extension[];
}

// Vim mode (docs/19-vim-modus.md): toggleable in all open editors
const vimMode = new Compartment();
const openViews = new Set<EditorView>();
watch([() => vimSettings.on, vimLoaded], () => {
  for (const v of openViews) v.dispatch({ effects: vimMode.reconfigure(vimExtension()) });
});

// Read only (core/lock.ts): no editor takes input; changes from outside (set) still arrive
const locked = new Compartment();
const lockExtension = () => readOnly.value !== null ? EditorState.readOnly.of(true) : [];
watch(readOnly, () => {
  for (const v of openViews) v.dispatch({ effects: locked.reconfigure(lockExtension()) });
});

// Line numbers (lineNumbers.ts): kind per editor; a page changes it with its view (MarkdownEditor.vue)
const numbers = new Compartment();
const numbersOf = new WeakMap<EditorView, NumbersKind>();
watch(() => getSetting('editor.lineNumbers'), () => {
  for (const v of openViews) v.dispatch({ effects: numbers.reconfigure(lineNumbersFor(numbersOf.get(v)!)) });
});
/** Changes which line numbers an editor shows (a page: none in read mode, those of code in text mode). */
export function setLineNumbers(view: EditorView, kind: NumbersKind) {
  if (!numbersOf.has(view) || numbersOf.get(view) === kind) return;
  numbersOf.set(view, kind);
  view.dispatch({ effects: numbers.reconfigure(lineNumbersFor(kind)) });
}

// The page column of a page in every view: --sd-page-width wide (MarkdownEditor.vue), centered, the text on the one content
// edge --sd-gutter inside it (livePreview.ts). Line numbers stand in that margin and take no room, so the text edge stays
// where it is with or without them.
const pageTheme = EditorView.theme({
  '&': { '--sd-gutter': '40px' },
  '.cm-content': { padding: '40px 0 40vh', maxWidth: 'var(--sd-page-width, 760px)', margin: '0 auto' },
  '.cm-line': { padding: '0 var(--sd-gutter)' },
  '.cm-gutters': { width: 'var(--sd-gutter)', margin: '0 calc(-1 * var(--sd-gutter)) 0 auto', justifyContent: 'flex-end', paddingRight: '10px', pointerEvents: 'none' },
  '.cm-gutters ~ .cm-content': { margin: '0 auto 0 0' },
  // Phones: a narrower edge (as in app.css; inside an @-block only descendants can be addressed), too narrow for the
  // numbers, which take their own room there
  '@media (max-width: 760px)': { '.cm-content': { '--sd-gutter': '20px' }, '.cm-gutters': { width: 'auto', marginRight: '0' } },
});

// Markdown: Tab indents only in lists and code blocks; elsewhere it returns false so the browser moves the focus.
// Vim mode keeps indenting everywhere.
const inListOrCode = (state: EditorState) => {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(state.doc.lineAt(state.selection.main.head).to, -1); n; n = n.parent) {
    if (n.name === 'ListItem' || n.name === 'FencedCode' || n.name === 'CodeBlock') return true;
  }
  return false;
};
// Column of a list item's mark (contentCol: of its content; "- [ ] x" counts as "- ").
const itemCol = (state: EditorState, item: SyntaxNode, contentCol: boolean) => {
  const mark = item.firstChild!, line = state.doc.lineAt(mark.from);
  if (!contentCol) return mark.from - line.from;
  const spaces = /^ */.exec(state.sliceDoc(mark.to, line.to))![0].length;
  return mark.to - line.from + (spaces >= 1 && spaces <= 4 ? spaces : 1);
};
// Target indentation of a list item line: Tab nests it under the preceding item at its level (CommonMark needs the
// width of that item's mark, e.g. 3 under "1. "), Shift+Tab moves it back to its parent item. null: no such item.
// `restart`: the digits of an ordered mark that starts a new sublist; only "1." may interrupt the parent's paragraph.
const listIndentTarget = (state: EditorState, line: number, deeper: boolean) => {
  const l = state.doc.line(line), mark = syntaxTree(state).resolveInner(l.from + /^\s*/.exec(l.text)![0].length, 1);
  if (mark.name !== 'ListMark' || !mark.parent) return null;
  const item = mark.parent, list = item.parent, isList = (n?: SyntaxNode | null) => /^(Bullet|Ordered)List$/.test(n?.name ?? '');
  let target: SyntaxNode | null | undefined;
  if (deeper) {
    target = item.prevSibling ?? list?.prevSibling;
    if (isList(target)) target = target!.lastChild;
  } else target = list?.parent;
  if (target?.name !== 'ListItem') return null;
  const digits = /^\d+/.exec(state.sliceDoc(mark.from, mark.to))?.[0];
  const restart = deeper && digits && digits !== '1' && !isList(target.lastChild) ? { from: mark.from, to: mark.from + digits.length } : null;
  return { col: itemCol(state, target, deeper), restart };
};
// Lists: every selected line moves by the shift the first line of its range needs; otherwise `fallback`.
const listIndent = (deeper: boolean, fallback: Command): Command => (view) => {
  const { state } = view, changes = [];
  for (const r of state.selection.ranges) {
    const first = state.doc.lineAt(r.from), last = state.doc.lineAt(r.to).number;
    const target = listIndentTarget(state, first.number, deeper);
    if (!target) return fallback(view);
    const delta = target.col - /^\s*/.exec(first.text)![0].length;
    for (let n = first.number; n <= last; n++) {
      const l = state.doc.line(n), ws = /^\s*/.exec(l.text)![0].length;
      if (l.length) changes.push({ from: l.from, to: l.from + ws, insert: ' '.repeat(Math.max(0, ws + delta)) });
    }
    if (target.restart) changes.push({ ...target.restart, insert: '1' });
  }
  view.dispatch(state.update({ changes, scrollIntoView: true, userEvent: deeper ? 'input.indent' : 'delete.dedent' }));
  return true;
};
const mdIndent = (cmd: Command): Command => (view) => (vimSettings.on || inListOrCode(view.state)) && cmd(view);
export const markdownTab: KeyBinding = {
  key: 'Tab', run: mdIndent(listIndent(true, indentMore)), shift: mdIndent(listIndent(false, indentLess)),
};

/** A plain code editor; `set()` applies external changes without the cursor jumping. */
export function codeEditor(o: CodeEditorOptions) {
  let silent = false;
  const kind: NumbersKind = o.lineNumbers === false ? 'none' : o.lineNumbers === 'page' ? 'page' : 'code';
  const view = new EditorView({
    parent: o.parent,
    state: EditorState.create({
      doc: o.doc,
      extensions: [
        // must come before all other key bindings
        vimMode.of(vimExtension()),
        locked.of(lockExtension()),
        numbers.of(lineNumbersFor(kind)),
        drawSelection(),
        highlightActiveLine(),
        indentOnInput(),
        bracketMatching(),
        findInPage(),
        EditorView.lineWrapping,
        // Tab accepts an open suggestion (like Enter, as in VS Code); without a suggestion list see markdownTab / indentWithTab
        Prec.high(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
        keymap.of([...defaultKeymap, o.lang === 'md' ? markdownTab : indentWithTab]),
        syntaxHighlighting(highlight),
        baseTheme,
        kind === 'page' ? pageTheme : [],
        langExt(o.lang),
        o.placeholder ? ph(o.placeholder) : [],
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !silent) o.onChange?.(u.state.doc.toString(), u.changes);
        }),
        ...(o.extensions ?? []),
      ],
    }),
  });
  openViews.add(view);
  numbersOf.set(view, kind);
  return {
    view,
    /** `changes`, if given and fitting, are applied as they are: several places changed by someone else stay apart. */
    set(doc: string, changes?: ChangeSet) {
      const cur = view.state.doc;
      const fits = changes && changes.length === cur.length && changes.newLength === doc.length;
      if (!fits && cur.toString() === doc) return;
      silent = true;
      view.dispatch({ changes: fits ? changes : minimalChange(cur.toString(), doc) });
      silent = false;
    },
    destroy() { openViews.delete(view); view.destroy(); },
  };
}

export function minimalChange(a: string, b: string) {
  let p = 0;
  const max = Math.min(a.length, b.length);
  while (p < max && a.charCodeAt(p) === b.charCodeAt(p)) p++;
  let s = 0;
  while (s < max - p && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s++;
  return { from: p, to: a.length - s, insert: b.slice(p, b.length - s) };
}
