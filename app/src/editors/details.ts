// Collapsible sections (<details>) in the live preview (FORMAT.md, "Einklappbare Abschnitte").
//
// The head (<details> + <summary>…</summary>) appears as a line with arrow and summary, the line with
// </details> as a narrow end. The content in between stays normal Markdown text with all widgets
// (diagrams, code blocks, tables) and is recognizable as part of the section by a line on the left.
// Collapsed (default, except for <details open>) a single line replaces the whole section.
// If the cursor lands in the collapsed part (search, jump to a heading), the section expands by itself.
// As with code blocks the editor only remembers what one toggled oneself; the file does not change by that.
import { EditorView, Decoration, WidgetType, type DecorationSet } from '@codemirror/view';
import { StateField, StateEffect, type EditorState, type Range, type Extension } from '@codemirror/state';
import { iconEl } from '../ui/iconDom';
import { segment, type DetailsBlock } from '../core/scan';
import { isPluginTag } from '../core/registry';
import { engagement, engagedChanged, isEngaged } from './engaged';
import { isVisual, shownAsText } from './visual';
import { spaced } from './blockSpace';
import { t } from '../core/i18n';

/** All transparent <details> blocks of the text (outer before inner). */
export function detailsBlocks(text: string): DetailsBlock[] {
  const out: DetailsBlock[] = [];
  for (const s of segment(text, isPluginTag)) if (s.kind === 'html' && s.details?.role === 'open') out.push(s.details.block);
  return out;
}

/** End of the section without the last line break (for replacements over whole lines). */
function endOf(text: string, d: DetailsBlock): number {
  const e = d.closeEnd >= 0 ? d.closeEnd : text.length;
  return e > d.start && text[e - 1] === '\n' ? e - 1 : e;
}

const lineEnd = (text: string, p: number) => (p > 0 && text[p - 1] === '\n' ? p - 1 : p);

// ---------------------------------------------------------------------------------------------
// Collapse/expand: what the user toggled per section (key: start of the head line)

const setOpen = StateEffect.define<{ pos: number; open: boolean }>();

const openState = StateField.define<Map<number, boolean>>({
  create: () => new Map(),
  update(m, tr) {
    let out = m;
    if (tr.docChanged && m.size) {
      out = new Map();
      for (const [p, v] of m) out.set(tr.changes.mapPos(p), v);
    }
    for (const e of tr.effects) {
      if (!e.is(setOpen)) continue;
      if (out === m) out = new Map(m);
      out.set(e.value.pos, e.value.open);
    }
    return out;
  },
});

function isOpen(state: EditorState, d: DetailsBlock): boolean {
  return state.field(openState).get(d.start) ?? d.open;
}

/** Toggles the section whose head starts at `pos`. */
function toggle(view: EditorView, pos: number) {
  const d = detailsBlocks(view.state.doc.toString()).find((x) => x.start === pos);
  if (!d) return;
  // If the cursor is in the section that collapses, it moves before the section (otherwise it would expand again right away)
  const sel = view.state.selection.main;
  const inside = isOpen(view.state, d) && sel.head > d.start && sel.head < endOf(view.state.doc.toString(), d);
  view.dispatch({ effects: setOpen.of({ pos: d.start, open: !isOpen(view.state, d) }), selection: inside ? { anchor: d.start } : undefined });
}

/** Expands (or collapses) all sections – e.g. before searching the whole document. */
export function setAllDetails(view: EditorView, open: boolean) {
  const effects = detailsBlocks(view.state.doc.toString()).map((d) => setOpen.of({ pos: d.start, open }));
  if (effects.length) view.dispatch({ effects });
}

// ---------------------------------------------------------------------------------------------
// Widgets

const lineCount = (n: number) => t('editor.codeLines', { n });

