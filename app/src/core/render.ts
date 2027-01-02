// Rendering pipeline: Markdown + HTML + plugin tags → DOM.
import MarkdownIt from 'markdown-it';
import { segment, findElements, readOpenTag, readElement, escapeAttr, findParts } from './scan';
import { pluginFor, isPluginTag, isWide, onPluginRegistered, typeRestore, type PluginCtx, type PluginDef } from './registry';
import { resolveLink, ext, dirname, isOutside } from './paths';
import { state, getText, getCached, subscribe, readLayout, ensureLayoutLoaded, layoutPath, writeLayout, replaceRange, hasFile, hasDir, hasLayout, noticeNeedsFolder } from './store';
import { headingSlug, headingsOf, lineAnchor } from './linkCheck';
import { pageTitle } from './printDoc';
import { mediaFor, mediaCards, fileUrl } from './mediaRender';
import { parseMediaTitle } from './media';
import { parseVideoUrl, embedHtml, pageUrl, providerName } from './videoEmbed';
import { ensureId } from './ops';
import { fenceHtml } from './codeHighlight';
import { convertMermaid, findMermaidBlocks, componentFor } from './mermaid';
import { taskPrefix } from './tasks';
import { beginRender, endRender } from './ready';
import { isTrusted, setHtml, trustFixed } from './trust';
import { outsideSingle, single } from './single';
import { setTrusted } from './trustPrefs';
import { t } from './i18n';
import { followTheme } from './colorScheme';
import docCss from '../theme/doc.css?inline';

export const docSheet = new CSSStyleSheet();
// Broken links and missing embeds (linkCheck.ts): same marking as in the editor
const BROKEN_CSS = `
  a.sd-broken { color: var(--doc-danger); text-decoration: underline line-through wavy var(--doc-danger); text-decoration-thickness: 1px; }
  .sd-missing { color: var(--doc-danger); font: 13px var(--doc-font-mono); border: 1px dashed var(--doc-danger); border-radius: var(--doc-radius);
    padding: 10px 12px; margin: 4px 0; }
  .sd-missing.sd-needs-folder { color: var(--doc-muted); border-color: var(--doc-muted); }
  .sd-missing small { display: block; color: var(--doc-muted); font: 12px var(--doc-font); margin-top: 2px; }
`;
docSheet.replaceSync(docCss + BROKEN_CSS);

/** Is the target of a link missing in the space? (folders count as present; without a docs folder, as in the embed bundle, nothing is; nor is anything next to a single file, core/single.ts) */
const missing = (target: string) => !!state.root && !outsideSingle(target) && !hasFile(target) && !hasDir(target);
/** Next to the only file and not listed: nobody knows whether it exists (core/single.ts). */
const unknown = (target: string) => outsideSingle(target) && !hasFile(target);
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Placeholder for a missing .viz embed (instead of an empty box). */
export function missingVizHtml(path: string): string {
  if (unknown(path)) return `<div class="sd-missing sd-needs-folder" title="${esc(path)}">${esc(t('content.renderVizNeedsFolder', { path }))}<small>${esc(t('content.renderNeedsFolderHint'))}</small></div>`;
  return `<div class="sd-missing" title="${esc(t('content.renderTargetMissing', { path }))}">${esc(t('content.renderVizMissing', { path }))}<small>${esc(t('content.renderVizMissingHint'))}</small></div>`;
}

export interface RenderCtx {
  file: string;      // file the text comes from
  base: number;      // position of the text in the file (-1 = no positions)
  map?: (pos: number) => number;  // instead of base: position mapping (e.g. after removing indentation)
  depth: number;
  editable: boolean;
}

// Code blocks with highlighting per language, {3-5}, lines, diff (as in Live Preview, core/codeHighlight.ts)
const md = new MarkdownIt({ html: true, linkify: true, breaks: false, highlight: (code, lang, attrs) => fenceHtml(code, `${lang} ${attrs}`) });

