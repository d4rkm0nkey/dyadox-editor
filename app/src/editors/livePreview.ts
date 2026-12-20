// Live preview for Markdown (like Obsidian): formatting directly in the text, Markdown characters only
// visible on the cursor line. Visualizations (plugin blocks, HTML blocks, .viz embeds)
// appear as rendered blocks; a click on "Source" shows the raw text.
import { iconEl } from '../ui/iconDom';
import { EditorView, Decoration, ViewPlugin, WidgetType, keymap, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { StateField, StateEffect, RangeSetBuilder, Prec, EditorSelection, type EditorState, type Extension } from '@codemirror/state';
import { shortcut, openPicker, showNotice } from '../core/commands';
import { vimIdleNormal } from './vim';
import { BLOCK_KEYS, blockAction, verticalKey } from './vimPolicy';
import { hasPlayer } from '../plugins/spotlight';
import { syntaxTree } from '@codemirror/language';
import { segment, findElements, readOpenTag, INLINE_TAGS } from '../core/scan';
import { sanitizedTag } from '../core/trust';
import { getCached } from '../core/store';
import { graphPlugins } from '../plugins';
import { isPluginTag, pluginFor } from '../core/registry';
import { mount, openEditor, openViz, docSheet } from '../core/render';
import { resolveLink, ext } from '../core/paths';
import { VIZ_LINE } from './enterTarget';
import { verticalTarget } from './vertical';
import { showFullscreen } from '../ui/fullscreen';
import { exportImage, FORMATS, type ImageFormat } from '../ui/exportImage';
import { codeBlocks } from './codeBlocks';
import { engagement, engagedChanged, isEngaged } from './engaged';
import { spaced } from './blockSpace';
import { findFences } from '../core/codeInfo';
import { mediaLineDeco, inlineMedia, mediaTheme } from './media';
import { TaskWidget, taskTheme } from './tasks';
import { taskBoxAfter } from '../core/tasks';
import { HeadingLinkWidget, headingLinkTheme } from './headingLink';
import { details, collapsedRanges, detailsToggled } from './details';
import { pageProperties } from './properties';
import { t } from '../core/i18n';
import { tablePads, tableRanges } from '../core/mdTable';
import { alignOnLeave, tablesIn, editableTable, tableKeys, tableTheme } from './tableEdit';

// ---------------------------------------------------------------------------------------------
// Inline formatting

const hide = Decoration.replace({});
const headingLinkMark = Decoration.widget({ widget: new HeadingLinkWidget(), side: 1 });

class BrWidget extends WidgetType {
  toDOM() { return document.createElement('br'); }
}
const brMark = Decoration.replace({ widget: new BrWidget() });
const tableLine = Decoration.line({ class: 'cm-lp-table' });

class PadWidget extends WidgetType {
  constructor(readonly text: string) { super(); }
  eq(o: PadWidget) { return o.text === this.text; }
  toDOM() {
    const s = document.createElement('span');
    s.textContent = this.text;
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
}

class BulletWidget extends WidgetType {
  toDOM() {
    const s = document.createElement('span');
    s.className = 'cm-lp-bullet';
    s.textContent = '•';
    return s;
  }
}

function activeLines(state: EditorState): Set<number> {
  const s = new Set<number>();
  for (const r of state.selection.ranges) {
    const a = state.doc.lineAt(r.from).number, b = state.doc.lineAt(r.to).number;
    for (let i = a; i <= b; i++) s.add(i);
  }
  return s;
}

function inlineDecorations(view: EditorView): DecorationSet {
  const { state } = view;
  // The cursor line shows its Markdown as soon as the editor has the focus, also untouched right after opening: the
  // cursor stands before the "#" of a heading, and typing has to land where it appears. (Untouched only keeps blocks
  // such as tables and code formatted, see engaged.ts.) The read view never shows the Markdown, even with the focus in it.
  const active = view.hasFocus && state.facet(EditorView.editable) ? activeLines(state) : new Set<number>();
  const deco: { from: number; to: number; d: Decoration }[] = [];
  const onActive = (pos: number) => active.has(state.doc.lineAt(pos).number);

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from, to,
      enter: (node) => {
        const n = node.name;
        const h = /^ATXHeading(\d)$/.exec(n);
        if (h) {
          const line = state.doc.lineAt(node.from);
          deco.push({ from: line.from, to: line.from, d: Decoration.line({ class: `cm-lp-h cm-lp-h${h[1]}`, attributes: { role: 'heading', 'aria-level': h[1] } }) });
          if (!onActive(node.from)) deco.push({ from: line.to, to: line.to, d: headingLinkMark });
          return;
        }
        if (n === 'HeaderMark') {
          if (!onActive(node.from)) {
            const after = state.doc.sliceString(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to;
            deco.push({ from: node.from, to: after, d: hide });
          }
          return;
        }
        if (n === 'StrongEmphasis') deco.push({ from: node.from, to: node.to, d: Decoration.mark({ class: 'cm-lp-strong' }) });
        if (n === 'Emphasis') deco.push({ from: node.from, to: node.to, d: Decoration.mark({ class: 'cm-lp-em' }) });
        if (n === 'Strikethrough') deco.push({ from: node.from, to: node.to, d: Decoration.mark({ class: 'cm-lp-strike' }) });
        if (n === 'InlineCode') deco.push({ from: node.from, to: node.to, d: Decoration.mark({ class: 'cm-lp-code' }) });
        if ((n === 'EmphasisMark' || n === 'CodeMark' || n === 'StrikethroughMark') && !onActive(node.from)) {
          const parent = node.node.parent?.name;
          if (parent !== 'FencedCode') deco.push({ from: node.from, to: node.to, d: hide });
        }
        if (n === 'HTMLTag') {
          const html = state.doc.sliceString(node.from, node.to);
          if (/^<br\s*\/?>$/i.test(html)) {
            if (!onActive(node.from)) deco.push({ from: node.from, to: node.to, d: brMark });
            return;
          }
          // Inline HTML (<mark>, <kbd>, <span style> …) as on the built page: the content stays editable text in an
          // element with the sanitized tag; the tags only on the cursor line. Pairs within one line, not nested.
          const open = readOpenTag(html, 0);
          const name = open?.name.toLowerCase() ?? '';
          if (!open || open.end !== html.length || open.selfClosing || !INLINE_TAGS.has(name) || ['a', 'br', 'img'].includes(name)) return;
          const line = state.doc.lineAt(node.from);
          let close = node.node.nextSibling;
          for (; close && close.from <= line.to; close = close.nextSibling) {
            if (close.name !== 'HTMLTag') continue;
            const tag = state.doc.sliceString(close.from, close.to);
            if (new RegExp(`^</${name}\\s*>$`, 'i').test(tag)) break;
            if (readOpenTag(tag, 0)?.name.toLowerCase() === name) return;
          }
          const el = close && close.to <= line.to && close.from > node.to ? sanitizedTag(html) : null;
          if (!close || !el) return;
          deco.push({ from: node.to, to: close.from, d: Decoration.mark(el) });
          if (!onActive(node.from)) {
            deco.push({ from: node.from, to: node.to, d: hide });
            deco.push({ from: close.from, to: close.to, d: hide });
          }
          return;
        }
        if (n === 'Link') {
          const urlNode = node.node.getChild('URL');
          const url = urlNode ? state.doc.sliceString(urlNode.from, urlNode.to) : '';
          deco.push({ from: node.from, to: node.to, d: Decoration.mark({ class: 'cm-lp-link', attributes: { 'data-href': url, title: t('editor.linkOpenHint') } }) });
          if (!onActive(node.from)) {
            for (const c of ['LinkMark', 'URL', 'LinkTitle']) {
              let ch = node.node.firstChild;
              while (ch) {
                if (ch.name === c) deco.push({ from: ch.from, to: ch.to, d: hide });
                ch = ch.nextSibling;
              }
            }
          }
          return false;
        }
        // Bare URL (GFM autolink) or <url>: a link as in read mode (markdown-it linkify)
        if (n === 'URL' && !['Image', 'LinkReference'].includes(node.node.parent?.name ?? '')) {
          const url = state.doc.sliceString(node.from, node.to);
          deco.push({ from: node.from, to: node.to, d: Decoration.mark({ class: 'cm-lp-link', attributes: { 'data-href': url.startsWith('www.') ? `https://${url}` : url, title: t('editor.linkOpenHint') } }) });
        }
        if (n === 'ListMark') {
          // Todo: "- [ ] " becomes a checkbox (editors/tasks.ts), on the cursor line the raw text stays
          const line = state.doc.lineAt(node.to);
          const box = taskBoxAfter(state.doc.sliceString(node.to, line.to), node.to);
          if (box) {
            if (box.checked) deco.push({ from: line.from, to: line.from, d: Decoration.line({ class: 'cm-lp-done' }) });
            if (!onActive(node.from)) {
              const end = state.doc.sliceString(box.end, box.end + 1) === ' ' ? box.end + 1 : box.end;
              deco.push({ from: node.from, to: end, d: Decoration.replace({ widget: new TaskWidget(box.checked) }) });
            }
            return;
          }
        }
        if (n === 'ListMark' && !onActive(node.from)) {
          const t = state.doc.sliceString(node.from, node.to);
          if (t === '-' || t === '*' || t === '+') deco.push({ from: node.from, to: node.to, d: Decoration.replace({ widget: new BulletWidget() }) });
        }
        if (n === 'Blockquote') {
          for (let l = state.doc.lineAt(node.from).number; l <= state.doc.lineAt(node.to).number; l++) {
            const line = state.doc.line(l);
            deco.push({ from: line.from, to: line.from, d: Decoration.line({ class: 'cm-lp-quote' }) });
          }
        }
        if (n === 'QuoteMark' && !onActive(node.from)) {
          const after = state.doc.sliceString(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to;
          deco.push({ from: node.from, to: after, d: hide });
        }
        if (n === 'FencedCode') {
          for (let l = state.doc.lineAt(node.from).number; l <= state.doc.lineAt(node.to).number; l++) {
            const line = state.doc.line(l);
            deco.push({ from: line.from, to: line.from, d: Decoration.line({ class: 'cm-lp-codeblock' }) });
          }
          return false;
        }
        if (n === 'HorizontalRule' && !onActive(node.from)) {
          deco.push({ from: node.from, to: node.from, d: Decoration.line({ class: 'cm-lp-hr' }) });
        }
        if (n === 'FrontMatter' || (n === 'Paragraph' && false)) return false;
        return undefined;
      },
    });
    // The source of a table (the one the cursor is in; the others are drawn): every character as typed in monospace,
    // the pipes lined up by padding widgets. Not by the syntax tree: while a row has a cell too many it is no table there.
    for (const t of tablesIn(state, from, to)) {
      for (let i = deco.length - 1; i >= 0; i--) if (deco[i].from >= t.from && deco[i].to <= t.to) deco.splice(i, 1);
      const lines = [];
      for (let l = state.doc.lineAt(t.from).number; l <= state.doc.lineAt(t.to).number; l++) lines.push(state.doc.line(l));
      for (const line of lines) deco.push({ from: line.from, to: line.from, d: tableLine });
      for (const p of tablePads(lines.map((l) => l.text))) {
        const at = lines[p.row].from + p.at;
        deco.push({ from: at, to: at, d: Decoration.widget({ widget: new PadWidget(p.text), side: -1 }) });
      }
    }
  }
  deco.sort((a, b) => a.from - b.from || a.to - b.to);
  const b = new RangeSetBuilder<Decoration>();
  // Line decorations first per position (RangeSetBuilder requires sorting incl. startSide)
  for (const x of deco) {
    try { b.add(x.from, x.to, x.d); } catch { /* overlapping → ignore */ }
  }
  return b.finish();
}

const inlinePlugin = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = inlineDecorations(view); }
  update(u: ViewUpdate) {
    // Also when the parser progresses in the background: after scrolling, the tree for the new
    // range is often not finished yet, otherwise visible text would stay unformatted
    if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || engagedChanged(u) || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = inlineDecorations(u.view);
  }
}, { decorations: (v) => v.decorations });

