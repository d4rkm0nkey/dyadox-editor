// Render mode for `dyadox render`: shows exactly one page or
// .viz file without editor, with the same mount() as the app, waits until everything is drawn (whenRendered)
// and measures layout findings that an agent easily overlooks in an image.
//
//   ?render=<file>&width=<px>&block=<n>
//   &at=<pos>     instead of block: the diagram whose tag starts at this position of the file (characters, after
//                 converting CRLF to LF). This way dyadox diff finds the same diagram before and after.
//   &export=1     additionally static HTML of the page (dyadox build): diagrams as declarative shadow DOM,
//                 CSS as shared files, links and files as placeholders {{page:…}} {{file:…}} {{css:n}}
//   &mark=<json>  highlight elements, groups and connections in color (dyadox diff): { added, changed, removed:
//                 ids; edgesAdded, edgesChanged, edgesRemoved: [from, to] }
//
// Result: window.__sdRender (Promise) with the clip for the screenshot, findings and errors.
// The command line (server/render.ts) reads it via the DevTools protocol.
//
// Languages: findings and errors follow the UI language (t()). Before drawing, the document language of the page
// is set (front matter `lang`, then dyadox.yaml, then detected from the text), so that number and date
// formats, sorting and the `lang` attribute match the page.
import { isPage } from './core/paths';
import './plugins';
import './ui/uiHost';
import { setupElements, mount, docSheet, openAllDetails } from './core/render';
import { state, loadFiles, loadAllTexts, getText, hasFile, getCached } from './core/store';
import { loadComponents } from './core/components';
import { whenRendered } from './core/ready';
import { stripFrontmatter, pageTitle } from './core/printDoc';
import { parseColor, contrastRatio } from './core/contrast';
import { api } from './core/base';
import { forceTrust } from './core/trust';
import { propertiesHtml, statusBandHtml, backlinksMarkdown } from './core/properties';
import { buildBacklinks, supersededBy } from './core/backlinkIndex';
import { readFrontmatter } from './core/frontmatter';
import { t, getLocale } from './core/i18n';
import { applyTheme } from './core/colorScheme';
import { docLang, setDocLang, resolveDocLang, parseProjectConfig, PROJECT_CONFIG_FILE } from './core/i18n/docLang';

export interface Finding { kind: 'overlap' | 'clipped' | 'too-wide' | 'contrast'; block: number; message: string }
export interface Exported {
  html: string;          // content of the page (without wrapper), with placeholders
  sheets: string[];      // CSS of the shadow roots, linked via {{css:n}}
  pageCss: string;       // CSS of the page itself (:host → .sd-doc) and of the document (theme, fonts)
  title: string;
}
export interface RenderOutcome {
  exported?: Exported;
  ok: boolean;
  rect: { x: number; y: number; width: number; height: number };
  blocks: number;
  findings: Finding[];
  errors: string[];
  pending: string[];
  broken: string[];
  /** Scripts that did not run because they are not allowed */
  blockedScripts: number;
}

declare global { interface Window { __sdRender?: Promise<RenderOutcome>; /** Set by server/render.ts before the page loads */ __sdAllowScripts?: boolean } }

const params = new URLSearchParams(location.search);
const file = params.get('render') ?? '';
const width = Math.max(200, Number(params.get('width')) || 900);
const block = Number(params.get('block')) || 0;
const at = params.has('at') ? Number(params.get('at')) : null;
const exportMode = params.has('export');
interface Mark { added?: string[]; changed?: string[]; removed?: string[]; edgesAdded?: string[][]; edgesChanged?: string[][]; edgesRemoved?: string[][] }
const mark: Mark | null = params.has('mark') ? JSON.parse(params.get('mark')!) : null;

const PAD = 24;
const ERROR_SEL = '.sd-err, .sd-error, .sd-unknown, .sd-missing, .sd-media-missing';