// ```mermaid: shown as the Dyadox diagram it converts to (core/mermaid.ts), read-only, with a hint and,
// in the editor, a button that writes the converted diagram into the file. Not convertible: normal code block.
const defaultFence = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, idx, opts, env: { file: string; depth: number; editable: boolean }, self) => {
  const tok = tokens[idx];
  if (tok.info.trim().split(/\s+/)[0].toLowerCase() !== 'mermaid') return defaultFence(tokens, idx, opts, env, self);
  const r = convertMermaid(tok.content);
  const def = r.ok ? pluginFor(r.tag) : undefined;
  if (!r.ok || !def) return defaultFence(tokens, idx, opts, env, self);
  const attrs = Object.entries(r.attrs).map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
  const el = `<${def.name}${attrs} data-sd-file="${escapeAttr(env.file)}" data-sd-start="-1" data-sd-inner="-1" data-sd-depth="${env.depth}"><script type="text/x-sd">${r.body.replace(/<\/script/gi, '<\\/script')}</script></${def.name}>`;
  const note = t(!r.dropped.length ? 'content.mermaidShown' : r.tag === 'bars' ? 'content.mermaidShownChartLossy' : r.tag === 'flow' ? 'content.mermaidShownLossy' : 'content.mermaidShownPartly', { title: def.title });
  const button = env.editable ? `<button type="button" class="sd-mermaid-convert" data-file="${escapeAttr(env.file)}" data-code="${escapeAttr(tok.content)}">${esc(t('content.mermaidConvert'))}</button>` : '';
  return `<div class="sd-mermaid">${el}<div class="sd-mermaid-note"><span>${esc(note)}</span>${button}</div></div>\n`;
};

/** Button "convert": replaces the Mermaid block with the same code in the file by the Dyadox diagram. */
const mermaidWatched = new WeakSet<ShadowRoot | HTMLElement>();
function convertOnClick(container: ShadowRoot | HTMLElement) {
  if (mermaidWatched.has(container)) return;
  mermaidWatched.add(container);
  container.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest?.('.sd-mermaid-convert') as HTMLElement | null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const file = btn.dataset.file ?? '';
    const text = getCached(file) ?? '';
    const code = (btn.dataset.code ?? '').replace(/\n$/, '');
    const block = findMermaidBlocks(text).find((b) => b.code.replace(/\n$/, '') === code);
    const r = block && convertMermaid(block.code);
    if (!block || !r?.ok) return;
    const nl = text.slice(block.start, block.end).endsWith('\n') ? '\n' : '';
    replaceRange(file, block.start, block.end, componentFor(r, block.indent) + nl);
  });
}

md.renderer.rules.image = (tokens, idx, _opts, env: { file: string; depth: number; editable: boolean }) => {
  const tok = tokens[idx];
  const src = tok.attrGet('src') ?? '';
  const alt = tok.content;
  const target = resolveLink(env.file, src);
  if (target && ext(target) === '.viz') {
    if (missing(target) || unknown(target)) return missingVizHtml(target);
    const params = tok.attrGet('title') ?? '';
    return `<sd-viz src="${escapeAttr(target)}" data-title="${escapeAttr(alt)}" data-params="${escapeAttr(params)}" data-sd-depth="${env.depth + 1}" data-sd-wide${env.editable ? ' data-sd-editable="1"' : ''}></sd-viz>`;
  }
  // Image, PDF or attachment card, width from the title ("=400"); small inside a sentence (core/mediaRender.ts)
  const inline = tokens.some((x, i) => i !== idx && !(x.type === 'softbreak' || (x.type === 'text' && !x.content.trim())));
  if (target) return mediaFor(target, alt, tok.attrGet('title'), inline);
  const width = parseMediaTitle(tok.attrGet('title')).width;
  // ![Title](https://youtu.be/…): card with play button (core/videoEmbed.ts), inside a sentence a link
  const video = parseVideoUrl(src);
  if (video) return inline ? `<a href="${escapeAttr(pageUrl(video))}" target="_blank" rel="noopener">▶ ${esc(alt || t('content.renderVideoFallback', { provider: providerName(video) }))}</a>` : embedHtml(video, alt, width);
  return `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}"${width ? ` style="width:${escapeAttr(width)}"` : ''}>`;
};

const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Link to code out of the space ("../src/X.cs#L42"): the app shows the file with the lines marked (App.vue). */
function codeAttrs(file: string, href: string): Record<string, string> | null {
  const target = resolveLink(file, href, true);
  if (!target || !isOutside(target)) return null;
  const lines = lineAnchor(safeDecode(href.slice(href.indexOf('#') + 1)));
  return { href, 'data-sd-code': target, ...(lines ? { 'data-sd-lines': lines } : {}) };
}

/** Attributes of a link from `file` outside of Markdown (graph elements): the same as link_open sets. */
export function linkAttrs(file: string, href: string): Record<string, string> {
  const code = codeAttrs(file, href);
  if (code) return code;
  const target = href.startsWith('#') ? file : resolveLink(file, href);
  if (!target) return { href, target: '_blank', rel: 'noopener' };
  const a: Record<string, string> = { 'data-sd-link': target, href: `#/${encodeURI(target)}` };
  const hash = href.indexOf('#');
  if (hash >= 0 && hash < href.length - 1) a['data-sd-anchor'] = safeDecode(href.slice(hash + 1));
  if (missing(target)) Object.assign(a, { class: 'sd-broken', title: t('content.renderTargetMissing', { path: target }) });
  // Preview on hover: title of the page and of the section
  const text = !a.title && ext(target) === '.md' ? getCached(target) : undefined;
  if (text !== undefined) {
    const anchor = a['data-sd-anchor']?.toLowerCase();
    const h = anchor ? headingsOf(text).find((x) => x.slug === anchor || x.text.toLowerCase() === anchor) : undefined;
    a.title = h ? `${pageTitle(target, text)} › ${h.text}` : pageTitle(target, text);
  }
  return a;
}