// ---------------------------------------------------------------------------------------------
// Block widgets

/** Button of the block bar: text, tooltip with shortcut and the shortcut small in the button. */
/** Button of the block bar: icon (and optionally text); the shortcut is only in the tooltip. */
function setBtn(btn: HTMLButtonElement, icon: string, text: string, title: string, key: string, keyTitle?: string) {
  btn.replaceChildren(iconEl(icon, 15));
  if (text) { btn.append(text); btn.classList.add('with-text'); }
  btn.title = key ? `${title} (${keyTitle ?? key})` : title;
  btn.setAttribute('aria-label', btn.title);
}

type BlockKind = 'plugin' | 'html' | 'viz';

/** Export per block (key: the widget element), so commands can export the selected rendering. */
const exporters = new WeakMap<HTMLElement, (format?: ImageFormat) => void>();

/**
 * Exports the rendering of a block. Without a format the SVG/PNG/JPG picker opens.
 * Returns false if `block` is not a rendering.
 */
export function exportBlock(block: HTMLElement, format?: ImageFormat): boolean {
  const run = exporters.get(block);
  run?.(format);
  return !!run;
}

class BlockWidget extends WidgetType {
  constructor(readonly kind: BlockKind, readonly text: string, readonly file: string, readonly vizPath?: string) { super(); }
  eq(o: BlockWidget) { return o.kind === this.kind && o.text === this.text && o.file === this.file; }
  toDOM(view: EditorView) {
    const wrap = document.createElement('div');
    wrap.className = `cm-lp-block cm-lp-${this.kind}`;
    const bar = document.createElement('div');
    bar.className = 'cm-lp-bar';
    const label = document.createElement('span');
    label.className = 'cm-lp-label';
    const btnEdit = document.createElement('button');
    const btnSrc = document.createElement('button');
    btnSrc.dataset.act = 'src';
    setBtn(btnSrc, 'code', '', t('editor.blockShowSource'), '→', t('editor.blockArrowWhenSelected'));
    const posOf = () => view.posAtDOM(wrap);
    btnSrc.onclick = (e) => {
      e.preventDefault();
      const p = posOf();
      view.focus();
      view.dispatch({ selection: { anchor: p + 1 }, scrollIntoView: true });
    };
    const body = document.createElement('div');
    body.className = 'cm-lp-body';

    if (this.kind === 'viz') {
      label.replaceChildren(iconEl('chart', 14), this.vizPath!.split('/').pop() ?? '');
      btnEdit.onclick = (e) => { e.preventDefault(); openViz(this.vizPath!); };
      const v = document.createElement('sd-viz');
      v.setAttribute('src', this.vizPath!);
      v.dataset.sdWide = '';
      const params = /"([^"]*)"\s*\)\s*$/.exec(this.text)?.[1];
      if (params) v.dataset.params = params;
      body.appendChild(v);
    } else if (this.kind === 'plugin') {
      const name = /^\s*<([\w-]+)/.exec(this.text)?.[1] ?? '';
      const def = pluginFor(name);
      label.replaceChildren(iconEl(def?.icon ?? 'diamond', 14), def?.title ?? name);
      btnEdit.onclick = (e) => {
        e.preventDefault();
        const p = posOf();
        const off = this.text.indexOf('<');
        openEditor({ kind: 'plugin', file: this.file, start: p + off });
      };
      // Positions are computed from the current location when rendering
      requestAnimationFrame(() => {
        const p = view.posAtDOM(wrap);
        mount(body, this.text, { file: this.file, base: p, depth: 0, editable: false });
      });
    } else {
      label.replaceChildren(iconEl('code', 14), 'HTML');
      btnEdit.onclick = btnSrc.onclick;
      const host = document.createElement('div');
      const sr = host.attachShadow({ mode: 'open' });
      sr.adoptedStyleSheets = [docSheet];
      requestAnimationFrame(() => mount(sr, this.text, { file: this.file, base: view.posAtDOM(wrap), depth: 0, editable: false }));
      body.appendChild(host);
    }
    // Title: for embeds the image text (![Title](file.viz)), otherwise the kind of rendering
    const titleOf = () => {
      const alt = this.kind === 'viz' ? /!\[([^\]]*)\]/.exec(this.text)?.[1]?.trim() : '';
      return alt || (label.textContent ?? '').trim();
    };
    const btnExport = document.createElement('button');
    btnExport.dataset.act = 'export';
    setBtn(btnExport, 'download', '', t('editor.blockExport'), shortcut('md.export'));
    const doExport = (format: ImageFormat) => {
      exportImage(body, titleOf(), format).catch((err) => showNotice((err as Error).message));
    };
    const exporter = (format?: ImageFormat) => {
      if (format) { doExport(format); return; }
      openPicker(t('editor.blockExportAs'), FORMATS.map((f) => ({
        key: f.format, label: f.label, detail: f.detail, icon: 'download', run: () => doExport(f.format),
      })));
    };
    exporters.set(wrap, exporter);
    btnExport.onclick = (e) => { e.preventDefault(); exporter(); };
    const btnFull = document.createElement('button');
    btnFull.dataset.act = 'full';
    setBtn(btnFull, 'maximize', '', t('editor.blockFullscreen'), shortcut('md.fullscreen'));
    btnFull.onclick = (e) => {
      e.preventDefault();
      const title = titleOf();
      const fluid = !hasFixedSize(this.kind === 'viz' ? (getCached(this.vizPath!) ?? '') : this.text);
      if (this.kind === 'viz') {
        showFullscreen(title, (root) => {
          const v = document.createElement('sd-viz');
          v.setAttribute('src', this.vizPath!);
          const params = /"([^"]*)"\s*\)\s*$/.exec(this.text)?.[1];
          if (params) v.dataset.params = params;
          root.appendChild(v);
        }, { fluid });
      } else {
        const base = posOf();
        showFullscreen(title, (root) => mount(root, this.text, { file: this.file, base, depth: 0, editable: false }), { fluid });
      }
    };
    btnEdit.dataset.act = 'edit';
    if (this.kind === 'html') setBtn(btnEdit, 'pencil', t('common.edit'), t('editor.blockEditRaw'), '→', t('editor.blockArrowWhenSelected'));
    else setBtn(btnEdit, 'pencil', t('common.edit'), t('editor.blockOpenEditor'), shortcut('md.enter'));
    btnEdit.classList.add('primary');
    // Vim normal mode: letter per button (badge via CSS, triggered in stopAtBlocks)
    for (const b of [btnEdit, btnSrc, btnFull, btnExport]) b.dataset.key = BLOCK_KEYS[b.dataset.act as keyof typeof BLOCK_KEYS];
    bar.append(label, btnEdit, btnSrc, btnFull, btnExport);
    // Still too wide after shrinking (GRAPH_CSS): fade at the right edge until scrolled to the end, plus "Enlarge"
    const more = document.createElement('div');
    more.className = 'cm-lp-more';
    const btnMore = document.createElement('button');
    btnMore.textContent = t('editor.blockEnlarge');
    btnMore.title = btnFull.title;
    btnMore.onclick = (e) => { e.preventDefault(); btnFull.click(); };
    more.append(btnMore);
    wrap.append(bar, body, more);
    // An embedded .viz scrolls in its own element
    const scroller = body.querySelector<HTMLElement>(':scope > sd-viz') ?? body;
    const sync = () => { more.hidden = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 1; };
    sync();
    scroller.addEventListener('scroll', sync, { passive: true });
    // The body changes size when the diagram is drawn and when the column gets wider or narrower
    const ro = new ResizeObserver(sync);
    ro.observe(scroller);
    const dom = spaced(wrap, 16, 16);
    overflowObservers.set(dom, ro);
    return dom;
  }
  destroy(dom: HTMLElement) { overflowObservers.get(dom)?.disconnect(); }
  ignoreEvent() { return true; }
}