/** All elements, also in (nested) shadow roots. */
function* deep(root: ParentNode): Generator<Element> {
  const stack: ParentNode[] = [root];
  // For a diagram element the nodes live in its own shadow root
  if (root instanceof Element && root.shadowRoot) stack.push(root.shadowRoot);
  while (stack.length) {
    const r = stack.pop()!;
    for (const el of Array.from(r.querySelectorAll('*'))) {
      yield el;
      if (el.shadowRoot) stack.push(el.shadowRoot);
    }
  }
}

/** Top-level diagrams of the page (diagrams, embeds): these are the blocks for --block. */
function topBlocks(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('*'))
    .filter((el) => el.localName.startsWith('sd-'))
    .filter((el) => { for (let p = el.parentElement; p; p = p.parentElement) if (p.localName.startsWith('sd-')) return false; return true; });
}

const label = (el: Element) => (el.querySelector('.sd-title')?.textContent ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40) || `<${el.localName}>`;

// ---------------------------------------------------------------------------------------------
// Contrast (WCAG), colors via core/contrast.ts

const rgba = parseColor;
const hostOf = (e: Element) => e.parentElement ?? ((e.getRootNode() as ShadowRoot).host ?? null);
const opacityOf = (el: Element) => { let o = 1; for (let e: Element | null = el; e; e = hostOf(e)) o *= Number(getComputedStyle(e).opacity); return o; };
const blend = (fg: number[], bg: number[], a: number) => bg.slice(0, 3).map((v, i) => fg[i] * a + v * (1 - a));
/** Comma separated CSS list, commas inside parentheses not counted. */
const cssList = (v: string) => { const out = ['']; let d = 0; for (const ch of v) { d += ch === '(' ? 1 : ch === ')' ? -1 : 0; if (ch === ',' && !d) out.push(''); else out[out.length - 1] += ch; } return out.map((x) => x.trim()); };
/** Does background layer i of `e` (gradients drawn only in a part, e.g. a dog-ear in a corner) cover the point? */
function layerCovers(e: Element, s: CSSStyleDeclaration, i: number, x: number, y: number): boolean {
  if (!cssList(s.backgroundRepeat)[i]?.includes('no-repeat')) return true;
  const r = e.getBoundingClientRect();
  const parts = (v: string) => v.match(/calc\([^)]*\)|\S+/g) ?? [];
  const size = parts(cssList(s.backgroundSize)[i] ?? ''), pos = parts(cssList(s.backgroundPosition)[i] ?? '');
  const inside = (k: number, len: number, at: number) => {
    const w = /^[\d.]+px$/.test(size[k] ?? '') ? parseFloat(size[k]) : len;
    const p = /%$/.test(pos[k] ?? '') ? (parseFloat(pos[k]) / 100) * (len - w) : parseFloat(pos[k] ?? '') || 0;
    return at >= p && at <= p + w;
  };
  return inside(0, r.width, x - r.left) && inside(1, r.height, y - r.top);
}
/**
 * Colors painted under the point, composited from all layers at that point down to the page (semi-transparent
 * areas and the opacity of ancestors included). Several when a gradient lies under it: one per gradient color, as an
 * approximation of its least readable spot.
 */