const defaultLinkOpen = md.renderer.rules.link_open ?? ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));
md.renderer.rules.link_open = (tokens, idx, opts, env: { file: string }, self) => {
  const tok = tokens[idx];
  const href = tok.attrGet('href') ?? '';
  const target = resolveLink(env.file, href);
  const code = codeAttrs(env.file, href);
  if (code) for (const [k, v] of Object.entries(code)) tok.attrSet(k, v);
  else if (target) {
    tok.attrSet('data-sd-link', target);
    // Remember the section (print turns it into a jump within the document, ui/print.ts)
    const hash = href.indexOf('#');
    if (hash >= 0 && hash < href.length - 1) tok.attrSet('data-sd-anchor', safeDecode(href.slice(hash + 1)));
    tok.attrSet('href', `#/${encodeURI(target)}`);
    if (missing(target)) { tok.attrJoin('class', 'sd-broken'); tok.attrSet('title', t('content.renderTargetMissing', { path: target })); }
  } else {
    tok.attrSet('target', '_blank');
    tok.attrSet('rel', 'noopener');
  }
  return defaultLinkOpen(tokens, idx, opts, env, self);
};

// Headings get anchors like in GitLab (headingSlug), so that links with #section fit
md.renderer.rules.heading_open = (tokens, idx, opts, env: { slugs?: Map<string, number> }, self) => {
  const inline = tokens[idx + 1];
  const base = headingSlug(inline?.children?.map((c) => c.content).join('') ?? inline?.content ?? '');
  const seen = (env.slugs ??= new Map());
  const n = seen.get(base) ?? 0;
  seen.set(base, n + 1);
  if (base && !tokens[idx].attrGet('id')) tokens[idx].attrSet('id', n ? `${base}-${n}` : base);
  return self.renderToken(tokens, idx, opts);
};

// Task lists like in GitLab (core/tasks.ts): "- [ ] Text" → checkbox before the text, list without bullets
md.core.ruler.after('inline', 'sd-tasks', (state) => {
  const tokens = state.tokens;
  for (let i = 2; i < tokens.length; i++) {
    const inline = tokens[i];
    if (inline.type !== 'inline' || tokens[i - 1].type !== 'paragraph_open' || tokens[i - 2].type !== 'list_item_open') continue;
    const first = inline.children?.[0];
    const task = first?.type === 'text' ? taskPrefix(first.content) : null;
    if (!first || !task) continue;
    first.content = first.content.slice(task.length);
    const box = new state.Token('html_inline', '', 0);
    box.content = `<input type="checkbox" class="sd-task" disabled${task.checked ? ' checked' : ''}> `;
    inline.children!.unshift(box);
    tokens[i - 2].attrJoin('class', task.checked ? 'sd-task-item sd-task-done' : 'sd-task-item');
    // The enclosing list: the last opening list token one level up
    for (let j = i - 3; j >= 0; j--) {
      const t = tokens[j];
      if ((t.type === 'bullet_list_open' || t.type === 'ordered_list_open') && t.level === tokens[i - 2].level - 1) {
        if (!(t.attrGet('class') ?? '').includes('sd-task-list')) t.attrJoin('class', 'sd-task-list');
        break;
      }
    }
  }
});

/** `slugs`: shared across several Markdown pieces of a page, so that equal headings get unique anchors. */
export function renderMarkdown(text: string, ctx: RenderCtx, slugs?: Map<string, number>): string {
  return md.render(text, { file: ctx.file, depth: ctx.depth, editable: ctx.editable, slugs });
}

function pluginMarkup(text: string, start: number, innerStart: number, innerEnd: number, outerEnd: number, ctx: RenderCtx): string {
  const open = readOpenTag(text, start)!;
  const def = pluginFor(open.name)!;
  const raw = text.slice(innerStart, innerEnd);
  const attrs = open.attrs.map((a) => ` ${a.name}="${escapeAttr(a.value)}"`).join('');
  const abs = toAbs(ctx, start);
  const absInner = toAbs(ctx, innerStart);
  void outerEnd;
  return `<${def.name}${attrs} data-sd-file="${escapeAttr(ctx.file)}" data-sd-start="${abs}" data-sd-inner="${absInner}" data-sd-depth="${ctx.depth}"${isWide(def) ? ' data-sd-wide' : ''}${ctx.editable ? ' data-sd-editable="1"' : ''}><script type="text/x-sd">${raw.replace(/<\/script/gi, '<\\/script')}</script></${def.name}>`;
}

