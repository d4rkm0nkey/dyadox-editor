// Markdown commands for people who do not know Markdown by heart:
// toolbar and menu at the selection. The shortcuts are in the command registry (core/commandDefs.ts).
import { iconEl } from '../ui/iconDom';
import { EditorView, showTooltip, type Tooltip } from '@codemirror/view';
import { tip } from '../core/commands';
import { wrapEdit } from './wrap';
import { EditorSelection, StateField, type EditorState, type Extension } from '@codemirror/state';
import { searchPanelOpen } from '@codemirror/search';
import { translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';
import { isVisual } from './visual';
import { editNewTable } from './tableEdit';

/** Wraps the selection in a marker (e.g. **), or removes it again. Logic: wrap.ts */
export function toggleWrap(view: EditorView, mark: string, placeholder = 'Text') {
  const { state } = view;
  const doc = state.doc.toString();
  view.dispatch(state.changeByRange((r) => {
    const e = wrapEdit(doc, r.from, r.to, mark, placeholder);
    return { changes: e.changes, range: EditorSelection.range(e.anchor, e.head) };
  }));
  view.focus();
}

function selectedLines(state: EditorState) {
  const lines = new Set<number>();
  for (const r of state.selection.ranges) {
    for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) lines.add(l);
  }
  return [...lines].map((n) => state.doc.line(n));
}

