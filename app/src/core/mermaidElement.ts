// <sd-mermaid>: a ```mermaid code block, drawn with Mermaid in the theme of the docs. core/render.ts writes the element
// into the page (app, `dyadox build`, `dyadox render`, embed bundle), so a block looks the same everywhere. GitHub and
// GitLab draw the same block with their own Mermaid.
import { beginRender, endRender } from './ready';
import { sanitizeTree } from './trust';
import { cleanTree } from './external';
import { readableOn } from './contrast';
import { mermaidType } from './mermaidBlocks';
import { t } from './i18n';

/** What render.ts contributes (passed in, so that the two modules do not import each other). */
export interface MermaidHost {
  sheets: CSSStyleSheet[];
  linkAttrs(file: string, href: string): Record<string, string>;
  openPage(file: string): void;
  /** After drawing, e.g. for the button "Explain". */
  drawn?(el: HTMLElement, root: ShadowRoot, code: string): void;
}

export const MERMAID_TAG = 'sd-mermaid';

/** First line of a message of Mermaid with the line in the block it is about. */
export function mermaidProblem(e: unknown): { line: number; message: string } {
  const x = e as { shortMessage?: string; message?: string; line?: number };
  return { line: x.line ?? 0, message: (x.shortMessage || x.message || String(e)).split('\n')[0] };
}

const MIN_SCALE = 0.6;

const STYLE = `
.sd-mm { overflow-x: auto; }
.sd-mm > svg { display: block; max-width: 100%; height: auto; }
.sd-mm.own { padding: var(--doc-space-m); border-radius: var(--doc-radius); background: #fff; width: fit-content; max-width: 100%; box-sizing: border-box; }
.sd-mm.own.dark { background: #1f2020; }
.sd-mm.stale { opacity: .45; }
.sd-mm a { cursor: pointer; }
.sd-mm-code { margin: 0; padding: 10px 12px; overflow: auto; background: var(--doc-surface); border-radius: var(--doc-radius); font: 13px/1.5 var(--doc-font-mono); }
`;

export function defineMermaid(host: MermaidHost): void {
  if (customElements.get(MERMAID_TAG)) return;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(STYLE);

  customElements.define(MERMAID_TAG, class extends HTMLElement {
    private run = 0;
    private own: string | null = null;
    private redraw = () => { void this.draw(); };

    /** The Mermaid text. Set by the editor while typing; otherwise it stands in the element. */
    get code(): string {
      return this.own ?? this.querySelector(':scope > script[type="text/x-sd"]')?.textContent?.replace(/<\\\/script/gi, '</script') ?? '';
    }
    set code(v: string) { this.own = v; if (this.isConnected) void this.draw(); }

    connectedCallback() {
      if (!this.shadowRoot) this.attachShadow({ mode: 'open' }).adoptedStyleSheets = [...host.sheets, sheet];
      // Content from another server was allowed (external.ts)
      window.addEventListener('sd-plugins-changed', this.redraw);
      void this.draw();
    }
    disconnectedCallback() { window.removeEventListener('sd-plugins-changed', this.redraw); }
    /** Called when a collapsed section around it opens (render.ts). */
    scheduleRender() { void this.draw(); }

    async draw(): Promise<void> {
      const run = ++this.run;
      const root = this.shadowRoot!;
      const code = this.code;
      beginRender(this);
      try {
        const { drawMermaid, mermaidSheet } = await import('./mermaidDraw');
        if (!root.adoptedStyleSheets.includes(mermaidSheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, mermaidSheet];
        const font = getComputedStyle(this).getPropertyValue('--doc-font').trim() || 'sans-serif';
        // Mermaid measures the texts: the font has to be there
        await document.fonts.load(`14px ${font}`).catch(() => undefined);
        const room = (this.parentElement ?? this).getBoundingClientRect().width;
        const d = await drawMermaid(code, font, room);
        if (run !== this.run) return;
        const box = this.picture(d.svg, code, !!d.ownTheme);
        box.className = `sd-mm${d.ownTheme ? ` own ${d.ownTheme}` : ''}`;
        root.replaceChildren(box);
        fit(box.firstElementChild as SVGSVGElement, d.width);
        this.dispatchEvent(new CustomEvent('sd-mermaid-drawn', { detail: null }));
        host.drawn?.(this, root, code);
      } catch (e) {
        if (run !== this.run) return;
        const p = mermaidProblem(e);
        // The editor shows the message itself and keeps the last good picture
        if (this.dispatchEvent(new CustomEvent('sd-mermaid-drawn', { detail: p, cancelable: true }))) this.showProblem(p, code);
        else root.querySelector('.sd-mm')?.classList.add('stale');
      } finally {
        endRender(this);
      }
    }

    /** The drawing as nodes, without anything that could run or load something the person has not allowed. */
    private picture(svg: string, code: string, own: boolean): HTMLElement {
      const tpl = document.createElement('template');
      tpl.innerHTML = svg;
      sanitizeTree(tpl.content);
      cleanTree(tpl.content);
      const box = document.createElement('div');
      const el = tpl.content.querySelector('svg');
      if (!el) return box;
      if (!el.hasAttribute('aria-labelledby') && !el.hasAttribute('aria-label')) el.setAttribute('aria-label', t('mermaid.label', { type: mermaidType(code) }));
      if (!own) readableText(el);
      // Sankey: the bands lie over the labels, which makes light text on a dark page hard to read
      if (el.matches('.mermaid-sankey')) el.append(...el.querySelectorAll('.node-labels'));
      thinTicks(el);
      const file = this.dataset.sdFile ?? '';
      for (const a of el.querySelectorAll('a')) {
        const href = a.getAttribute('href') ?? a.getAttribute('xlink:href') ?? '';
        a.removeAttribute('xlink:href');
        for (const [k, v] of Object.entries(host.linkAttrs(file, href))) a.setAttribute(k, v);
        const page = a.getAttribute('data-sd-link');
        // The app listens to HTML links only
        if (page) a.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); host.openPage(page); });
      }
      box.append(el);
      return box;
    }

    private showProblem(p: { line: number; message: string }, code: string) {
      const err = document.createElement('div');
      err.className = 'sd-error';
      err.textContent = p.line ? t('mermaid.errorLine', p) : t('mermaid.error', p);
      const pre = document.createElement('pre');
      pre.className = 'sd-mm-code';
      pre.textContent = code.replace(/\n$/, '');
      this.shadowRoot!.replaceChildren(err, pre);
    }
  });
}