const overflowObservers = new WeakMap<HTMLElement, ResizeObserver>();

/** Fixed size (graph, sequence): the text consists only of such components (plus <style>). */
function hasFixedSize(text: string): boolean {
  const els = findElements(text, (n) => isPluginTag(n) || n === 'style');
  const comps = els.filter((e) => e.name !== 'style');
  if (!comps.length || !comps.every((e) => graphPlugins.has(pluginFor(e.name)?.name ?? '') || pluginFor(e.name)?.alias === 'sequence')) return false;
  let rest = text;
  for (const e of [...els].reverse()) rest = rest.slice(0, e.outerStart) + rest.slice(e.outerEnd);
  return !rest.trim();
}

/** Markdown table: shown rendered, its cells editable in place (editors/tableEdit.ts). */
class TableWidget extends WidgetType {
  constructor(readonly text: string, readonly file: string) { super(); }
  eq(o: TableWidget) { return o.text === this.text && o.file === this.file; }
  toDOM(view: EditorView) {
    const box = document.createElement('div');
    box.className = 'cm-lp-tablebox';
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-tablewrap';
    wrap.title = t('editor.clickToEdit');
    const host = document.createElement('div');
    const sr = host.attachShadow({ mode: 'open' });
    sr.adoptedStyleSheets = [docSheet];
    wrap.appendChild(host);
    box.appendChild(wrap);
    requestAnimationFrame(() => {
      mount(sr, this.text, { file: this.file, base: view.posAtDOM(box), depth: 0, editable: false });
      editableTable(view, box, sr, this.text);
    });
    return spaced(box, 8, 8);
  }
  ignoreEvent() { return true; }
}

