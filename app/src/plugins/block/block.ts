// Building blocks as a description: attributes + HTML template + CSS (e.g. KPI, card).
// Also customizations of built-in code types (extends: board): only look and texts.
// Texts may be given per language, like in graph descriptions (see graph/spec.ts).
import type { AttrSpec, PluginDef } from '../../core/registry';
import { readYaml, fillHtml, checkTemplate, SpecError, localizeFields, localizeSyntax, exampleFor, isLocalText } from '../graph/spec';
import { setHtml } from '../../core/trust';
import { getLocale, t, translate } from '../../core/i18n';
import { docLang } from '../../core/i18n/docLang';
import { allKeywordForms, canonicalKeyword } from '../../core/i18n/keywords';

export interface BlockAttrSpec {
  label?: string;
  type?: AttrSpec['type'];
  values?: string[];
  default?: string | number;
  help?: string;
}

export interface BlockSpec {
  /** `block` or an alias of it (`baustein`), see specKind */
  kind: string;
  name: string;
  title: string;
  icon?: string;
  description?: string;
  useWhen?: string;
  attributes?: Record<string, BlockAttrSpec | null>;
  html: string;
  css?: string;
  template?: string;
  syntax?: { code: string; text: string }[];
}

/** Customization of a built-in type with code (board, columns): behavior stays, look/texts change. */
export interface ExtendSpec {
  extends: string;
  name: string;               // tag in the document; if not given = extends
  title?: string;
  icon?: string;
  description?: string;
  useWhen?: string;
  css?: string;
  template?: string;
}

/** Placeholder for the content between the tags (Markdown/HTML): `{{content}}`, alias `{{inhalt}}`. Part of the format. */
export const CONTENT = 'content';
/** All written forms of the content placeholder (keyword group `blockPlaceholder`). */
const contentForms = () => allKeywordForms('blockPlaceholder');
const contentRe = (flags = '') => new RegExp(`\\{\\{\\s*(?:${contentForms().join('|')})\\s*\\}\\}`, flags);
const TYPES: AttrSpec['type'][] = ['text', 'number', 'enum', 'color', 'textarea'];

/** Reads and checks a building block description. Texts are resolved to `lang` (default: the UI language). */
export function parseBlockSpec(text: string, lang: string = getLocale()): BlockSpec {
  const { data: s, fail } = readYaml<BlockSpec>(text);
  if (!s.name || !/^[a-z][a-z0-9-]*$/.test(s.name)) fail(t('graph.blockNameInvalid'), ['name']);
  localizeFields(s, ['title', 'description', 'useWhen', 'template'], lang, fail);
  if (!s.title) fail(t('graph.blockTitleMissing'), ['title']);
  if (typeof s.html !== 'string' || !s.html.trim()) fail(t('graph.blockHtmlMissing'), s.html === undefined ? ['name'] : ['html']);
  const attrs = s.attributes ?? {};
  if (typeof attrs !== 'object') fail(t('graph.blockAttributesForm'), ['attributes']);
  for (const [k, a] of Object.entries(attrs)) {
    if (!/^[a-z][\w-]*$/.test(k)) fail(t('graph.blockAttrName', { attr: k }), ['attributes', k]);
    if (canonicalKeyword('blockPlaceholder', k)) fail(t('graph.blockAttrReserved', { attr: k }), ['attributes', k]);
    if (a && typeof a !== 'object') fail(t('graph.blockAttrExpected', { attr: k }), ['attributes', k]);
    if (a?.type && !TYPES.includes(a.type)) fail(t('graph.blockAttrType', { attr: k, types: TYPES.join(', ') }), ['attributes', k, 'type']);
    if (a?.values && !Array.isArray(a.values)) fail(t('graph.blockAttrValues', { attr: k }), ['attributes', k, 'values']);
    if (a) localizeFields(a, ['label', 'help'], lang, fail, ['attributes', k]);
  }
  localizeSyntax(s, lang, fail);
  const problem = checkTemplate(s.html, [...Object.keys(attrs), ...contentForms()]);
  if (problem) fail(t('graph.specHtmlProblem', { problem }), ['html']);
  return s;
}

/** Reads and checks a customization of a built-in type. Texts are resolved to `lang` (default: the UI language). */
export function parseExtendSpec(text: string, known: (name: string) => boolean, lang: string = getLocale()): ExtendSpec {
  const { data: s, fail } = readYaml<ExtendSpec>(text);
  if (!s.extends || !known(s.extends)) fail(t(s.extends ? 'graph.extendUnknown' : 'graph.extendMissing', { name: String(s.extends ?? '') }), ['extends']);
  for (const k of ['icon', 'css'] as const) {
    if (s[k] !== undefined && typeof s[k] !== 'string') fail(t('graph.extendNotText', { field: k }), [k]);
  }
  for (const k of ['title', 'description', 'useWhen', 'template'] as const) {
    if (s[k] !== undefined && !isLocalText(s[k])) fail(t('graph.specTextOrLanguages', { field: k }), [k]);
  }
  localizeFields(s, ['title', 'description', 'useWhen', 'template'], lang, fail);
  const extra = Object.keys(s).filter((k) => !['extends', 'format', 'origin', 'requires', 'name', 'title', 'icon', 'description', 'useWhen', 'css', 'template'].includes(k));
  if (extra.length) fail(t('graph.extendFieldNotAllowed', { field: extra[0] }), [extra[0]]);
  if (s.name !== undefined && (typeof s.name !== 'string' || !/^[a-z][a-z0-9-]*$/.test(s.name))) fail(t('graph.extendNameInvalid'), ['name']);
  s.name = s.name ?? s.extends;
  return s;
}

