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

const HEX = /[0-9a-f]/i;
const NEWLINE = /[\n\r\f]/;
const SPACE = /[ \t\n\r\f]/;
/** Number of characters of the escape at `i`, or 0 if there is none (a backslash before a line end). */
function escapeAt(css: string, i: number): number {
  if (css[i] !== '\\' || NEWLINE.test(css[i + 1] ?? '')) return 0;
  if (!HEX.test(css[i + 1] ?? '')) return css.codePointAt(i + 1)! > 0xffff ? 3 : 2;
  let n = 2;
  while (n < 7 && HEX.test(css[i + n] ?? '')) n++;
  if (css.startsWith('\r\n', i + n)) return n + 2;
  return SPACE.test(css[i + n] ?? '') ? n + 1 : n;
}
function unescapeCss(s: string): string {
  let out = '';
  for (let i = 0; i < s.length;) {
    if (s[i] !== '\\') { out += s[i++]; continue; }
    const n = escapeAt(s, i);
    // A line end after a backslash continues a string
    if (!n) { i += s.startsWith('\r\n', i + 1) ? 3 : 2; continue; }
    const code = parseInt(s.slice(i + 1, i + 7).match(/^[0-9a-f]+/i)?.[0] ?? '', 16);
    out += Number.isNaN(code) ? s.slice(i + 1, i + n) : code && code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd';
    i += n;
  }
  return out;
}

const NUMBER = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?/iy;
/** Not ASCII, and no letter for every browser: whether a name goes on with it depends on the browser. */
const UNSURE = /[\u0080-\u00b6\u00b8-\u00bf\u00d7\u00f7\u037e\u2000-\u200b\u200e-\u203e\u2041-\u206f\u2190-\u2bff\u2ff0-\u3000\ud800-\udfff\ue000-\uf8ff\ufdd0-\ufdef\ufffe\uffff]/;
const isNameStart = (c: string | undefined) => c !== undefined && (/[a-z_]/i.test(c) || c > '\u007f');
const isNameChar = (c: string | undefined) => isNameStart(c) || (c !== undefined && /[\d-]/.test(c));

/**
 * Takes the addresses of other servers out of CSS: in url() and in any string (image-set(), src(), @import, also by way
 * of a custom property), however they are escaped. Everything else stays as it is.
 *
 * The text is read token by token as in CSS Syntax Level 3: an address has to be seen exactly where the browser sees
 * one, and that depends on all quotes, comments, escapes and brackets before it.
 */
export function cleanCss(css: string): string {
  // Without a string and without the name url (which may be escaped) there is no address
  if (!ask || !/["'\\]|url/i.test(css)) return css;
  // As the browser does before it reads anything: a letter then, which a name goes on with
  css = css.replaceAll('\0', '\ufffd');
  const startsName = (i: number): boolean => css[i] === '-'
    ? css[i + 1] === '-' || isNameStart(css[i + 1]) || escapeAt(css, i + 1) > 0
    : isNameStart(css[i]) || escapeAt(css, i) > 0;
  const nameEnd = (i: number): number => {
    for (;;) {
      if (isNameChar(css[i])) { i++; continue; }
      const n = escapeAt(css, i);
      if (!n) return Math.min(i, css.length);
      i += n;
    }
  };
  const sure = (name: string) => (UNSURE.test(name) ? Array.from(name, (c) => (c.length === 1 && UNSURE.test(c) ? '\ufffd' : c)).join('') : name);
  let out = '';
  for (let i = 0; i < css.length;) {
    const c = css[i];
    let end = i + 1;
    if (css.startsWith('/*', i)) {
      const close = css.indexOf('*/', i + 2);
      end = close < 0 ? css.length : close + 2;
    } else if (c === '"' || c === "'") {
      while (end < css.length && css[end] !== c && !NEWLINE.test(css[end])) end += css[end] === '\\' ? escapeAt(css, end) || (css.startsWith('\r\n', end + 1) ? 3 : 2) : 1;
      end = Math.min(end, css.length);
      const closed = css[end] === c;
      if (blockedHost(unescapeCss(css.slice(i + 1, end)))) out += '""';
      else out += css.slice(i, closed ? end + 1 : end);
      i = closed ? end + 1 : end;
      continue;
    } else if (css.startsWith('<!--', i)) {
      end = i + 4;
    } else if ((c === '#' || c === '@') && (startsName(i + 1) || (c === '#' && isNameChar(css[i + 1])))) {
      end = nameEnd(i + 1);
      out += sure(css.slice(i, end));
      i = end;
      continue;
    } else {
      NUMBER.lastIndex = i;
      const number = NUMBER.exec(css)?.[0];
      if (number) {
        end = i + number.length;
        // With its unit: 1url( is no url(
        if (startsName(end)) end = nameEnd(end);
        out += sure(css.slice(i, end));
        i = end;
        continue;
      }
      if (startsName(i)) {
        end = nameEnd(i);
        const name = css.slice(i, end);
        let from = end + 1;
        while (SPACE.test(css[from] ?? '')) from++;
        // url( with quotes is a function like others, and its string comes next. Without them everything up to the
        // bracket belongs to the address.
        if (css[end] === '(' && unescapeCss(name).toLowerCase() === 'url' && css[from] !== '"' && css[from] !== "'") {
          let close = from;
          while (close < css.length && css[close] !== ')') close += escapeAt(css, close) || 1;
          close = Math.min(close, css.length);
          out += blockedHost(unescapeCss(css.slice(from, close)).trim()) ? 'url("")' : css.slice(i, close + 1);
          i = close + 1;
          continue;
        }
        out += sure(name);
        i = end;
        continue;
      }
    }
    out += css.slice(i, end);
    i = end;
  }
  return out;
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
/** Attributes whose value is CSS: the style, and those of SVG that can name an address. All others are left as they are. */
const STYLES = new Set(['style', 'fill', 'stroke', 'filter', 'mask', 'clip-path', 'marker', 'marker-start', 'marker-mid', 'marker-end', 'cursor']);
/** An animation in an SVG can set an address, too, plain or in CSS. */
const ANIMATES = new Set(['set', 'animate', 'animatemotion', 'animatetransform', 'animatecolor']);
const ANIMATED = new Set(['from', 'to', 'by', 'values']);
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
      // A diagram or web panel loads nothing by its attributes (what it draws from them asks here as well), but its style
      // applies like any other
      if (tag.includes('-') && name !== 'style') continue;
      const animated = ANIMATES.has(tag) && ANIMATED.has(name);
      if (animated && a.value.split(';').some((u) => blockedHost(u.trim()))) { el.removeAttribute(a.name); found = true; continue; }
      const href = (name === 'href' || name.endsWith(':href')) && tag !== 'a' && tag !== 'area';
      if (LOADS.has(name) || href) {
        const bad = (name.endsWith('srcset') ? srcsetUrls(a.value) : [a.value]).find((u) => blockedHost(u));
        if (!bad) continue;
        el.removeAttribute(a.name);
        el.setAttribute(`data-sd-blocked-${name.replace(/[^a-z]/g, '')}`, a.value);
        from ??= bad;
        found = true;
      } else if (animated || STYLES.has(name)) {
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
