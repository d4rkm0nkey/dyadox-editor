// Built-in behavior for columns and board. It becomes available only through a description with
// "extends: columns" or "extends: board" in components/ (examples in examples/layout/).
// Texts are getters: this module also runs in the CLI, where the UI language is set after import.
import { registerPlugin } from '../core/registry';
import { t, translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';
import { findElements, attr } from '../core/scan';


// ---------------------------------------------------------------------------------------------
// Columns narrower than this wrap into the next row instead of breaking words; four still fit the readable width (660px)
const COLUMN_MIN = 144;

registerPlugin({
  name: 'sd-columns',
  alias: 'columns',
  get title() { return t('graph.columnsTitle'); },
  icon: 'columns',
  get description() { return t('graph.columnsDescription'); },
  get useWhen() { return t('graph.columnsUseWhen'); },
  syntax: [
    { code: '<columns>\n  <card>…</card>\n  <card>…</card>\n</columns>', get text() { return t('graph.columnsSyntaxEach'); } },
    { code: 'widths="2fr 1fr"', get text() { return t('graph.columnsWidths'); } },
  ],
  editor: 'properties',
  htmlContent: true,
  attributes: {
    widths: { get label() { return t('graph.columnsWidths'); }, type: 'text', get help() { return t('graph.columnsWidthsHelp'); } },
    gap: { get label() { return t('graph.columnsGap'); }, type: 'enum', values: ['s', 'm', 'l'], default: 'l' },
  },
  // example in the document language of the open page
  get template() { return translate(docLang(), 'graph.columnsTemplate'); },
  css: `
:host { display: block; }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, ${COLUMN_MIN}px), 1fr)); align-items: start; }
.cols > * { min-width: 0; margin-top: 0; margin-bottom: 0; }
@media (max-width: 700px) { .cols { grid-template-columns: 1fr !important; } }
`,
  render(ctx) {
    const box = document.createElement('div');
    box.className = 'cols';
    box.style.gap = `var(--doc-space-${ctx.attrs.gap ?? 'l'})`;
    if (ctx.attrs.widths) box.style.gridTemplateColumns = ctx.attrs.widths;
    ctx.root.replaceChildren(box);
    ctx.renderFragment(box, ctx.raw, 0);
  },
});

// ---------------------------------------------------------------------------------------------
// Board: freely positioned elements. Every top-level element is a board element.

export interface BoardItem { key: string; id?: string; start: number; end: number; tag: string }

export function boardItems(raw: string): BoardItem[] {
  return findElements(raw, () => true).map((el, i) => {
    const id = attr(el.attrs, 'id');
    return { key: id ?? `#${i}`, id, start: el.outerStart, end: el.outerEnd, tag: el.name };
  });
}

export const BOARD_GRID = 8;
export const BOARD_DEFAULT_W = 280;

export function autoPlace(items: BoardItem[], heights: number[], width: number) {
  const out: { x: number; y: number; w: number }[] = [];
  const cols = Math.max(1, Math.floor((width - 16) / (BOARD_DEFAULT_W + 16)));
  const colY = Array(cols).fill(16);
  items.forEach((_, i) => {
    const c = colY.indexOf(Math.min(...colY));
    out.push({ x: 16 + c * (BOARD_DEFAULT_W + 16), y: colY[c], w: BOARD_DEFAULT_W });
    colY[c] += (heights[i] || 100) + 16;
  });
  return out;
}

registerPlugin({
  name: 'sd-board',
  alias: 'board',
  get title() { return t('graph.boardTitle'); },
  icon: 'board',
  get description() { return t('graph.boardDescription'); },
  get useWhen() { return t('graph.boardUseWhen'); },
  syntax: [
    { code: '<board>\n  <kpi id="a" …></kpi>\n</board>', get text() { return t('graph.boardSyntaxItems'); } },
    { code: 'height="300"', get text() { return t('graph.boardMinHeight'); } },
  ],
  editor: 'board',
  htmlContent: true,
  attributes: {
    height: { get label() { return t('graph.boardMinHeightPx'); }, type: 'number' },
  },
  // example in the document language of the open page
  get template() { return translate(docLang(), 'graph.boardTemplate'); },
  css: `
:host { display: block; }
.board { position: relative; background: var(--doc-surface); border-radius: var(--doc-radius);
  background-image: radial-gradient(var(--doc-border) 1px, transparent 1px); background-size: 16px 16px; }
.board-item { position: absolute; box-sizing: border-box; }
.board-item > * { margin: 0; }
`,
  render(ctx) {
    const board = document.createElement('div');
    board.className = 'board';
    ctx.root.replaceChildren(board);
    renderBoardItems(board, ctx.raw, ctx.positions, (c, t, off) => ctx.renderFragment(c, t, off), Number(ctx.attrs.height) || 0);
    // done only after the last re-measuring (renderBoardItems), important for print and PDF (core/ready.ts)
    return new Promise<void>((r) => setTimeout(r, 1250));
  },
});

export function renderBoardItems(
  board: HTMLElement,
  raw: string,
  positions: Record<string, { x: number; y: number; w?: number; h?: number }> | undefined,
  renderFragment: (c: HTMLElement, text: string, off: number) => void,
  minHeight: number,
): { items: BoardItem[]; els: HTMLElement[]; relayout: () => void } {
  const items = boardItems(raw);
  const els = items.map((it) => {
    const d = document.createElement('div');
    d.className = 'board-item';
    d.dataset.key = it.key;
    board.appendChild(d);
    renderFragment(d, raw.slice(it.start, it.end), it.start);
    return d;
  });
  const relayout = () => {
    const width = board.clientWidth || 900;
    // set the width first, then measure the height
    els.forEach((d, i) => {
      const p = positions?.[items[i].key];
      d.style.width = `${p?.w ?? BOARD_DEFAULT_W}px`;
      d.style.height = p?.h ? `${p.h}px` : '';
    });
    const heights = els.map((d) => d.offsetHeight);
    const free = autoPlace(items, heights, width);
    const at = els.map((_, i) => positions?.[items[i].key] ?? free[i]);
    // The topmost or leftmost element determines the margin (no empty space if everything was moved down/right).
    // Editors save without this offset (data-norm-x/-y), see BoardEditor.add().
    const normX = at.length ? 16 - Math.min(...at.map((p) => p.x)) : 0;
    const normY = at.length ? 16 - Math.min(...at.map((p) => p.y)) : 0;
    board.dataset.normX = String(normX);
    board.dataset.normY = String(normY);
    let maxB = 0;
    els.forEach((d, i) => {
      const p = at[i];
      d.style.left = `${p.x + normX}px`;
      d.style.top = `${p.y + normY}px`;
      maxB = Math.max(maxB, p.y + normY + (d.offsetHeight || 100));
    });
    board.style.height = `${Math.max(minHeight, maxB + 16, 120)}px`;
  };
  relayout();
  // contents (diagrams) partly render asynchronously → measure again
  setTimeout(relayout, 300);
  setTimeout(relayout, 1200);
  return { items, els, relayout };
}
