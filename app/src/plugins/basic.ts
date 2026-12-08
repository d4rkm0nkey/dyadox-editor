// Built-in behavior for columns and board. It becomes available only through a description with
// "extends: columns" or "extends: board" in components/ (examples in examples/layout/).
// Texts are getters: this module also runs in the CLI, where the UI language is set after import.
import { registerPlugin } from '../core/registry';
import { t, translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';
import { canonicalKeyword, spellKeyword } from '../core/i18n/keywords';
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
    { code: '<columns>\n<column>\n\nText …\n\n</column>\n<column>\n\n<flow>…</flow>\n\n</column>\n</columns>', get text() { return t('graph.columnsSyntaxColumn'); } },
    { code: 'widths="2fr 1fr"', get text() { return t('graph.columnsWidths'); } },
    { get code() { return `align="${spellKeyword('columnsAlign', 'center', docLang())}"`; }, get text() { return t('graph.columnsAlignHelp'); } },
  ],
  editor: 'properties',
  htmlContent: true,
  attributes: {
    widths: { get label() { return t('graph.columnsWidths'); }, type: 'text', get help() { return t('graph.columnsWidthsHelp'); } },
    gap: { get label() { return t('graph.columnsGap'); }, type: 'enum', values: ['s', 'm', 'l'], default: 'l' },
    align: {
      get label() { return t('graph.columnsAlign'); },
      type: 'enum',
      get values() { return COLUMN_ALIGNS.map((a) => spellKeyword('columnsAlign', a, docLang())); },
      get default() { return spellKeyword('columnsAlign', 'top', docLang()); },
      get help() { return t('graph.columnsAlignHelp'); },
    },
  },
  // example in the document language of the open page
  get template() { return translate(docLang(), 'graph.columnsTemplate'); },
  css: `
:host { display: block; }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, ${COLUMN_MIN}px), 1fr)); align-items: start; }
.cols > * { min-width: 0; margin-top: 0; margin-bottom: 0; }
.col > :first-child { margin-top: 0; }
.col > :last-child { margin-bottom: 0; }
@media (max-width: 700px) { .cols { grid-template-columns: 1fr !important; } }
`,
  render(ctx) {
    const box = document.createElement('div');
    box.className = 'cols';
    box.style.gap = `var(--doc-space-${ctx.attrs.gap ?? 'l'})`;
    if (ctx.attrs.widths) box.style.gridTemplateColumns = ctx.attrs.widths;
    const align = canonicalKeyword('columnsAlign', ctx.attrs.align ?? '');
    if (align) box.style.alignItems = ALIGN_CSS[align];
    ctx.root.replaceChildren(box);
    const cols = columnParts(ctx.raw);
    if (!cols.length) {
      ctx.renderFragment(box, ctx.raw, 0);
      return;
    }
    // <column> holds Markdown of its own: everything inside is one column, text outside is ignored
    for (const c of cols) {
      const d = document.createElement('div');
      d.className = 'col';
      box.appendChild(d);
      ctx.renderFragment(d, ctx.raw.slice(c.start, c.end), c.start);
    }
  },
});

const COLUMN_ALIGNS = ['top', 'center', 'bottom'] as const;
const ALIGN_CSS: Record<string, string> = { top: 'start', center: 'center', bottom: 'end' };

/** Content ranges of the <column> elements in the content of <columns>; empty if it has none. */
export function columnParts(raw: string): { start: number; end: number }[] {
  return findElements(raw, (n) => n.toLowerCase() === 'column')
    .map((el) => ({ start: el.innerStart, end: el.selfClosing ? el.innerStart : el.innerEnd }));
}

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
:host { display: block; container-type: inline-size; }
.board { position: relative; background: var(--doc-surface); border-radius: var(--doc-radius); }
.board-item { position: absolute; box-sizing: border-box; }
.board-item > * { margin: 0; }
/* neutral cards have the surface colour of the board */
.board-item > sd-card:is(:not([tone]), [tone=neutral]) { border: 1px solid var(--doc-border); border-radius: var(--doc-radius); }
`,
  render(ctx) {
    const board = document.createElement('div');
    board.className = 'board';
    ctx.root.replaceChildren(board);
    renderBoardItems(board, ctx.raw, ctx.positions, (c, t, off) => ctx.renderFragment(c, t, off), Number(ctx.attrs.height) || 0, true);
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
  fluid = false,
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
    // set the width first, then measure the height
    els.forEach((d, i) => {
      const p = positions?.[items[i].key];
      d.style.width = `${p?.w ?? BOARD_DEFAULT_W}px`;
      d.style.height = p?.h ? `${p.h}px` : '';
    });
    const heights = els.map((d) => d.offsetHeight || 100);
    const place = (width: number) => {
      const free = autoPlace(items, heights, width);
      const at = els.map((_, i) => positions?.[items[i].key] ?? free[i]);
      // The topmost or leftmost element determines the margin (no empty space if everything was moved down/right).
      // Editors save without this offset (data-norm-x/-y), see BoardEditor.add().
      const normX = at.length ? 16 - Math.min(...at.map((p) => p.x)) : 0;
      const normY = at.length ? 16 - Math.min(...at.map((p) => p.y)) : 0;
      const height = Math.max(minHeight, ...at.map((p, i) => p.y + normY + heights[i] + 16), 120);
      return { at: at.map((p) => ({ x: p.x + normX, y: p.y + normY })), normX, normY, height };
    };
    if (fluid) {
      // One layout per column count, chosen by container query: the built page (without scripts) follows its width
      const css = Array.from({ length: Math.min(items.length, 8) }, (_, k) => {
        const width = 16 + (k + 1) * (BOARD_DEFAULT_W + 16);
        const { at, height } = place(width);
        const rules = at.map((p, i) => `.board-item:nth-of-type(${i + 1}){left:${p.x}px;top:${p.y}px}`).join('') + `.board{height:${height}px}`;
        return k ? `@container (min-width: ${width}px){${rules}}` : rules;
      });
      board.querySelector(':scope > style')?.remove();
      board.prepend(Object.assign(document.createElement('style'), { textContent: css.join('\n') }));
      return;
    }
    const { at, normX, normY, height } = place(board.clientWidth || 900);
    board.dataset.normX = String(normX);
    board.dataset.normY = String(normY);
    els.forEach((d, i) => { d.style.left = `${at[i].x}px`; d.style.top = `${at[i].y}px`; });
    board.style.height = `${height}px`;
  };
  relayout();
  // contents (diagrams) partly render asynchronously → measure again
  setTimeout(relayout, 300);
  setTimeout(relayout, 1200);
  return { items, els, relayout };
}