class HeadWidget extends WidgetType {
  constructor(readonly start: number, readonly summary: string, readonly open: boolean, readonly lines: number, readonly closed: boolean) { super(); }
  eq(o: HeadWidget) {
    return o.start === this.start && o.summary === this.summary && o.open === this.open && o.lines === this.lines && o.closed === this.closed;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement('div');
    wrap.className = `cm-lp-details-head${this.open ? ' open' : ''}${this.closed ? '' : ' unclosed'}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cm-lp-details-toggle';
    btn.setAttribute('aria-expanded', String(this.open));
    btn.title = this.open ? t('editor.collapse') : t('editor.expand');
    const text = document.createElement('span');
    text.className = 'cm-lp-details-summary';
    text.textContent = this.summary || 'Details';
    btn.append(iconEl(this.open ? 'chevron-down' : 'chevron-right', 15), text);
    if (!this.open) {
      const meta = document.createElement('span');
      meta.className = 'cm-lp-details-meta';
      meta.textContent = lineCount(this.lines);
      btn.append(meta);
    }
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); });
    btn.addEventListener('click', (e) => { e.preventDefault(); toggle(view, this.start); });
    wrap.append(btn);
    if (view.state.facet(EditorView.editable)) {
      // Change the summary: cursor into the head, which then appears as raw text
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'cm-lp-details-edit';
      edit.title = t('editor.detailsEditSummary');
      edit.setAttribute('aria-label', edit.title);
      edit.append(iconEl('pencil', 13));
      edit.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const doc = view.state.doc.toString();
        const m = /<summary[^>]*>/i.exec(doc.slice(this.start, this.start + 400));
        view.focus();
        view.dispatch({ selection: { anchor: this.start + (m ? m.index + m[0].length : 1) }, scrollIntoView: true });
      });
      wrap.append(edit);
    }
    return spaced(wrap, 6, this.open ? 2 : 6);
  }
  ignoreEvent() { return true; }
}

class EndWidget extends WidgetType {
  eq() { return true; }
  toDOM() {
    const el = document.createElement('div');
    el.className = 'cm-lp-details-end';
    return spaced(el, 0, 6);
  }
  ignoreEvent() { return false; }
}
const endWidget = new EndWidget();

// ---------------------------------------------------------------------------------------------
// Decorations

const bodyLine = Decoration.line({ class: 'cm-lp-details-body' });

function detailsDecorations(state: EditorState): DecorationSet {
  const text = state.doc.toString();
  const engaged = state.facet(EditorView.editable) && isEngaged(state);
  const sel = state.selection.main;
  // As with views: a cursor exactly at the edge keeps the head
  // The visual mode shows head and end as text only after "Edit as text" (editors/visual.ts)
  const visual = isVisual(state);
  const touching = (from: number, to: number) => (visual ? shownAsText(state, from, to)
    : engaged && (sel.empty ? sel.head > from && sel.head < to : sel.from <= to && sel.to >= from));
  // Cursor anywhere in the section (also without editing, e.g. jump from the search)
  const within = (from: number, to: number) => sel.from > from && sel.to <= to;
  const out: Range<Decoration>[] = [];
  let hiddenUntil = -1;

  for (const d of detailsBlocks(text)) {
    if (d.start < hiddenUntil) continue;
    const end = endOf(text, d);
    const headTo = lineEnd(text, d.headEnd);
    const bodyFrom = d.headEnd;
    const bodyTo = d.closeStart >= 0 ? d.closeStart : text.length;
    const lines = bodyTo > bodyFrom ? state.doc.lineAt(lineEnd(text, bodyTo)).number - state.doc.lineAt(bodyFrom).number + 1 : 0;
    const open = isOpen(state, d) || within(d.start, end);

    if (!open) {
      out.push(Decoration.replace({ widget: new HeadWidget(d.start, d.summary ?? '', false, lines, d.closeStart >= 0), block: true }).range(d.start, end));
      hiddenUntil = end;
      continue;
    }
    if (!touching(d.start, headTo) && !(engaged && !visual && sel.head === headTo)) {
      out.push(Decoration.replace({ widget: new HeadWidget(d.start, d.summary ?? '', true, lines, d.closeStart >= 0), block: true }).range(d.start, headTo));
    }
    for (let p = bodyFrom; p < bodyTo;) {
      const line = state.doc.lineAt(p);
      out.push(bodyLine.range(line.from));
      p = line.to + 1;
    }
    if (d.closeStart >= 0 && !touching(d.closeStart, end) && !(engaged && !visual && sel.head === end)) {
      out.push(Decoration.replace({ widget: endWidget, block: true }).range(d.closeStart, end));
    }
  }
  return Decoration.set(out, true);
}

const detailsField = StateField.define<DecorationSet>({
  create: detailsDecorations,
  update: (deco, tr) => (tr.docChanged || tr.selection || tr.reconfigured || tr.effects.some((e) => e.is(setOpen)) || engagedChanged(tr) ? detailsDecorations(tr.state) : deco),
  provide: (f) => EditorView.decorations.from(f),
});

/** Did the transaction expand or collapse a section? */
export const detailsToggled = (tr: { effects: readonly StateEffect<unknown>[] }) => tr.effects.some((e) => e.is(setOpen));

/** Ranges that are currently collapsed (for other widgets that should not draw there). */
export function collapsedRanges(state: EditorState): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  state.field(detailsField, false)?.between(0, state.doc.length, (from, to, v) => {
    const w = (v.spec as { widget?: WidgetType }).widget;
    if (w instanceof HeadWidget && !w.open) out.push({ from, to });
  });
  return out;
}

const detailsTheme = EditorView.theme({
  // The arrow hangs into the left margin (center 14px before the text edge), the summary starts on the edge (25px: padding, arrow, gap)
  '.cm-lp-details-head': { display: 'flex', alignItems: 'center', gap: '4px', margin: '0 var(--sd-gutter) 0 calc(var(--sd-gutter) - 25px)', fontFamily: 'var(--doc-font)' },
  '.cm-lp-details-toggle': { display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '32px', maxWidth: '100%', border: '0', background: 'transparent',
    color: 'var(--doc-text)', font: '600 1em var(--doc-font)', padding: '2px 10px 2px 4px', borderRadius: 'var(--doc-radius-s)', cursor: 'pointer', textAlign: 'left' },
  '.cm-lp-details-toggle:hover': { background: 'var(--ui-hover)' },
  '.cm-lp-details-toggle svg': { flex: 'none', color: 'var(--doc-muted)' },
  '.cm-lp-details-summary': { overflow: 'hidden', textOverflow: 'ellipsis' },
  '.cm-lp-details-meta': { color: 'var(--doc-muted)', fontWeight: '400', fontSize: '.85em', whiteSpace: 'nowrap', marginLeft: '4px' },
  '.cm-lp-details-edit': { display: 'inline-grid', placeItems: 'center', width: '26px', height: '26px', border: '0', background: 'transparent', color: 'var(--doc-muted)',
    borderRadius: 'var(--doc-radius-s)', cursor: 'pointer', opacity: '0', transition: 'opacity var(--ui-fast)' },
  '.cm-lp-details-head:hover .cm-lp-details-edit, .cm-lp-details-edit:focus': { opacity: '1' },
  '.cm-lp-details-edit:hover': { background: 'var(--ui-hover)', color: 'var(--ui-text)' },
  '.cm-lp-details-head.unclosed .cm-lp-details-meta::after': { content: JSON.stringify(` · ${t('editor.detailsUnclosed')}`), color: 'var(--doc-danger)' },
  // Content: line in the left margin below the arrow; indentation and spacing of the lines stay as they are
  // (code blocks and tables have their own). A quote shows its bar next to this line; over code lines with their own
  // background the line is missing.
  '.cm-line.cm-lp-details-body:not(.cm-lp-codeblock)': { backgroundImage: 'linear-gradient(var(--doc-border), var(--doc-border))', backgroundSize: '2px 100%',
    backgroundPosition: 'calc(var(--sd-gutter) - 15px) 0', backgroundRepeat: 'no-repeat' },
  '.cm-lp-details-end': { margin: '0 var(--sd-gutter) 0 calc(var(--sd-gutter) - 15px)', width: '18px', height: '2px', background: 'var(--doc-border)' },
  '&.sd-read .cm-lp-details-edit': { display: 'none' },
});

/** Everything for <details> in the live preview (read mode too). */
export function details(): Extension {
  return [engagement(), openState, detailsField, detailsTheme];
}