function blockDecorations(state: EditorState, file: string): DecorationSet {
  const text = state.doc.toString();
  const sel = state.selection.main;
  const b = new RangeSetBuilder<Decoration>();
  const items: { from: number; to: number; w: WidgetType; d?: Decoration }[] = [];
  // A cursor exactly at the edge of a block keeps it as a preview (keyboard: block is "selected",
  // Ctrl+Enter opens it). Only a cursor inside it or a selection touching it shows the raw text.
  // Before the first use of the cursor (editors/engaged.ts) nothing is "touched".
  const engaged = isEngaged(state);
  const touching = (from: number, to: number) => engaged && (sel.empty ? sel.head > from && sel.head < to : sel.from <= to && sel.to >= from);

  for (const s of segment(text, isPluginTag)) {
    let end = s.end;
    if (text[end - 1] === '\n') end--;
    if (s.kind === 'plugin' || s.kind === 'html') {
      if (s.kind === 'html' && /^\s*<!--/.test(text.slice(s.start, end))) continue;
      // Head and end of <details> are drawn by editors/details.ts
      if (s.kind === 'html' && s.details) continue;
      if (touching(s.start, end)) continue;
      items.push({ from: s.start, to: end, w: new BlockWidget(s.kind, text.slice(s.start, end), file) });
    } else if (s.kind === 'md') {
      for (const t of tableRanges(text, s.start, s.end)) {
        if (!touching(t.from, t.to)) items.push({ from: t.from, to: t.to, w: new TableWidget(text.slice(t.from, t.to), file) });
      }
      // .viz embeds that stand alone on a line (not in code blocks)
      const fences = findFences(text.slice(s.start, s.end), s.start);
      let pos = s.start;
      for (const line of text.slice(s.start, s.end).split('\n')) {
        const inFence = fences.some((f) => pos >= f.from && pos <= f.to);
        const m = inFence ? null : VIZ_LINE.exec(line);
        if (m) {
          const target = resolveLink(file, m[1]);
          const from = pos, to = pos + line.length;
          if (target && ext(target) === '.viz' && !touching(from, to)) items.push({ from, to, w: new BlockWidget('viz', line, file, target) });
        } else if (!inFence) {
          // Image, PDF or attachment alone on the line (editors/media.ts)
          const media = mediaLineDeco(state, line, pos, pos + line.length, file, touching(pos, pos + line.length));
          if (media) items.push(media);
        }
        pos += line.length + 1;
      }
    }
  }
  // Nothing in collapsed sections (editors/details.ts): ↑/↓ should not stop there either
  const hidden = collapsedRanges(state);
  const visible = hidden.length ? items.filter((it) => !hidden.some((h) => it.from >= h.from && it.to <= h.to)) : items;
  visible.sort((a, b2) => a.from - b2.from);
  for (const it of visible) b.add(it.from, it.to, it.d ?? Decoration.replace({ widget: it.w, block: true }));
  return b.finish();
}

