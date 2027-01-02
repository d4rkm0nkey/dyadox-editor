// Trust per documentation folder (like "Workspace Trust" in VS Code).
//
// A documentation can contain its own JavaScript (<script> in .md/.viz, event handlers in HTML, HTML templates in
// components/*.plugin.yaml). This code runs in the app, with the same login at the local server, and
// could read, change and delete files. Whoever clones and opens a foreign repo should not do that unnoticed.
//
// Therefore: as long as a folder is not trusted, no scripts run, and HTML from the documentation is sanitized
// (event handlers, javascript: addresses, srcdoc, object/embed, <base>, <meta>). Viewing and editing keep
// working. The trust is stored in the project settings in the user folder (server/prefs.ts, projectFile), never
// in the documentation itself – a repo cannot trust itself.
//
// Render mode (dyadox render, diff, build) counts as trusted: it runs against a server for read access
// only, in a separate short-lived browser, and build does not copy scripts into the page.
//
// This module deliberately has no dependencies (besides external.ts, which has none either): blocks and node templates use setHtml, and through the
// diagram types they also end up in the command line. Reading and storing the trust is in trustPrefs.ts.

import { cleanTree, externalAsks } from './external';

/** Name of the permission in the project settings, for the app (trustPrefs.ts) and the command line (server/prefs.ts). */
export const TRUST_KEY = 'trusted';

let trusted = false;
let forced: boolean | null = null;

/** State from the project settings (trustPrefs.ts, once at startup). */
export function setTrustState(v: boolean) { trusted = v; }

/** For render mode, tests and pages that never run scripts of the docs (lib.ts, `scripts`): set the trust fixed instead of reading it from the settings. */
export function forceTrust(v: boolean | null) { forced = v; }

/** The trust cannot be changed here: neither the notice nor the commands offer it. */
export function trustFixed(): boolean {
  return forced !== null;
}

export function isTrusted(): boolean {
  return forced ?? trusted;
}

// ---------------------------------------------------------------------------------------------
// Sanitizing

/** Elements that can run code or redirect the page. */
const DROP_TAGS = new Set(['script', 'object', 'embed', 'applet', 'base', 'meta', 'frame', 'frameset', 'portal']);
/** Attributes with addresses (SVG too). */
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'data', 'poster', 'background', 'xlink:href', 'codebase', 'cite', 'ping']);
/** Addresses that run code or create documents out of nothing. */
const BAD_URL = /^(?:javascript|vbscript|data\s*:\s*(?:text\/html|application\/xhtml|image\/svg))/i;

function badUrl(v: string): boolean {
  // getAttribute returns the value already without entities; the browser ignores control characters and
  // whitespace ("java\tscript:"), so remove them before comparing
  // eslint-disable-next-line no-control-regex
  return BAD_URL.test(v.replace(/[\u0000-\u0020\u007f-\u009f]+/g, ''));
}

/**
 * Removes everything executable from an (inert) subtree. Works directly on the nodes without parsing the result
 * as text again – so the parser cannot "reinterpret" anything (mXSS).
 */
export function sanitizeTree(root: ParentNode) {
  const walk = (parent: ParentNode) => {
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === Node.COMMENT_NODE || node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) { node.remove(); continue; }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node as Element;
      const tag = el.localName.toLowerCase();
      // <script type="text/x-sd"> carries the shorthand of the components (core/render.ts) and never runs
      if (DROP_TAGS.has(tag) && !(tag === 'script' && el.getAttribute('type') === 'text/x-sd')) { el.remove(); continue; }
      for (const a of Array.from(el.attributes)) {
        const name = a.name.toLowerCase();
        if (name.startsWith('on') || name === 'srcdoc') { el.removeAttribute(a.name); continue; }
        if ((URL_ATTRS.has(name) || name.endsWith(':href')) && badUrl(a.value)) { el.removeAttribute(a.name); continue; }
        if (name === 'srcset' && /javascript:|vbscript:/i.test(a.value)) el.removeAttribute(a.name);
      }
      // SVG animations can set href to javascript:
      if ((tag === 'animate' || tag === 'set' || tag === 'animatemotion' || tag === 'animatetransform')
        && /href/i.test(el.getAttribute('attributeName') ?? '')) { el.remove(); continue; }
      if (tag === 'iframe') el.setAttribute('sandbox', '');   // show foreign pages, but without scripts and forms
      walk(el);
      if (tag === 'template') walk((el as HTMLTemplateElement).content);
    }
  };
  walk(root);
}

/**
 * Tag name and attributes of a single opening tag (inline HTML in the editor), or null if sanitizing would drop or
 * change it – then the editor keeps showing the source. Sanitized regardless of trust: the editor never runs handlers.
 */
export function sanitizedTag(openTag: string): { tagName: string; attributes: Record<string, string> } | null {
  const tpl = document.createElement('template');
  tpl.innerHTML = openTag;
  const el = tpl.content.firstElementChild;
  if (!el || el.firstChild || tpl.content.childNodes.length !== 1) return null;
  const count = el.attributes.length;
  sanitizeTree(tpl.content);
  if (cleanTree(tpl.content)) return null;
  if (el.parentNode !== tpl.content || el.attributes.length !== count) return null;
  return { tagName: el.localName, attributes: Object.fromEntries(Array.from(el.attributes, (a) => [a.name, a.value])) };
}

/**
 * Inserts HTML from the documentation. Trusted: like innerHTML. Otherwise first parse it in a <template> (loads
 * nothing, runs nothing), sanitize it and then attach it.
 */
export function setHtml(target: Element | ShadowRoot, html: string) {
  if (isTrusted() && !externalAsks()) { target.innerHTML = html; return; }
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  if (!isTrusted()) sanitizeTree(tpl.content);
  cleanTree(tpl.content);
  target.replaceChildren(tpl.content);
}