function toAbs(ctx: RenderCtx, p: number): number {
  if (ctx.base < 0) return -1;
  return ctx.map ? ctx.map(p) : ctx.base + p;
}

/** Replaces plugin tags inside HTML (any depth, not inside other plugins). */
function processHtml(text: string, offset: number, ctx: RenderCtx): string {
  const els = findElements(text, isPluginTag);
  let out = '';
  let last = 0;
  for (const el of els) {
    out += text.slice(last, el.outerStart);
    const sub: RenderCtx = ctx.map ? { ...ctx, map: (p) => ctx.map!(p + offset) } : { ...ctx, base: ctx.base >= 0 ? ctx.base + offset : -1 };
    out += pluginMarkup(text, el.outerStart, el.innerStart, el.innerEnd, el.outerEnd, sub);
    last = el.outerEnd;
  }
  return out + text.slice(last);
}

export function renderToHtml(text: string, ctx: RenderCtx): { html: string; scripts: string[] } {
  const scripts: string[] = [];
  let html = '';
  let mdBuf = '';
  // Pieces between components and <details> (core/scan.ts) count equal headings together
  const slugs = new Map<string, number>();
  const flush = () => {
    if (mdBuf.trim()) html += renderMarkdown(mdBuf, ctx, slugs);
    mdBuf = '';
  };
  for (const s of segment(text, isPluginTag)) {
    const slice = text.slice(s.start, s.end);
    if (s.kind === 'md') { mdBuf += slice; continue; }
    flush();
    if (s.kind === 'plugin') {
      html += pluginMarkup(text, s.tag.outerStart, s.tag.innerStart, s.tag.innerEnd, s.tag.outerEnd, ctx);
    } else if (s.kind === 'script') {
      scripts.push(text.slice(s.tag.innerStart, s.tag.innerEnd));
    } else if (s.kind === 'style') {
      html += slice;
    } else {
      html += processHtml(slice, s.start, ctx);
    }
  }
  flush();
  return { html, scripts };
}

/** Redirects relative paths in src/href to the documentation folder. */
function rewriteUrls(root: ParentNode, file: string) {
  root.querySelectorAll<HTMLElement>('[src],[href]').forEach((el) => {
    if (el.tagName === 'SD-VIZ') return;
    // <code-file src> is a path relative to the page that the component resolves itself, not an address
    if (el.localName === 'code-file' || el.localName === 'sd-code-file') return;
    for (const a of ['src', 'href']) {
      const v = el.getAttribute(a);
      if (!v || el.hasAttribute('data-sd-link') || v.startsWith('#') || v.startsWith(fileUrl(''))) continue;
      const target = resolveLink(file, v);
      if (!target) continue;
      if (a === 'href' && ext(target) === '.md') {
        el.setAttribute('data-sd-link', target);
        el.setAttribute('href', `#/${encodeURI(target)}`);
        if (missing(target)) { el.classList.add('sd-broken'); el.setAttribute('title', t('content.renderTargetMissing', { path: target })); }
      } else {
        el.setAttribute(a, fileUrl(target));
      }
    }
  });
}

/** Renders text into a container and runs scripts with `root` instead of `document`. */
/** Makes tags without a type (e.g. type file deleted) visible instead of swallowing them silently. */
function markUnknownTypes(root: ParentNode) {
  for (const el of root.querySelectorAll('*')) {
    const tagName = el.tagName.toLowerCase();
    if (tagName.startsWith('sd-')) continue;
    const unknown = el instanceof HTMLUnknownElement || (tagName.includes('-') && !(el instanceof SVGElement) && !customElements.get(tagName));
    if (!unknown) continue;
    const hint = document.createElement('div');
    hint.className = 'sd-unknown';
    const name = tagName.replace(/^sd-/, '');
    if (typeRestore.can(name)) {
      // A type from the catalog that the docs deleted: one click brings it back
      hint.textContent = t('content.renderMissingCatalogType', { tag: tagName }) + ' ';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sd-restore';
      btn.textContent = t('content.renderRestoreType');
      btn.addEventListener('click', (e) => { e.stopPropagation(); btn.disabled = true; void typeRestore.run(name); });
      hint.appendChild(btn);
    } else hint.textContent = t('content.renderUnknownType', { tag: tagName });
    if (el.id) hint.id = el.id; // position on the board is kept
    el.replaceWith(hint);
  }
}

/**
 * Views inside a collapsed <details> are invisible while drawing and measure themselves wrongly (width 0).
 * So redraw them when expanding. `toggle` does not bubble, hence the capture phase on the container.
 */