const LINE_PREFIX = /^(\s*)(#{1,6}\s+|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+|>\s?)?/;

/** Sets/removes a line prefix (list, quote, heading) for all selected lines. */
export function toggleLinePrefix(view: EditorView, kind: 'ul' | 'ol' | 'task' | 'quote' | 'h1' | 'h2' | 'h3' | 'p') {
  const lines = selectedLines(view.state);
  const prefixFor = (i: number) => ({ ul: '- ', ol: `${i + 1}. `, task: '- [ ] ', quote: '> ', h1: '# ', h2: '## ', h3: '### ', p: '' })[kind];
  const isKind = (p: string) => ({
    ul: /^[-*+]\s+(?!\[)/.test(p), ol: /^\d+[.)]\s+/.test(p), task: /^[-*+]\s+\[/.test(p), quote: /^>/.test(p),
    h1: /^#\s/.test(p), h2: /^##\s/.test(p), h3: /^###\s/.test(p), p: false,
  })[kind];
  const all = lines.every((l) => isKind((LINE_PREFIX.exec(l.text)![2] ?? '')));
  const changes = lines.map((l, i) => {
    const m = LINE_PREFIX.exec(l.text)!;
    const from = l.from + m[1].length;
    const to = from + (m[2]?.length ?? 0);
    return { from, to, insert: all ? '' : prefixFor(i) };
  });
  view.dispatch({ changes });
  view.focus();
}

/** Inserts a block on its own lines (with blank lines before/after). */
export function insertBlock(view: EditorView, text: string, selectInside?: string) {
  const { state } = view;
  const pos = state.selection.main.head;
  const line = state.doc.lineAt(pos);
  const at = line.text.trim() ? line.to : line.from;
  const prev = at > 0 ? state.sliceDoc(Math.max(0, at - 2), at) : '\n\n';
  const before = at === 0 ? '' : prev.endsWith('\n\n') ? '' : prev.endsWith('\n') ? '\n' : '\n\n';
  const insert = `${before}${text}\n`;
  let anchor = at + insert.length;
  let head = anchor;
  if (selectInside) {
    const i = insert.indexOf(selectInside);
    if (i >= 0) { anchor = at + i; head = anchor + selectInside.length; }
  }
  view.dispatch({ changes: { from: at, insert }, selection: EditorSelection.range(anchor, head), scrollIntoView: true });
  view.focus();
}

export function insertLink(view: EditorView) {
  const { state } = view;
  const r = state.selection.main;
  // Placeholder text goes into the document: document language, not UI language
  const linkText = translate(docLang(), 'editor.docLinkText');
  const text = state.sliceDoc(r.from, r.to) || linkText;
  const isUrl = /^https?:\/\//.test(text);
  const insert = isUrl ? `[${linkText}](${text})` : `[${text}](https://)`;
  const selFrom = isUrl ? r.from + 1 : r.from + text.length + 3;
  const selTo = isUrl ? r.from + 1 + linkText.length : selFrom + 8;
  view.dispatch({ changes: { from: r.from, to: r.to, insert }, selection: EditorSelection.range(selFrom, selTo) });
  view.focus();
}

/** Table template in the document language (it is written into the user's page). */
export function tableTemplate(lang = docLang()): string {
  const col = (n: number) => translate(lang, 'editor.docTableColumn', { n });
  const cell = translate(lang, 'editor.docTableCell');
  return `| ${col(1)} | ${col(2)} | ${col(3)} |
|---|---|---|
| ${cell} | ${cell} | ${cell} |
| ${cell} | ${cell} | ${cell} |`;
}

export function insertTable(view: EditorView) {
  insertBlock(view, tableTemplate(), translate(docLang(), 'editor.docTableColumn', { n: 1 }));
  // The visual mode shows no source: the new table opens at its first cell
  if (isVisual(view.state)) editNewTable(view);
}
export function insertRule(view: EditorView) { insertBlock(view, '---'); }
export function insertCodeBlock(view: EditorView) {
  const r = view.state.selection.main;
  const sel = view.state.sliceDoc(r.from, r.to);
  if (sel.includes('\n') || !sel) insertBlock(view, '```\n' + (sel || 'Code') + '\n```', sel ? undefined : 'Code');
  else toggleWrap(view, '`', 'Code');
}

// ---------------------------------------------------------------------------------------------
// Menu at the selection

function selectionMenu(state: EditorState): readonly Tooltip[] {
  const r = state.selection.main;
  // With the find bar open the selection is the current hit, not text to format
  if (r.empty || state.selection.ranges.length > 1 || !state.facet(EditorView.editable) || searchPanelOpen(state)) return [];
  return [{
    pos: r.from,
    above: true,
    strictSide: false,
    arrow: false,
    create: (view) => {
      const dom = document.createElement('div');
      dom.className = 'cm-sd-bubble';
      const btn = (icon: string, title: string, run: () => void) => {
        const b = document.createElement('button');
        b.append(iconEl(icon, 16));
        b.title = title;
        b.setAttribute('aria-label', title);
        b.onmousedown = (e) => { e.preventDefault(); run(); };
        dom.appendChild(b);
      };
      btn('bold', tip('md.bold'), () => toggleWrap(view, '**'));
      btn('italic', tip('md.italic'), () => toggleWrap(view, '*'));
      btn('strike', tip('md.strike'), () => toggleWrap(view, '~~'));
      btn('code', tip('md.code'), () => toggleWrap(view, '`', 'Code'));
      btn('link', tip('md.link'), () => insertLink(view));
      const sep = document.createElement('span'); sep.className = 'sep'; dom.appendChild(sep);
      btn('h1', tip('md.h1'), () => toggleLinePrefix(view, 'h1'));
      btn('h2', tip('md.h2'), () => toggleLinePrefix(view, 'h2'));
      btn('list', tip('md.ul'), () => toggleLinePrefix(view, 'ul'));
      btn('list-ordered', tip('md.ol'), () => toggleLinePrefix(view, 'ol'));
      btn('quote', tip('md.quote'), () => toggleLinePrefix(view, 'quote'));
      return {
        dom,
        mount() {
          // Make the frame of the CodeMirror tooltip invisible, only show the menu
          const wrap = dom.parentElement as HTMLElement | null;
          if (wrap) Object.assign(wrap.style, { background: 'transparent', border: 'none', boxShadow: 'none' });
        },
      };
    },
  }];
}

const bubbleField = StateField.define<readonly Tooltip[]>({
  create: selectionMenu,
  update: (tips, tr) => (tr.docChanged || tr.selection || tr.reconfigured || searchPanelOpen(tr.state) !== searchPanelOpen(tr.startState) ? selectionMenu(tr.state) : tips),
  provide: (f) => showTooltip.computeN([f], (s) => s.field(f)),
});

const bubbleTheme = EditorView.theme({
  '& .cm-sd-bubble': { display: 'flex', gap: '1px', alignItems: 'center', background: 'var(--ui-raised)', borderRadius: 'var(--ui-r-l)', padding: '4px',
    boxShadow: 'var(--ui-shadow-2)', marginBottom: '8px', animation: 'sd-pop-up var(--ui-dur-base) var(--ui-ease-snap)', transformOrigin: 'bottom' },
  '& .cm-sd-bubble button': { border: '0', background: 'transparent', color: 'var(--ui-muted)', width: '28px', height: '28px', borderRadius: 'var(--ui-r-s)',
    cursor: 'pointer', display: 'grid', placeItems: 'center', padding: '0', transition: 'background var(--ui-fast), color var(--ui-fast)' },
  '& .cm-sd-bubble button:hover': { background: 'var(--ui-hover)', color: 'var(--ui-text)' },
  '& .cm-sd-bubble .sep': { width: '1px', height: '18px', background: 'var(--ui-border-strong)', margin: '0 3px' },
});

export function markdownCommands(): Extension {
  return [
    bubbleField,
    bubbleTheme,
  ];
}