/** Forces new block detection (e.g. when a diagram type is added or removed). */
export const refreshBlocks = StateEffect.define<null>();

// ---------------------------------------------------------------------------------------------
// Keyboard: ↑/↓ move exactly one line and stop at blocks.
//   CodeMirror's own motion computes with screen coordinates; large diagrams outside the
//   visible range only have an estimated height, and so the cursor jumped over many lines.
//   Therefore: only take CodeMirror's target if it lies in the current (wrapped) or the
//   directly adjacent line; otherwise set it to the adjacent line ourselves.
//   If the adjacent line is in a block → cursor to the block start (block is selected, border);
//   if the cursor is at a block → ↓ goes past the block.
//   → in the selected block shows the source, Ctrl+Enter opens the editor.

interface BlockRange { from: number; to: number; widget: boolean }

function blockRanges(deco: DecorationSet): BlockRange[] {
  const out: BlockRange[] = [];
  deco.between(0, Number.MAX_SAFE_INTEGER, (from, to, d) => {
    const w = (d.spec as { widget?: WidgetType }).widget;
    if (w) out.push({ from, to, widget: w instanceof BlockWidget });
  });
  return out;
}

function stopAtBlocks(field: StateField<DecorationSet>): Extension {
  const move = (dir: 1 | -1) => (view: EditorView) => {
    const sel = view.state.selection.main;
    if (!sel.empty) return false;
    const cm = view.moveVertically(sel, dir > 0).head;
    const t = verticalTarget(view.state.doc, sel.head, dir, blockRanges(view.state.field(field)), cm);
    if (t === null || t === cm) return false;
    view.dispatch({ selection: EditorSelection.cursor(t), scrollIntoView: true, userEvent: 'select' });
    return true;
  };
  // Vim normal mode: Vim would handle j/k (and the arrows) itself and jump over renderings.
  // Therefore before Vim: j/k stop at renderings, at a selected one e/s/f/x (Enter) trigger its buttons.
  const vimKeys = Prec.highest(EditorView.domEventHandlers({
    keydown: (e, view) => {
      if (!vimIdleNormal(view)) return false;
      const dir = verticalKey(e);
      if (dir) return move(dir)(view);
      const act = blockAction(e);
      const btn = act && activeBlockEl(view, field)?.querySelector<HTMLButtonElement>(`.cm-lp-bar button[data-act="${act}"]`);
      if (!btn) return false;
      btn.click();
      return true;
    },
  }));
  return [vimKeys, Prec.high(keymap.of([
    { key: 'ArrowDown', run: move(1) },
    { key: 'ArrowUp', run: move(-1) },
  ]))];
}