const toggleWatched = new WeakSet<ShadowRoot | HTMLElement>();
function redrawOnToggle(container: ShadowRoot | HTMLElement) {
  if (toggleWatched.has(container)) return;
  toggleWatched.add(container);
  container.addEventListener('toggle', (e) => {
    const d = e.target;
    if (d instanceof HTMLDetailsElement && d.open) redrawIn(d);
  }, true);
}

/** Redraws the views in `root` (counts as "not finished yet" until done, core/ready.ts). */
function redrawIn(root: ParentNode) {
  for (const el of Array.from(root.querySelectorAll('[data-sd-file], sd-viz'))) {
    const x = el as HTMLElement & { scheduleRender?: () => void; schedule?: () => void };
    (x.scheduleRender ?? x.schedule)?.call(x);
  }
}

/**
 * Expands all <details>, also inside views (shadow DOM). For print and image, where there is no expanding
 * and diagrams must be measured correctly. Returns the expanded ones, to restore the state.
 */
export function openAllDetails(root: ParentNode): HTMLDetailsElement[] {
  const opened: HTMLDetailsElement[] = [];
  const walk = (r: ParentNode) => {
    for (const el of Array.from(r.querySelectorAll('*'))) {
      if (el instanceof HTMLDetailsElement && !el.open) { el.open = true; opened.push(el); redrawIn(el); }
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(root);
  return opened;
}

export function mount(container: ShadowRoot | HTMLElement, text: string, ctx: RenderCtx) {
  const { html, scripts } = renderToHtml(text, ctx);
  setHtml(container, html);
  redrawOnToggle(container);
  if (ctx.editable) convertOnClick(container);
  rewriteUrls(container, ctx.file);
  mediaCards(container);
  markUnknownTypes(container);
  const root = container;
  // before the content, so the reason is visible before someone clicks a dead button
  if (scripts.length && !isTrusted()) { container.prepend(blockedNotice(scripts.length)); return; }
  for (const code of scripts) {
    try {
      const doc = {
        querySelector: (s: string) => root.querySelector(s),
        querySelectorAll: (s: string) => root.querySelectorAll(s),
        getElementById: (id: string) => root.querySelector(`#${CSS.escape(id)}`),
        createElement: (t: string) => document.createElement(t),
        createElementNS: (ns: string, t: string) => document.createElementNS(ns, t),
      };
      new Function('root', 'document', code)(root, doc);
    } catch (e) {
      const err = document.createElement('div');
      err.className = 'sd-error';
      err.textContent = t('content.renderScriptError', { message: (e as Error).message });
      container.appendChild(err);
    }
  }
}

/** Notice instead of the script, as long as the folder is not trusted (core/trust.ts). */
function blockedNotice(n: number): HTMLElement {
  const box = document.createElement('div');
  box.className = 'sd-trust';
  box.setAttribute('role', 'note');
  box.dataset.scripts = String(n);   // counted by the render mode
  const text = document.createElement('span');
  text.textContent = t('content.renderScriptsBlocked', { n });
  if (trustFixed()) {
    text.textContent = t('content.renderScriptsNever', { n });
    box.append(text);
    return box;
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = t('content.renderTrustFolder');
  btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); void setTrusted(true); });
  box.append(text, btn);
  return box;
}

// ---------------------------------------------------------------------------------------------
// Plugin elements

function ordinal(fileText: string, def: { name: string; alias: string }, pos: number): number {
  const re = new RegExp(`<(?:${def.name}|${def.alias})(?=[\\s/>])`, 'gi');
  let n = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(fileText)) && m.index < pos) n++;
  return n;
}

export function layoutKeyFor(def: { name: string; alias: string }, id: string | undefined, fileText: string, pos: number) {
  return id || `${def.alias}#${ordinal(fileText, def, pos)}`;
}

const pluginSheets = new Map<string, CSSStyleSheet>();

