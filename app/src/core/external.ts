// Content from other servers in files from elsewhere (MountOptions.external in lib.ts). A page, its HTML or a theme.css
// can name addresses that the browser loads as soon as the file is opened: whoever wrote it then learns that it was
// opened, and a selector in CSS even what else the folder holds. With 'ask' nothing of that is loaded until the person
// allows its server; pictures and players show a button, addresses in CSS are taken out. Off by default (the local
// editor, a hub): then nothing here changes anything.
//
// No dependencies besides the messages: trust.ts uses it, and with it the diagram types on the command line.
import { t } from './i18n';

let ask = false;
/** Origins the files themselves come from. */
let own = new Set<string>();
const allowed = new Set<string>();

/** `ownUrls`: addresses of the page and its files, which are never from elsewhere. */
export function setExternalAsk(on: boolean, ownUrls: string[] = []): void {
  ask = on;
  allowed.clear();
  own = new Set(ownUrls.map(originOf).filter((o): o is string => !!o));
}
export const externalAsks = () => ask;

function originOf(url: string): string | null {
  try { return new URL(url, typeof document === 'undefined' ? undefined : document.baseURI).origin; } catch { return null; }
}

/** The other server's address if `url` would load something from it and the person has not allowed it, otherwise null. */
export function blockedHost(url: string | null | undefined): string | null {
  if (!ask || !url) return null;
  let u: URL;
  try { u = new URL(url, document.baseURI); } catch { return null; }
  if (!/^(?:https?|wss?|ftp):$/.test(u.protocol) || own.has(u.origin) || allowed.has(u.origin)) return null;
  return u.host;
}

/** The person wants to see content from the server of `url`: everything shown is drawn again with it. */
export function allowExternal(url: string): void {
  const o = originOf(url);
  if (!o || allowed.has(o)) return;
  allowed.add(o);
  window.dispatchEvent(new CustomEvent('sd-plugins-changed'));
}

// ---------------------------------------------------------------------------------------------
// CSS

const unescapeCss = (s: string) => s
  .replace(/\\(?:\r\n|[\n\r\f])/g, '')
  .replace(/\\([0-9a-f]{1,6})(?:\r\n|[ \t\n\r\f])?/gi, (_all, hex: string) => { const n = parseInt(hex, 16); return n && n <= 0x10ffff ? String.fromCodePoint(n) : '�'; })
  .replace(/\\([\s\S])/g, '$1');