/** The selected rendering: the cursor is at its edge. */
function activeBlock(view: EditorView, field: StateField<DecorationSet>): BlockRange | undefined {
  const head = view.state.selection.main;
  if (!head.empty) return undefined;
  return blockRanges(view.state.field(field)).filter((b) => b.widget).find((b) => b.from === head.head || b.to === head.head);
}

function activeBlockEl(view: EditorView, field: StateField<DecorationSet>): HTMLElement | undefined {
  const active = activeBlock(view, field);
  if (!active) return undefined;
  return [...view.contentDOM.querySelectorAll<HTMLElement>('.cm-lp-block')].find((el) => {
    try { return view.posAtDOM(el) === active.from; } catch { return false; }
  });
}

/** The block field of each editor with a live preview, for selectedBlockEl. */
const blockFields = new WeakMap<EditorView, StateField<DecorationSet>>();

/**
 * The selected rendering, from the cursor in the editor state. Unlike the class cm-lp-active, which is set one
 * frame later, it is right at once: a key pressed right after the cursor moved acts on the right block.
 */
export function selectedBlockEl(view: EditorView): HTMLElement | null {
  const field = blockFields.get(view);
  return (field && activeBlockEl(view, field)) || null;
}

/** Marks the selected block (cursor at its edge) and shows what one can do with it. */
function activeBlockMarker(field: StateField<DecorationSet>) {
  return ViewPlugin.fromClass(class {
    constructor(view: EditorView) { blockFields.set(view, field); this.mark(view); }
    update(u: ViewUpdate) { if (u.selectionSet || u.docChanged || u.viewportChanged || u.geometryChanged) this.mark(u.view); }
    mark(view: EditorView) {
      const active = activeBlock(view, field);
      // After drawing, so the widgets are in the DOM
      requestAnimationFrame(() => {
        view.contentDOM.querySelectorAll<HTMLElement>('.cm-lp-block').forEach((el) => {
          let on = false;
          if (active) { try { on = view.posAtDOM(el) === active.from; } catch { /* no longer in the document */ } }
          el.classList.toggle('cm-lp-active', on);
          if (on) {
            el.dataset.hint = hasPlayer(el) ? t('editor.blockHintPlay', { key: shortcut('md.enter'), play: shortcut('md.play') }) : t('editor.blockHint', { key: shortcut('md.enter') });
            el.dataset.vimHint = t('editor.blockVimHint', { edit: BLOCK_KEYS.edit, src: BLOCK_KEYS.src, full: BLOCK_KEYS.full, export: BLOCK_KEYS.export });
          }
        });
      });
    }
  });
}

/**
 * Renderings draw asynchronously (diagrams, tables in the shadow root, images) and grow afterwards. CodeMirror
 * does not notice size changes in widgets by itself; its height map would stay at the placeholder. Result:
 * jumps land off target, mouse positions (hover tooltips, clicks next to the text) hit the wrong line.
 * Therefore observe every widget and have it re-measured on size changes.
 */
const widgetResize = ViewPlugin.fromClass(class {
  observer: ResizeObserver | null;
  seen = new WeakSet<Element>();
  constructor(readonly view: EditorView) {
    this.observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => view.requestMeasure());
    this.scan();
  }
  update(u: ViewUpdate) {
    if (u.docChanged || u.viewportChanged || u.transactions.length) requestAnimationFrame(() => this.scan());
  }
  scan() {
    if (!this.observer || !this.view.dom.isConnected) return;
    for (const el of this.view.contentDOM.children) {
      if (el.classList.contains('cm-line') || this.seen.has(el)) continue;
      this.seen.add(el);
      this.observer.observe(el);
    }
  }
  destroy() { this.observer?.disconnect(); }
});

function blockField(file: string) {
  return StateField.define<DecorationSet>({
    create: (s) => blockDecorations(s, file),
    update: (deco, tr) => (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(refreshBlocks)) || detailsToggled(tr) || engagedChanged(tr) ? blockDecorations(tr.state, file) : deco),
    provide: (f) => EditorView.decorations.from(f),
  });
}

// ---------------------------------------------------------------------------------------------