/** Creates the custom element of a plugin or updates its CSS (plugins can change at runtime). */
function ensureElement(name: string) {
  const def0 = pluginFor(name)!;
  let sheet = pluginSheets.get(name);
  if (!sheet) { sheet = new CSSStyleSheet(); pluginSheets.set(name, sheet); }
  sheet.replaceSync(def0.css ?? '');
  followTheme(sheet); // the CSS of a diagram type may have its own dark variant
  if (customElements.get(name)) return;
  {
    customElements.define(name, class extends HTMLElement {
      private unsub: (() => void)[] = [];
      private renderTimer = 0;
      private onPlugins = () => this.scheduleRender();
      connectedCallback() {
        if (!this.shadowRoot) {
          const sr = this.attachShadow({ mode: 'open' });
          sr.adoptedStyleSheets = [docSheet, pluginSheets.get(name)!, pluginChromeSheet];
        }
        window.addEventListener('sd-plugins-changed', this.onPlugins);
        const file = this.dataset.sdFile ?? '';
        if (hasLayout(file)) {
          const lp = layoutPath(file);
          this.unsub.push(subscribe(lp, () => this.scheduleRender()));
          // Positions arrive later: until then the element counts as "not finished yet" (core/ready.ts)
          beginRender(this);
          ensureLayoutLoaded(file).then(() => this.scheduleRender()).finally(() => endRender(this));
        }
        this.doRender();
      }
      disconnectedCallback() {
        this.unsub.forEach((u) => u());
        this.unsub = [];
        window.removeEventListener('sd-plugins-changed', this.onPlugins);
      }
      scheduleRender() {
        if (!this.renderTimer) beginRender(this);
        clearTimeout(this.renderTimer);
        this.renderTimer = window.setTimeout(() => {
          this.renderTimer = 0;
          try { this.doRender(); } finally { endRender(this); }
        }, 30);
      }
      doRender() {
        const def = pluginFor(name);
        if (!def) { this.shadowRoot!.innerHTML = `<div class="sd-error">${t('content.renderTypeUndefined', { name })}</div>`; return; }
        const raw = this.querySelector(':scope > script[type="text/x-sd"]')?.textContent?.replace(/<\\\/script/gi, '</script') ?? '';
        const attrs: Record<string, string> = {};
        for (const a of Array.from(this.attributes)) if (!a.name.startsWith('data-sd-')) attrs[a.name] = a.value;
        const file = this.dataset.sdFile ?? '';
        const outerStart = Number(this.dataset.sdStart ?? -1);
        const innerStart = Number(this.dataset.sdInner ?? -1);
        const depth = Number(this.dataset.sdDepth ?? 0);
        const editable = this.dataset.sdEditable === '1';
        const fileText = getCached(file) ?? '';
        const layoutFile = hasLayout(file) ? file : null;
        const key = layoutKeyFor(def, attrs.id, fileText, outerStart);
        const positions = layoutFile ? readLayout(layoutFile)[key] : undefined;
        const root = this.shadowRoot!;
        const ctx: PluginCtx = {
          el: this, root, raw, attrs, file, outerStart, innerStart, layoutKey: key, layoutFile, positions, editable, depth,
          savePositions: editable && layoutFile && outerStart >= 0 ? (moves, remove = []) => {
            // Without the folder there is no layout.json (core/single.ts): the notice says so and the element goes back
            if (single.value) { noticeNeedsFolder(); this.scheduleRender(); return; }
            const id = ensureId(file, outerStart, def.alias);
            const next = { ...(readLayout(layoutFile)[key] ?? {}), ...moves };
            for (const r of remove) delete next[r];
            writeLayout(layoutFile, id, next);
          } : undefined,
          editRaw: editable && outerStart >= 0 ? (update) => {
            const text = getCached(file) ?? '';
            const el = readElement(text, outerStart);
            if (el && !el.selfClosing) replaceRange(file, el.innerStart, el.innerEnd, update(text.slice(el.innerStart, el.innerEnd)), 'preview');
          } : undefined,
          renderFragment: (container, text, offsetInRaw) => {
            if (depth > 8) { container.textContent = '…'; return; }
            const d = dedentMap(text);
            mount(container, d.text, { file, base: innerStart >= 0 ? innerStart + offsetInRaw : -1, map: innerStart >= 0 ? (p) => innerStart + offsetInRaw + d.map(p) : undefined, depth: depth + 1, editable });
          },
          linkAttrs: (href) => linkAttrs(file, href),
        };
        Array.from(root.children).filter((x) => x.classList.contains('sd-edit-btn') || x.classList.contains('sd-explain') || x.classList.contains('sd-error')).forEach((x) => x.remove());
        try {
          const r = def.render(ctx);
          if (r instanceof Promise) {
            beginRender(this);
            r.catch((e) => showError(root, e)).finally(() => endRender(this));
          }
        } catch (e) {
          showError(root, e);
        }
        // CSS of the file also applies inside the plugin (parts, board elements, card content)
        if (def.htmlContent || def.parts) {
          const css = fileText && fileCss(fileText);
          if (css) applyFileCss(root, fileText);
        }
        if (editable && outerStart >= 0 && !this.closest('[data-sd-own-editor]')) addEditButton(root, def.title, () => openEditor({ kind: 'plugin', file, start: outerStart }));
        if (explaining && isDiagram(def) && outerStart >= 0 && !this.closest('[data-sd-own-editor]')) addExplainButton(root, { file, start: outerStart, content: raw, type: def.alias, title: attrs.title || def.title });
      }
    });
  }
}