function paintUnder(el: Element, x: number, y: number): number[][] {
  const hits: Element[] = [];
  for (let r = el.getRootNode() as Document | ShadowRoot; ; r = r.host.getRootNode() as Document | ShadowRoot) {
    hits.push(...r.elementsFromPoint(x, y));
    if (!(r instanceof ShadowRoot)) break;
  }
  const layers: [number[], number][][] = [];
  const add = (cols: (number[] | null)[], op: number) => {
    const l = cols.filter((c): c is number[] => !!c).map((c): [number[], number] => [c, c[3] * op]).filter(([, a]) => a > 0.02);
    if (l.length) layers.push(l);
    return l.length > 0 && l.every(([, a]) => a > 0.98);
  };
  for (const e of new Set(hits)) {
    if (e.localName === 'text' || e.localName === 'tspan') continue;
    const s = getComputedStyle(e), op = opacityOf(e);
    if (e instanceof SVGGeometryElement) { if (add([rgba(s.fill)], op * Number(s.fillOpacity))) break; continue; }
    const grads = cssList(s.backgroundImage).filter((g, i) => g.includes('gradient') && layerCovers(e, s, i, x, y));
    if (grads.length && add(grads.flatMap((g) => (g.match(/rgba?\([^)]*\)|color\(srgb[^)]*\)|okl(?:ab|ch)\([^)]*\)/g) ?? []).map(rgba)), op)) break;
    if (add([rgba(s.backgroundColor)], op)) break;
  }
  let bgs: number[][] = [rgba(getComputedStyle(document.body).backgroundColor) ?? [255, 255, 255]];
  for (const l of layers.reverse()) bgs = bgs.flatMap((bg) => l.map(([c, a]) => blend(c, bg, a)));
  return bgs;
}

/** Custom property names declared in the style sheets of the document, also inside @media. */
function customProps(): Set<string> {
  const names = new Set<string>();
  const walk = (rules: CSSRuleList) => {
    for (const r of Array.from(rules)) {
      if (r instanceof CSSStyleRule) for (const p of Array.from(r.style)) if (p.startsWith('--')) names.add(p);
      if ('cssRules' in r) walk((r as CSSGroupingRule).cssRules);
    }
  };
  for (const s of [...Array.from(document.styleSheets), ...document.adoptedStyleSheets]) {
    try { walk(s.cssRules); } catch { /* other origin */ }
  }
  return names;
}