export const livePreviewTheme = EditorView.theme({
  // How far tables and wide renderings may stick out of the text column on each side: up to --sd-wide-width,
  // as far as the pane has room (100cqw: the editor's .host). --sd-bleed is registered as a length (app.css),
  // so it is resolved here and not again inside .cm-lp-body, which is a container of its own.
  // --sd-gutter (cm.ts) is the one content edge: text starts on it, and so does the surface of a block that has one (code, card,
  // table, diagram), with its text indented inside. The frame of a rendering that shows on hover sticks out by --sd-outdent,
  // wide renderings and tables by --sd-bleed.
  '&': { '--sd-bleed': 'clamp(0px, calc((100cqw - var(--sd-page-width)) / 2 - 24px), calc((var(--sd-wide-width, var(--sd-page-width)) - var(--sd-page-width)) / 2))',
    '--sd-outdent': '15px' },
  '.cm-content': { fontFamily: 'var(--doc-font)', fontSize: 'var(--doc-font-size)', lineHeight: '1.7' },
  // Headings have space above them: the number sits at the bottom, next to the text (lineNumbers.ts)
  '.cm-lineNumbers .cm-gutterElement.cm-gutH': { display: 'flex', alignItems: 'flex-end', justifyContent: 'flex-end' },
  '.cm-lineNumbers .cm-gutterElement.cm-gutH1': { paddingBottom: '.55em' },
  '.cm-lineNumbers .cm-gutterElement.cm-gutH2': { paddingBottom: '.2em' },
  '.cm-lineNumbers .cm-gutterElement.cm-gutH3': { paddingBottom: '.1em' },
  // No active line highlight in the live preview: the page should look like a document, not like code
  '.cm-activeLine': { backgroundColor: 'transparent !important' },
  '.cm-lp-h': { fontWeight: '650', lineHeight: '1.25' },
  '.cm-lp-h1': { fontSize: '2.1em', fontWeight: '700', paddingTop: '.2em !important', paddingBottom: '.15em !important' },
  '.cm-lp-h2': { fontSize: '1.45em', paddingTop: '1.1em !important', paddingBottom: '.1em !important' },
  '.cm-lp-h3': { fontSize: '1.15em', paddingTop: '.8em !important' },
  '.cm-lp-strong': { fontWeight: '650' },
  '.cm-lp-em': { fontStyle: 'italic' },
  '.cm-lp-strike': { textDecoration: 'line-through' },
  '.cm-lp-code': { fontFamily: 'var(--doc-font-mono)', fontSize: '.86em', background: 'var(--doc-surface)', borderRadius: 'var(--doc-radius-s)', padding: '1px 4px' },
  '.cm-lp-link': { color: 'var(--doc-primary)', textDecoration: 'underline', textDecorationThickness: '1px', textUnderlineOffset: '3px',
    textDecorationColor: 'color-mix(in srgb, var(--doc-primary) 40%, transparent)', cursor: 'pointer' },
  // A bare URL is also highlighted as `url` (muted); in a link it takes the link color
  '.cm-lp-link span': { color: 'inherit' },
  '.cm-line kbd': { fontFamily: 'var(--doc-font)', fontSize: '.82em', padding: '1px 6px', margin: '0 1px', border: '1px solid var(--doc-border)',
    borderBottomWidth: '2px', borderRadius: 'var(--doc-radius-s)', background: 'var(--doc-surface)', whiteSpace: 'nowrap' },
  '.cm-lp-done': { color: 'var(--doc-muted)' },
  '.cm-lp-bullet': { color: 'var(--doc-muted)', padding: '0 4px 0 2px' },
  // The bar stands on the text edge, not on the line's left side (a pseudo-element, so the line of a details body stays)
  '.cm-lp-quote': { position: 'relative', color: 'var(--doc-muted)', paddingLeft: 'calc(var(--sd-gutter) + 16px) !important' },
  '.cm-lp-quote::before': { content: '""', position: 'absolute', inset: '0 auto 0 var(--sd-gutter)', width: '2px', background: 'var(--doc-border)' },
  '.cm-lp-codeblock': { fontFamily: 'var(--doc-font-mono)', fontSize: '.86em', background: 'var(--doc-surface)' },
  // No wrapping: a wrapped row would break the lined-up pipes; a wider table sticks out to the right
  // (contain: it does not widen the text column, which would make the other lines wrap wider than the pane)
  '.cm-lp-table': { fontFamily: 'var(--doc-font-mono)', fontSize: '.86em', whiteSpace: 'pre', contain: 'inline-size' },
  // contain: a wide table scrolls here instead of widening the page on narrow screens
  '.cm-lp-tablewrap': { whiteSpace: 'normal', margin: '0 calc(var(--sd-gutter) - var(--sd-bleed))', cursor: 'text', fontFamily: 'var(--doc-font)', overflowX: 'auto', contain: 'inline-size' },
  '.cm-lp-hr': { background: 'linear-gradient(var(--doc-border), var(--doc-border)) bottom / 100% 1px no-repeat content-box', color: 'transparent' },
  // Space above/below lies in the wrapper (blockSpace.ts), not as margin
  '.cm-lp-block': { whiteSpace: 'normal', margin: '0 calc(var(--sd-gutter) - var(--sd-outdent))', border: '1px solid transparent', borderRadius: 'var(--ui-r-l)',
    padding: '12px calc(var(--sd-outdent) - 1px)', position: 'relative', fontFamily: 'var(--doc-font)', transition: 'border-color var(--ui-fast), box-shadow var(--ui-fast)' },
  // Tables and wide renderings: the wrapper takes the bleed; the content is at least as wide as the text column and
  // centered, so a narrow one stays at the text edge and a wider one sticks out evenly on both sides
  '.cm-lp-block:has(> .cm-lp-body > [data-sd-wide])': { margin: '0 calc(var(--sd-gutter) - var(--sd-outdent) - var(--sd-bleed))' },
  '.cm-lp-body > [data-sd-wide], .cm-lp-tablewrap > div': { width: 'fit-content', minWidth: 'calc(100% - 2 * var(--sd-bleed))', maxWidth: '100%', marginInline: 'auto' },
  '.cm-lp-block:hover': { borderColor: 'var(--ui-border-strong)' },
  '.cm-lp-bar': { position: 'absolute', top: '-17px', right: '12px', zIndex: '40', display: 'flex', gap: '2px', alignItems: 'center', fontSize: '13px',
    color: 'var(--ui-muted)', opacity: '0', transform: 'translateY(2px)', transition: 'opacity var(--ui-fast), transform var(--ui-fast)',
    background: 'var(--ui-raised)', borderRadius: 'var(--ui-r-l)', padding: '3px', boxShadow: 'var(--ui-shadow-2)', fontFamily: 'var(--ui-font)' },
  '.cm-lp-block:hover .cm-lp-bar, .cm-lp-active .cm-lp-bar': { opacity: '1', transform: 'none' },
  '.cm-lp-active': { borderColor: 'var(--ui-accent) !important', boxShadow: '0 0 0 3px var(--ui-selection)' },
  '.cm-lp-active::after': { content: 'attr(data-hint)', position: 'absolute', left: '12px', top: '-11px', zIndex: '41', fontSize: '12px',
    background: 'var(--ui-accent)', color: 'var(--ui-on-accent)', borderRadius: 'var(--ui-r-s)', padding: '1px 8px', fontFamily: 'var(--ui-font)' },
  // Vim normal mode (Vim sets .cm-vimMode): letters on the buttons of the selected rendering
  '.cm-vimMode .cm-lp-active::after': { content: 'attr(data-vim-hint)' },
  '.cm-lp-bar button[data-key]': { position: 'relative' },
  '.cm-vimMode .cm-lp-active .cm-lp-bar button[data-key]::after': { content: 'attr(data-key)', position: 'absolute', right: '-3px', bottom: '-5px',
    minWidth: '14px', height: '14px', lineHeight: '14px', padding: '0 3px', borderRadius: 'var(--ui-r-s)', fontSize: '11px', fontWeight: '700',
    fontFamily: 'var(--doc-font-mono)', background: 'var(--ui-text)', color: 'var(--ui-bg)', boxShadow: 'var(--ui-shadow-1)', pointerEvents: 'none' },
  '.cm-lp-label': { display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '0 8px 0 6px', whiteSpace: 'nowrap' },
  '.cm-lp-bar button': { display: 'inline-grid', placeItems: 'center', width: '28px', height: '28px', border: '0', background: 'transparent',
    color: 'var(--ui-muted)', borderRadius: 'var(--ui-r-m)', padding: '0', cursor: 'pointer', font: '600 13px var(--ui-font)', transition: 'background var(--ui-fast), color var(--ui-fast)' },
  '.cm-lp-bar button:hover': { background: 'var(--ui-hover)', color: 'var(--ui-text)' },
  '.cm-lp-bar button.with-text': { display: 'inline-flex', gap: '6px', width: 'auto', padding: '0 10px' },
  '.cm-lp-bar button.primary': { background: 'var(--ui-accent)', color: 'var(--ui-on-accent)' },
  '.cm-lp-bar button.primary:hover': { background: 'color-mix(in srgb, var(--ui-text) 12%, var(--ui-accent))', color: 'var(--ui-on-accent)' },
  // sd-column: diagrams wider than the column shrink to fit (GRAPH_CSS in plugins/graph/css.ts)
  '.cm-lp-body': { fontSize: 'var(--doc-font-size)', lineHeight: '1.55', overflowX: 'auto', container: 'sd-column / inline-size' },
  // The fade covers the body's right edge; the button sits on the block's bottom edge, below the drawing, so it covers no node
  '.cm-lp-more': { position: 'absolute', top: '12px', right: 'calc(var(--sd-outdent) - 1px)', bottom: '12px', width: '72px', pointerEvents: 'none', zIndex: '30',
    background: 'linear-gradient(to right, transparent, var(--doc-bg))' },
  '.cm-lp-more[hidden]': { display: 'none' },
  '.cm-lp-more button': { position: 'absolute', right: '0', top: 'calc(100% + 12px)', transform: 'translateY(-50%)',
    pointerEvents: 'auto', whiteSpace: 'nowrap', font: '600 12px var(--ui-font, var(--doc-font))', cursor: 'pointer',
    background: 'var(--ui-raised, var(--doc-bg))', color: 'var(--ui-text, var(--doc-text))', border: '0',
    borderRadius: 'var(--ui-r-m)', padding: '4px 10px', boxShadow: 'var(--ui-shadow-2)' },
  '.cm-lp-more button:hover': { color: 'var(--ui-accent, var(--doc-primary))' },
  // Reading: no editing aids
  '&.sd-read .cm-lp-bar, &.sd-read .cm-lp-active::after': { display: 'none' },
  '&.sd-read .cm-lp-block:hover': { borderColor: 'transparent' },
  '&.sd-read .cm-lp-active': { borderColor: 'transparent !important', boxShadow: 'none' },
  // The whole layer: with the focus in the read view CodeMirror's own rule would show the caret again
  '&.sd-read .cm-cursorLayer': { display: 'none' },
});

export function livePreview(file: string, onOpenLink: (href: string) => void): Extension {
  const blocks = blockField(file);
  return [
    engagement(),
    inlinePlugin,
    details(),
    blocks,
    // .viz files have no page header and no backlinks
    ...(file.endsWith('.md') ? [pageProperties(file)] : []),
    codeBlocks(),
    inlineMedia(file),
    mediaTheme,
    taskTheme,
    headingLinkTheme,
    alignOnLeave,
    tableKeys,
    tableTheme,
    stopAtBlocks(blocks),
    activeBlockMarker(blocks),
    widgetResize,
    livePreviewTheme,
    EditorView.domEventHandlers({
      mousedown(e, view) {
        const t = (e.target as HTMLElement).closest('.cm-lp-link') as HTMLElement | null;
        if (t && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          let href = t.dataset.href;
          if (!href) {
            const pos = view.posAtDOM(t);
            const m = /\]\(\s*<?([^)\s>]+)/.exec(view.state.doc.sliceString(pos, pos + 400));
            href = m?.[1];
          }
          if (href) onOpenLink(href);
          return true;
        }
        return false;
      },
    }),
  ];
}