const quoted = (s: string) => `"${s.replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;

/**
 * Takes the addresses of other servers out of CSS: in url() and in any string (image-set(), @import, also by way of a
 * custom property), however they are escaped. Everything else stays as it is.
 */
export function cleanCss(css: string): string {
  if (!ask) return css;
  // Comments, strings (also ones that a line end cuts off) and url( … ) without quotes, whose name may be escaped
  const token = /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n\r\f])*"?|'(?:\\[\s\S]|[^'\\\n\r\f])*'?|((?:\\[0-9a-f]{1,6}\s?|\\[^0-9a-f\n]|[\w-])+)\((\s*(?!["'\s])(?:\\[\s\S]|[^)\\])*)(\)|$)/gi;
  const clean = (part: string): string => part.replace(token, (all: string, name?: string, body?: string, end?: string) => {
    if (all.startsWith('/*')) return all;
    if (name !== undefined) {
      // An address without quotes only exists in url(); in any other function strings and functions follow inside
      if (unescapeCss(name).toLowerCase() !== 'url') return `${name}(${clean(body!)}${end}`;
      return blockedHost(unescapeCss(body!.trim())) ? 'url("")' : all;
    }
    const inner = unescapeCss(all.slice(1, all.length > 1 && all.endsWith(all[0]) ? -1 : undefined));
    return blockedHost(inner) ? quoted('') : all;
  });
  return clean(css);
}

/** Properties a status of the docs may set for itself in theme.css (class .sd-status.s-word). */
const STATUS_PROPERTY = /^(?:color|background|border|font|text-decoration|opacity|--)/;

/**
 * theme.css of a folder. With 'ask' only what it is for: variables of the documents and the look of a status. Its rules
 * apply to the whole page and could otherwise hide the reason why files are locked, or look like the app itself.
 */
export function themeCss(text: string): string {
  if (!ask) return text;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(cleanCss(text));
  const write = (rules: CSSRuleList): string => Array.from(rules, (r) => {
    if (r instanceof CSSFontFaceRule) return r.cssText;
    if (r instanceof CSSMediaRule) return `@media ${r.conditionText} {\n${write(r.cssRules)}}`;
    if (!(r instanceof CSSStyleRule)) return '';
    const status = r.selectorText.split(',').every((s) => /^(?:\.sd-status|\.s-[\p{L}\p{N}-]+)+$/u.test(s.trim()));
    const keep = Array.from(r.style).filter((p) => (status ? STATUS_PROPERTY.test(p) : p.startsWith('--')) && !/^--(?:ui|sd)-/.test(p));
    if (!keep.length) return '';
    return `${r.selectorText} { ${keep.map((p) => `${p}: ${r.style.getPropertyValue(p)}${r.style.getPropertyPriority(p) ? ' !important' : ''};`).join(' ')} }`;
  }).filter(Boolean).join('\n') + '\n';
  return write(sheet.cssRules);
}

// ---------------------------------------------------------------------------------------------
// HTML

/** Attributes that load something at once. Links (`<a href>`) only do when they are clicked. */
const LOADS = new Set(['src', 'srcset', 'imagesrcset', 'poster', 'background', 'data', 'lowsrc', 'dynsrc']);
const srcsetUrls = (v: string) => v.split(',').map((x) => x.trim().split(/\s+/)[0]).filter(Boolean);

/** Takes the addresses of other servers out of a tree that is not attached yet (trust.ts, setHtml). True if there was one. */
export function cleanTree(root: ParentNode): boolean {
  if (!ask) return false;
  let found = false;
  for (const el of Array.from(root.querySelectorAll('*'))) {
    const tag = el.localName.toLowerCase();
    if (tag === 'template') { found = cleanTree((el as HTMLTemplateElement).content) || found; continue; }
    if (tag === 'style') {
      const css = cleanCss(el.textContent ?? '');
      if (css !== el.textContent) { el.textContent = css; found = true; }
    }
    let from: string | null = null;
    for (const a of Array.from(el.attributes)) {
      const name = a.name.toLowerCase();
      if (name === 'attributionsrc' || name === 'ping') { el.removeAttribute(a.name); continue; }
      // A diagram or web panel loads nothing by its attributes; what it draws from them asks here as well
      if (tag.includes('-')) continue;
      const href = (name === 'href' || name.endsWith(':href')) && tag !== 'a' && tag !== 'area';
      if (LOADS.has(name) || href) {
        const bad = (name.endsWith('srcset') ? srcsetUrls(a.value) : [a.value]).find((u) => blockedHost(u));
        if (!bad) continue;
        el.removeAttribute(a.name);
        el.setAttribute(`data-sd-blocked-${name.replace(/[^a-z]/g, '')}`, a.value);
        from ??= bad;
        found = true;
      } else if (!name.startsWith('data-') && /url|\\/i.test(a.value) && !['alt', 'title', 'id', 'class'].includes(name)) {
        const css = cleanCss(a.value);
        if (css !== a.value) { el.setAttribute(a.name, css); found = true; }
      }
    }
    if (from) placeholder(el, tag, from);
  }
  return found;
}

/** A button in place of a picture, a player or a frame; it loads what its server sends. */
function placeholder(el: Element, tag: string, url: string) {
  // Inside a player or <picture> the element around it stands for all
  const outer = el.closest('video, audio, picture') ?? el;
  if (!['img', 'video', 'audio', 'picture', 'iframe', 'embed', 'object', 'input'].includes(outer === el ? tag : outer.localName)) return;
  if (!outer.parentNode) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sd-external';
  const what = el.getAttribute('alt') || el.getAttribute('title') || '';
  button.textContent = t(what ? 'content.externalNamed' : 'content.externalPlain', { what, host: new URL(url, document.baseURI).host });
  button.title = t('content.externalHint');
  button.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    // At once here; whatever else of that server is shown is drawn again
    for (const x of [outer, ...Array.from(outer.querySelectorAll('*'))]) {
      for (const a of Array.from(x.attributes)) {
        const m = /^data-sd-blocked-(src|srcset|poster)$/.exec(a.name);
        if (m) { x.setAttribute(m[1], a.value); x.removeAttribute(a.name); }
      }
    }
    button.replaceWith(outer);
    allowExternal(url);
  });
  outer.replaceWith(button);
}