/** Theme pairs --x-fill / --x-ink (also those of a theme.css) below 4.5 : 1, in both color schemes. */
function themePairs(): Finding[] {
  const names = customProps();
  const pairs = [...names].filter((n) => n.endsWith('-fill') && names.has(n.slice(0, -'fill'.length) + 'ink'));
  const probe = document.createElement('span');
  document.body.appendChild(probe);
  const color = (v: string) => { probe.style.color = `var(${v})`; return rgba(getComputedStyle(probe).color); };
  const fmt = new Intl.NumberFormat(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const out: Finding[] = [];
  try {
    for (const scheme of ['light', 'dark'] as const) {
      applyTheme(scheme);
      for (const fill of pairs) {
        const ink = fill.slice(0, -'fill'.length) + 'ink';
        const bg = color(fill), fg = color(ink);
        if (!bg || !fg) continue;
        const ratio = contrastRatio(fg, bg);
        if (ratio < 4.5) out.push({ kind: 'contrast', block: 0, message: t('tools.renderThemePair', { ratio: fmt.format(ratio), fill, ink, scheme: t(scheme === 'dark' ? 'tools.renderSchemeDark' : 'tools.renderSchemeLight') }) });
      }
    }
  } finally {
    applyTheme('auto');
    probe.remove();
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Findings

function measure(blocks: HTMLElement[], contentWidth: number): Finding[] {
  const out: Finding[] = [];
  // Hit testing for the contrast check also finds areas that let the pointer through
  const hittable = [document.head, ...[...deep(document.body)].flatMap((e) => (e.shadowRoot ? [e.shadowRoot] : []))]
    .map((r) => r.appendChild(Object.assign(document.createElement('style'), { textContent: '*{pointer-events:auto!important}' })));
  blocks.forEach((b, i) => {
    const n = i + 1;
    const all = [...deep(b)];
    // Overlapping elements and labels in diagrams
    const nodes = all.filter((e) => e.classList.contains('sd-node')) as HTMLElement[];
    const labels = all.filter((e) => e.classList.contains('sd-edge-label') && e.textContent!.trim()) as HTMLElement[];
    const boxes = [...nodes, ...labels];
    const rects = boxes.map((e) => e.getBoundingClientRect());
    const name = (e: Element) => (e.classList.contains('sd-edge-label') ? t('tools.renderEdgeLabel', { label: label(e) }) : t('tools.renderQuoted', { label: label(e) }));
    for (let a = 0; a < boxes.length; a++) {
      for (let c = a + 1; c < boxes.length; c++) {
        if (boxes[a].contains(boxes[c]) || boxes[c].contains(boxes[a])) continue;
        const ra = rects[a], rc = rects[c];
        const ox = Math.min(ra.right, rc.right) - Math.max(ra.left, rc.left);
        const oy = Math.min(ra.bottom, rc.bottom) - Math.max(ra.top, rc.top);
        if (ox > 3 && oy > 3) out.push({ kind: 'overlap', block: n, message: t('tools.renderOverlap', { a: name(boxes[a]), b: name(boxes[c]), px: Math.round(Math.min(ox, oy)) }) });
      }
    }
    // Clipped text in elements
    for (const e of nodes) {
      const clipped = [e, ...Array.from(e.querySelectorAll<HTMLElement>('*'))].find((x) => {
        const s = getComputedStyle(x);
        return (s.overflow !== 'visible' || s.textOverflow === 'ellipsis') && (x.scrollWidth > x.clientWidth + 1 || x.scrollHeight > x.clientHeight + 1);
      });
      if (clipped) out.push({ kind: 'clipped', block: n, message: t('tools.renderClipped', { label: label(e) }) });
    }
    // Too wide: sticks out over the page or needs a scroll bar
    const bw = Math.max(b.scrollWidth, ...all.map((e) => {
      const s = getComputedStyle(e);
      return /auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1 ? e.scrollWidth : 0;
    }));
    if (bw > contentWidth + 1) out.push({ kind: 'too-wide', block: n, message: t('tools.renderTooWide', { width: Math.round(bw), page: contentWidth }) });
    // Contrast: report each color pair only once
    const seen = new Set<string>();
    for (const e of all) {
      const text = Array.from(e.childNodes).find((c) => c.nodeType === Node.TEXT_NODE && c.textContent!.trim());
      if (!text) continue;
      if (e.closest('.sd-sr')) continue; // text version for screen readers, not painted
      const s = getComputedStyle(e);
      if (s.visibility === 'hidden' || s.display === 'none') continue;
      const svg = e instanceof SVGElement;
      const fg = rgba(svg ? s.fill : s.color), a = (fg?.[3] ?? 0) * opacityOf(e) * (svg ? Number(s.fillOpacity) : 1);
      if (!fg || a < 0.1) continue;
      // Measured at the start of the text: hit testing needs it in the window
      e.scrollIntoView({ block: 'center', inline: 'center' });
      const range = document.createRange();
      range.selectNodeContents(text);
      const r = range.getBoundingClientRect();
      const x = r.left + Math.min(r.width / 2, 6), y = r.top + r.height / 2;
      if (!r.width || x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      const [ratio, bg] = paintUnder(e, x, y).map((b) => [contrastRatio(blend(fg, b, a), b), b] as const).sort((p, q) => p[0] - q[0])[0];
      const px = parseFloat(s.fontSize), bold = Number(s.fontWeight) >= 700;
      const need = px >= 24 || (bold && px >= 18.6) ? 3 : 4.5;
      const key = `${fg.join(',')}|${bg.map(Math.round).join(',')}`;
      if (ratio < need && !seen.has(key)) {
        seen.add(key);
        out.push({ kind: 'contrast', block: n, message: t('tools.renderContrast', { text: (e.textContent ?? '').trim().slice(0, 30), ratio: (Math.floor(ratio * 10) / 10).toFixed(1), need }) });
      }
    }
  });
  for (const st of hittable) st.remove();
  scrollTo(0, 0);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Marks for dyadox diff: added green, changed yellow, removed red (fixed colors, only in the image)

const MARK_COLOR = { added: '#16a34a', changed: '#d97706', removed: '#dc2626' };

function applyMark(root: Element, m: Mark) {
  const all = [...deep(root)];
  // Elements and groups
  const node = (id: string) => all.find((e) => (e.classList.contains('sd-node') || e.classList.contains('sd-group')) && (e as HTMLElement).dataset.id === id) as HTMLElement | undefined;
  const edge = ([from, to]: string[]) => all.filter((e) => (e.classList.contains('sd-edge') || e.localName === 'foreignObject') && e.getAttribute('data-from') === from && e.getAttribute('data-to') === to);
  for (const kind of ['added', 'changed', 'removed'] as const) {
    const color = MARK_COLOR[kind];
    for (const id of m[kind] ?? []) {
      const el = node(id);
      if (el) el.style.cssText += `;outline:3px solid ${color};outline-offset:3px;`;
    }
    const edges = kind === 'added' ? m.edgesAdded : kind === 'changed' ? m.edgesChanged : m.edgesRemoved;
    for (const pair of edges ?? []) {
      for (const g of edge(pair)) {
        g.querySelectorAll<SVGElement>('.sd-edge-line').forEach((l) => { l.style.stroke = color; l.style.strokeWidth = '2.6'; });
        g.querySelectorAll<HTMLElement>('.sd-edge-label').forEach((l) => { l.style.outline = `2px solid ${color}`; });
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Static export (dyadox build)

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const escText = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (t: string) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
/** Internal data of the editor, of no use in static HTML */
const DROP_ATTR = /^data-sd-(start|inner|file|depth|editable|link|anchor|code|lines)$|^contenteditable$/;

/** CSS of a stylesheet as text; rules for the other color scheme are dropped, the drawn one applies fixed. */
function sheetRules(sheet: CSSStyleSheet): string[] {
  const out: string[] = [];
  let rules: CSSRuleList;
  try { rules = sheet.cssRules; } catch { return []; }
  for (const r of Array.from(rules)) {
    if (r instanceof CSSMediaRule && /prefers-color-scheme/.test(r.conditionText)) {
      if (matchMedia(r.conditionText).matches) out.push(...Array.from(r.cssRules).map((x) => x.cssText));
      continue;
    }
    out.push(r.cssText);
  }
  return out;
}
const sheetText = (sheet: CSSStyleSheet) => sheetRules(sheet).join('\n');

function exportPage(sr: ShadowRoot, page: string): Exported {
  const sheets: string[] = [];
  const index = new Map<CSSStyleSheet, number>();
  const ref = (sh: CSSStyleSheet) => {
    let i = index.get(sh);
    if (i === undefined) { i = sheets.length; sheets.push(sheetText(sh)); index.set(sh, i); }
    return i;
  };
  const filesBase = api('/files/');
  const value = (el: Element, name: string, v: string) => {
    if (name === 'href' && el.hasAttribute('data-sd-link')) {
      const anchor = el.getAttribute('data-sd-anchor');
      return `{{page:${el.getAttribute('data-sd-link')}${anchor ? `#${encodeURIComponent(anchor)}` : ''}}}`;
    }
    if ((name === 'src' || name === 'href' || name === 'data') && v.startsWith(filesBase)) {
      let p = v.slice(filesBase.length);
      try { p = decodeURI(p); } catch { /* stays */ }
      return `{{file:${p}}}`;
    }
    return v;
  };
  const ser = (n: Node, raw = false): string => {
    if (n.nodeType === Node.TEXT_NODE) return raw ? n.textContent ?? '' : escText(n.textContent ?? '');
    if (n.nodeType !== Node.ELEMENT_NODE) return '';
    const el = n as Element;
    const tag = el.localName;
    if (tag === 'script') return '';
    let s = `<${tag}`;
    for (const a of Array.from(el.attributes)) if (!DROP_ATTR.test(a.name)) s += ` ${a.name}="${escAttr(value(el, a.name, a.value))}"`;
    s += '>';
    if (VOID_TAGS.has(tag)) return s;
    if (el.shadowRoot) {
      s += '<template shadowrootmode="open">'
        + el.shadowRoot.adoptedStyleSheets.map((sh) => `<link rel="stylesheet" href="{{css:${ref(sh)}}}">`).join('')
        + Array.from(el.shadowRoot.childNodes).map((c) => ser(c)).join('')
        + '</template>';
    }
    const kids = tag === 'template' ? (el as HTMLTemplateElement).content.childNodes : el.childNodes;
    const rawText = tag === 'style';
    return s + Array.from(kids).map((c) => ser(c, rawText)).join('') + `</${tag}>`;
  };
  // Page content into the normal DOM (otherwise jumps to #section do not work), page CSS onto .sd-doc
  const html = Array.from(sr.childNodes).map((c) => ser(c)).join('');
  // The page CSS applies only in the content (@scope), not in the navigation around it; :host becomes the content frame
  const inner: string[] = [], outer: string[] = [];
  for (const sh of sr.adoptedStyleSheets) {
    for (const line of sheetRules(sh)) (/^@(font-face|keyframes|import|property|counter-style)/.test(line) ? outer : inner).push(line);
  }
  const own = `${outer.join('\n')}\n@scope (.sd-doc) {\n${inner.join('\n').replace(/:host\b/g, ':scope')}\n}`;
  const docCss = Array.from(document.styleSheets).map((sh) => sheetText(sh as CSSStyleSheet)).join('\n');
  const h1 = sr.querySelector('h1')?.textContent?.trim();
  return { html, sheets, pageCss: `${docCss}\n${own}`, title: h1 || pageTitle(page, getCached(page) ?? '') };
}

async function run(): Promise<RenderOutcome> {
  // Only the process that started this browser can allow scripts (server/render.ts). Never take that from the address:
  // the app has the same address, and a link in the docs could open it with ?render=
  forceTrust(window.__sdAllowScripts === true);
  setupElements();
  await loadFiles();
  await loadAllTexts();
  await loadComponents();
  if (hasFile('theme.css')) {
    const style = document.createElement('style');
    style.textContent = await getText('theme.css');
    document.head.appendChild(style);
  }
  if (!hasFile(file)) throw new Error(t('tools.renderFileNotFound', { file }));

  document.body.style.cssText = `margin:0;background:var(--doc-bg);color:var(--doc-text);`;
  const host = document.createElement('div');
  host.style.cssText = `width:${width}px;padding:${PAD}px;box-sizing:content-box;background:var(--doc-bg);`;
  document.body.appendChild(host);
  const sr = host.attachShadow({ mode: 'open' });
  const page = new CSSStyleSheet();
  page.replaceSync(':host { display: block; font-family: var(--doc-font); font-size: var(--doc-font-size); line-height: 1.6; color: var(--doc-text); }');
  sr.adoptedStyleSheets = [docSheet, page];
  const body = document.createElement('div');
  // base = length of the front matter: data-sd-start of the components is then the position in the whole file
  const full = (await getText(file)).replace(/\r\n/g, '\n');
  const text = stripFrontmatter(full);
  // Document language of the page before drawing: `lang` from the caller (dyadox build resolves it per page),
  // otherwise front matter `lang`, then dyadox.yaml, then the text
  const project = hasFile(PROJECT_CONFIG_FILE) ? parseProjectConfig(await getText(PROJECT_CONFIG_FILE)).lang : undefined;
  setDocLang(params.get('lang') || resolveDocLang({ page: readFrontmatter(full).data.lang, project, text }));
  host.lang = docLang();
  // Properties bar from the front matter (core/properties.ts) and, in the static build, "Linked from"
  const index = isPage(file) ? buildBacklinks(state.files.filter((f) => f.type === 'file' && isPage(f.path)).map((f) => [f.path, getCached(f.path) ?? ''] as [string, string])) : null;
  const titleOf = (p: string) => { const t = getCached(p); return t === undefined ? undefined : pageTitle(p, t); };
  const opts = { titleOf, supersededBy: index ? supersededBy(index, file) : [] };
  const props = index ? statusBandHtml(file, full, opts) + propertiesHtml(file, full, opts) : '';
  if (props) {
    const head = document.createElement('div');
    mount(head, props, { file, base: -1, depth: 0, editable: false });
    sr.append(head);
  }
  sr.append(body);
  mount(body, text, { file, base: full.length - text.length, depth: 0, editable: false });
  const back = exportMode && index ? backlinksMarkdown(file, index.get(file) ?? []) : '';
  if (back) {
    const foot = document.createElement('div');
    mount(foot, back, { file, base: -1, depth: 0, editable: false });
    sr.append(foot);
  }

  // Expand collapsible sections for the image and the check: diagrams inside should be visible and measured
  // correctly. The static build (exportPage) gets them collapsed again.
  const opened = openAllDetails(sr);
  let report = await whenRendered(sr);
  const more = openAllDetails(sr);
  if (more.length) { opened.push(...more); report = await whenRendered(sr); }
  const blocks = topBlocks(body);
  let chosen: HTMLElement[];
  let num = block;
  if (at !== null) {
    const el = [...deep(body)].find((e) => (e as HTMLElement).dataset?.sdStart === String(at)) as HTMLElement | undefined;
    if (!el) throw new Error(t('tools.renderNoBlockAt', { at }));
    chosen = [el];
    num = Math.max(1, blocks.findIndex((b) => b === el || b.contains(el)) + 1);
  } else {
    if (block > blocks.length) throw new Error(t('tools.renderNoBlock', { block, n: blocks.length }));
    chosen = block ? [blocks[block - 1]] : blocks;
  }
  const single = at !== null || !!block;
  if (mark) for (const c of chosen) applyMark(c, mark);
  const findings = [...measure(chosen, width).map((f) => (single ? { ...f, block: num } : f)), ...themePairs()];
  const errors = [...new Set([...deep(single ? chosen[0] : sr)].filter((e) => e.matches(ERROR_SEL)).map((e) => (e.textContent ?? '').trim()).filter(Boolean))];

  let exported: Exported | undefined;
  if (exportMode) {
    for (const d of opened) d.open = false;
    exported = exportPage(sr, file);
    for (const d of opened) d.open = true;
  }

  // Unfold scroll areas for the image: the PNG should show the whole diagram, not only the visible part
  for (const e of [...deep(sr)] as HTMLElement[]) {
    const s = getComputedStyle(e);
    if (/auto|scroll|hidden/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1 && !e.closest('.sd-node, .sd-sr')) e.style.overflow = 'visible';
  }
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  const right = (els: Element[]) => Math.max(0, ...els.flatMap((e) => [...deep(e)].map((x) => x.getBoundingClientRect().right)));

  // Clip: whole page or the block with some margin
  let r = host.getBoundingClientRect();
  r = new DOMRect(r.x, r.y, Math.max(r.width, right(chosen) + PAD - r.x), r.height);
  if (single) {
    const b = chosen[0].getBoundingClientRect();
    const m = 12;
    r = new DOMRect(b.x - m, b.y - m, Math.max(b.right, right(chosen)) - b.x + 2 * m, b.height + 2 * m);
  }
  return {
    exported,
    ok: report.ok && !errors.length,
    rect: { x: Math.max(0, r.x + scrollX), y: Math.max(0, r.y + scrollY), width: Math.ceil(r.width), height: Math.ceil(r.height) },
    blocks: blocks.length, findings, errors, pending: report.pending, broken: report.broken,
    blockedScripts: [...deep(sr)].reduce((n, e) => n + (e.matches('.sd-trust') ? Number((e as HTMLElement).dataset.scripts) || 0 : 0), 0),
  };
}

window.__sdRender = run();