/** Which kind of description? (for the loader). `kind: block` or its alias `kind: baustein` make a block. */
export function specKind(text: string): 'graph' | 'block' | 'extends' {
  if (/^extends\s*:/m.test(text)) return 'extends';
  const kind = /^kind\s*:\s*["']?([\w-]+)/m.exec(text)?.[1];
  if (kind && canonicalKeyword('specKind', kind) === 'block') return 'block';
  return 'graph';
}

function attrSpec(a: BlockAttrSpec | null, key: string): AttrSpec {
  return {
    label: a?.label ?? key,
    type: a?.type ?? (a?.values ? 'enum' : 'text'),
    values: a?.values?.map(String),
    default: a?.default !== undefined ? String(a.default) : undefined,
    help: a?.help,
  };
}

export function buildBlockPlugin(spec: BlockSpec): PluginDef {
  const attributes = Object.fromEntries(Object.entries(spec.attributes ?? {}).map(([k, a]) => [k, attrSpec(a, k)]));
  const hasContent = contentRe().test(spec.html);
  const example = Object.entries(attributes).slice(0, 2).map(([k, a]) => ` ${k}="${a.default ?? '…'}"`).join('');
  // example to insert, in the document language of the open page (read when inserting)
  const template = (lang: string) => (exampleFor(spec, lang)
    ?? (hasContent ? `<${spec.name}${example}>\n  ${translate(lang, 'graph.blockContentExample')}\n</${spec.name}>` : `<${spec.name}${example}></${spec.name}>`)).trim();
  // read when used: texts in the current UI language
  const syntax = () => spec.syntax ?? [
    { code: hasContent ? `<${spec.name}>…</${spec.name}>` : `<${spec.name}></${spec.name}>`, text: hasContent ? t('graph.blockContentSyntax') : spec.title },
    ...Object.entries(attributes).map(([k, a]) => ({
      code: `${k}="${a.values ? a.values.join(' | ') : a.default ?? '…'}"`,
      text: a.label + (a.help ? ` – ${a.help}` : ''),
    })),
  ];
  return {
    name: `sd-${spec.name}`,
    alias: spec.name,
    title: spec.title,
    icon: spec.icon ?? 'square',
    description: spec.description ?? '',
    useWhen: spec.useWhen,
    editor: 'properties',
    htmlContent: hasContent,
    attributes,
    get template() { return template(docLang()); },
    get syntax() { return syntax(); },
    css: `:host { display: block; }\n${spec.css ?? ''}`,
    render(ctx) {
      const values: Record<string, string> = {};
      for (const [k, a] of Object.entries(attributes)) values[k] = ctx.attrs[k] ?? a.default ?? '';
      for (const [k, v] of Object.entries(ctx.attrs)) if (!(k in values)) values[k] = v;
      const SLOT = 'sd-content-slot';
      const html = fillHtml(spec.html.replace(contentRe('g'), `<${SLOT}></${SLOT}>`), values, { classAliases: true });
      const box = document.createElement('div');
      box.className = 'sd-block';
      setHtml(box, html.trim());
      // only one wrapper → put it directly into the shadow root (CSS like for handwritten HTML)
      const only = box.childNodes.length === 1 && box.firstChild instanceof HTMLElement;
      ctx.root.replaceChildren(...(only ? [box.firstChild as HTMLElement] : [box]));
      const slot = ctx.root.querySelector(SLOT);
      if (slot) {
        const parent = slot.parentElement;
        const alone = !!parent && [...parent.childNodes].every((c) => c === slot || (c.nodeType === Node.TEXT_NODE && !c.textContent!.trim()));
        // only content of its parent? Then render directly into it, otherwise in place
        let target: HTMLElement;
        if (alone) { target = parent!; target.replaceChildren(); } else {
          target = document.createElement('div');
          target.className = 'sd-content sd-inhalt'; // i18n-ok: old class name kept for custom CSS
          target.style.display = 'contents';
          slot.replaceWith(target);
        }
        ctx.renderFragment(target, ctx.raw, 0);
      }
    },
  };
}

/**
 * Overlays a built-in code type with customizations. Copies the property descriptors of `base`, so its
 * getters (template, syntax, attributes, texts) stay lazy: they follow the document or UI language at the
 * time they are read, not when the type is loaded.
 */
export function extendPlugin(base: PluginDef, s: ExtendSpec): PluginDef {
  const def = Object.defineProperties({}, Object.getOwnPropertyDescriptors(base)) as PluginDef;
  const value = (v: unknown) => ({ value: v, enumerable: true, writable: true, configurable: true });
  const get = (fn: () => unknown) => ({ get: fn, enumerable: true, configurable: true });
  return Object.defineProperties(def, {
    name: value(`sd-${s.name}`),
    alias: value(s.name),
    title: get(() => s.title ?? base.title),
    icon: get(() => s.icon ?? base.icon),
    description: get(() => s.description ?? base.description),
    useWhen: get(() => s.useWhen ?? base.useWhen),
    // read when inserting: the example in the document language, else the one of the base type
    template: get(() => exampleFor(s, docLang())?.trim() || base.template),
    css: get(() => (base.css ?? '') + '\n/* customization from components/ */\n' + (s.css ?? '')),
  });
}

export { SpecError };