function showError(root: ShadowRoot, e: unknown) {
  const div = document.createElement('div');
  div.className = 'sd-error';
  div.textContent = `${(e as Error).message ?? e}`;
  root.appendChild(div);
}

const CHROME_CSS = `
  .sd-edit-btn { position: absolute; top: 6px; right: 6px; z-index: 20; opacity: 0; transition: opacity var(--ui-dur-quick, 90ms) var(--ui-ease-snap, ease-out);
    font: 600 12px var(--ui-font, var(--doc-font)); background: var(--ui-raised, var(--doc-bg)); color: var(--ui-text, var(--doc-text)); border: 0;
    border-radius: var(--ui-r-m); padding: 4px 10px; cursor: pointer; box-shadow: var(--ui-shadow-2, 0 2px 8px rgba(0,0,0,.15)); }
  .sd-edit-btn:hover { color: var(--ui-accent, var(--doc-primary)); }
  /* Only shown in an editable preview (file editor): visible right away, so the way into the diagram editor is clear */
  .sd-edit-btn { opacity: .85; }
  :host(:hover) > .sd-edit-btn, .sd-edit-btn:focus { opacity: 1; }
  /* The app sets --sd-explain while its assistant can be used; elsewhere (print, export, embedded) the button is not there */
  .sd-explain { display: var(--sd-explain, none); position: absolute; bottom: 6px; right: 6px; z-index: 20; opacity: var(--sd-explain-on, 0); transition: opacity var(--ui-dur-quick, 90ms) var(--ui-ease-snap, ease-out);
    font: 600 12px var(--ui-font, var(--doc-font)); background: var(--ui-raised, var(--doc-bg)); color: var(--ui-text, var(--doc-text)); border: 0;
    border-radius: var(--ui-r-m); padding: 4px 10px; cursor: pointer; box-shadow: var(--ui-shadow-2, 0 2px 8px rgba(0,0,0,.15)); }
  :host(:hover) > .sd-explain, .sd-explain:focus-visible { opacity: 1; }
  .sd-explain:hover { color: var(--ui-accent, var(--doc-primary)); }
  /* --sd-explain-on: a block of the text around it is under the pointer or selected (editors/livePreview.ts) */
  @media (hover: none) { .sd-explain { opacity: .85; } }
  .sd-error { color: var(--doc-danger); font: 13px var(--doc-font-mono); white-space: pre-wrap;
    border: 1px dashed var(--doc-danger); border-radius: var(--doc-radius); padding: 8px; margin: 4px 0; }
`;
const pluginChromeSheet = new CSSStyleSheet();
pluginChromeSheet.replaceSync(`:host { display: block; position: relative; }` + CHROME_CSS);

function addEditButton(root: ShadowRoot, title: string, onClick: () => void) {
  const b = document.createElement('button');
  b.className = 'sd-edit-btn';
  b.textContent = `✎ ${t('content.renderEditTitle', { title })}`;
  b.title = t('content.renderEditTitle', { title });
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  root.appendChild(b);
}

/** Shorthand or a graph, not a building block such as a card or a figure. */
const isDiagram = (def: PluginDef) => !def.htmlContent && (def.textContent || def.editor === 'graph' || def.editor === 'timeline');

/** `start` is where the diagram stood when it was drawn; `content` finds out whether it still stands there. */
export interface ExplainRequest { file: string; start: number; title: string; content?: string; type?: string }

let explaining: ((r: ExplainRequest) => void) | null = null;

/** The app has an assistant that explains diagrams: each gets a button for it. Shown while --sd-explain is set. */
export function explainDiagramsWith(run: (r: ExplainRequest) => void): void {
  explaining = run;
}

function addExplainButton(root: ShadowRoot, r: ExplainRequest) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'sd-explain';
  b.textContent = t('content.renderExplain');
  b.title = t('content.renderExplainTitle', { title: r.title });
  // In the live preview a click on a diagram opens its text
  b.addEventListener('mousedown', (e) => e.stopPropagation());
  b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); explaining?.(r); });
  root.appendChild(b);
}

export type OpenRequest =
  | { kind: 'plugin'; file: string; start: number }
  | { kind: 'viz'; file: string }
  | { kind: 'page'; file: string };

export function openEditor(req: OpenRequest) {
  window.dispatchEvent(new CustomEvent('sd-open', { detail: req }));
}

/**
 * Opens a .viz file for editing. If it consists of a single component only (e.g. a
 * C4 diagram), it goes straight to that component's editor instead of the HTML editor of the file.
 */