/**
 * Replaces the empty margin, which differs by type (up to 50 px), with the one our own diagrams have. Then gives the
 * drawing its own width: it is never drawn larger, on narrow pages it shrinks.
 */
function fit(svg: SVGSVGElement | null, width: number) {
  if (!svg) return;
  const b = svg.getBBox(); // empty while the element is hidden
  if (b.width && b.height) {
    const pad = 16; // as around our own diagrams; lines and arrowheads reach out of the box that the browser measures
    svg.setAttribute('viewBox', [b.x - pad, b.y - pad, b.width + 2 * pad, b.height + 2 * pad].map((n) => Math.round(n * 10) / 10).join(' '));
    svg.removeAttribute('height');
    width = b.width + 2 * pad;
  }
  svg.setAttribute('width', String(Math.ceil(width)));
  svg.style.removeProperty('max-width');
  // Smaller than this the text gets too small to read: then the box scrolls, as for our own diagrams (plugins/graph/css.ts)
  svg.style.minWidth = `${Math.round(width * MIN_SCALE)}px`;
}

/**
 * Boxes with a fixed color from the diagram (classDef, style) keep the text color of the theme, which is light in dark
 * mode. Where the diagram sets no text color, dark or white goes on them, whichever reads better.
 */
function readableText(svg: SVGElement) {
  for (const node of svg.querySelectorAll('g.node')) {
    const fill = [...node.querySelectorAll('rect, path, circle, ellipse, polygon')].map((s) => s.getAttribute('fill')).find((f) => f && f !== 'none');
    const rgb = fill && !fill.includes('var(') ? pixelOf(fill) : null;
    if (!rgb) continue;
    for (const text of node.querySelectorAll('text:not([fill])')) text.setAttribute('fill', readableOn(rgb));
  }
}

/** Gantt: where the dates on the axis would run into each other, only every second, third … one stays. */
function thinTicks(svg: SVGElement) {
  const ticks = [...svg.querySelectorAll('.grid .tick text')];
  if (ticks.length < 3) return;
  const x = (e: Element) => Number(e.getAttribute('x'));
  const size = Number(ticks[0].getAttribute('font-size')) || 10;
  const need = Math.max(...ticks.map((e) => e.textContent!.length)) * size * 0.56 + 6;
  const step = Math.ceil(need / Math.abs(x(ticks[1]) - x(ticks[0])));
  if (Number.isFinite(step)) ticks.forEach((e, i) => { if (i % step) e.remove(); });
}

let pixel: CanvasRenderingContext2D | null = null;
/** A CSS color in any notation as [r, g, b]; null if it is none or transparent. */
function pixelOf(color: string): number[] | null {
  if (!CSS.supports('color', color)) return null;
  pixel ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  if (!pixel) return null;
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = color;
  pixel.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
  return a > 127 ? [r, g, b] : null;
}