export async function openViz(file: string) {
  const text = getCached(file) ?? await getText(file);
  const els = findElements(text, (n) => isPluginTag(n));
  const only = els.length === 1 && !text.slice(0, els[0].outerStart).trim() && !text.slice(els[0].outerEnd).trim();
  openEditor(only ? { kind: 'plugin', file, start: els[0].outerStart } : { kind: 'viz', file });
}

// ---------------------------------------------------------------------------------------------
// <sd-viz src="…">: embeds a .viz file

class SdViz extends HTMLElement {
  private unsub: (() => void)[] = [];
  private timer = 0;
  connectedCallback() {
    if (!this.shadowRoot) {
      const sr = this.attachShadow({ mode: 'open' });
      sr.adoptedStyleSheets = [docSheet, vizChromeSheet];
    }
    const src = this.getAttribute('src') ?? '';
    this.unsub.push(subscribe(src, () => this.schedule()));
    this.unsub.push(subscribe(layoutPath(src), () => this.schedule()));
    beginRender(this);
    Promise.all([getText(src), ensureLayoutLoaded(src)]).then(() => this.draw()).finally(() => endRender(this));
  }
  disconnectedCallback() {
    this.unsub.forEach((u) => u());
    this.unsub = [];
  }
  schedule() {
    if (!this.timer) beginRender(this);
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      try { this.draw(); } finally { endRender(this); }
    }, 60);
  }
  draw() {
    const src = this.getAttribute('src') ?? '';
    const depth = Number(this.dataset.sdDepth ?? 1);
    const editable = this.dataset.sdEditable === '1';
    const sr = this.shadowRoot!;
    const text = getCached(src);
    const params = Object.fromEntries((this.dataset.params ?? '').split(/[\s;]+/).filter(Boolean).map((p) => p.split('=')));
    if (params.height) this.style.height = /^\d+$/.test(params.height) ? `${params.height}px` : params.height;
    if (missing(src) || unknown(src) || text === undefined || text === '' && !getCached(src)) {
      sr.innerHTML = missingVizHtml(src);
      return;
    }
    if (depth > 6) { sr.innerHTML = `<div class="sd-error">${t('content.renderTooDeep')}</div>`; return; }
    const inner = document.createElement('div');
    inner.className = 'sd-viz-body';
    sr.replaceChildren(inner);
    mount(inner, text, { file: src, base: 0, depth, editable: false });
    if (editable) addEditButton(sr, t('content.renderVizLabel'), () => openViz(src));
  }
}

const vizChromeSheet = new CSSStyleSheet();
vizChromeSheet.replaceSync(`
  :host { display: block; position: relative; margin: .5em 0; overflow: auto; }
  .sd-viz-body > :first-child { margin-top: 0; }
  .sd-viz-body > :last-child { margin-bottom: 0; }
` + CHROME_CSS);

export function setupElements() {
  onPluginRegistered((d) => ensureElement(d.name));
  if (!customElements.get('sd-viz')) customElements.define('sd-viz', SdViz);
}

export { findParts, dirname };

/** CSS from the top-level <style> blocks of a file (for editors that only show a part). */
export function fileCss(text: string): string {
  return segment(text, isPluginTag)
    .filter((s) => s.kind === 'style')
    .map((s) => (s.kind === 'style' ? text.slice(s.tag.innerStart, s.tag.innerEnd) : ''))
    .join('\n');
}

/** Appends a <style> with the file CSS to a shadow root (or updates it). */
export function applyFileCss(sr: ShadowRoot, text: string) {
  let st = sr.querySelector('style[data-sd-file-css]');
  if (!st) {
    st = document.createElement('style');
    st.setAttribute('data-sd-file-css', '');
  }
  st.textContent = fileCss(text);
  sr.prepend(st);
}

/** Removes common indentation and returns a mapping new position → old position. */
export function dedentMap(text: string): { text: string; map: (p: number) => number } {
  const lines = text.split('\n');
  const ind = Math.min(...lines.filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length));
  if (!Number.isFinite(ind) || ind === 0) return { text, map: (p) => p };
  const newStarts: number[] = [];
  const removed: number[] = [];
  let pos = 0;
  let rem = 0;
  const out = lines.map((l) => {
    const cut = Math.min(ind, /^ */.exec(l)![0].length);
    rem += cut;
    newStarts.push(pos);
    removed.push(rem);
    const nl = l.slice(cut);
    pos += nl.length + 1;
    return nl;
  });
  return {
    text: out.join('\n'),
    map: (p) => {
      let i = newStarts.length - 1;
      while (i > 0 && newStarts[i] > p) i--;
      return p + removed[i];
    },
  };
}

// Module with state (registrations, custom elements): reload the whole page on changes,
// otherwise an open tab shows types as "unknown".
if (import.meta.hot) import.meta.hot.accept(() => location.reload());
