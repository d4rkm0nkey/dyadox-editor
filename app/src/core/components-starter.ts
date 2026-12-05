// Commented starters for new diagram types and blocks. They are written into the documentation, so they follow
// the document language (`lang`, default: docLang()). The texts are in ./i18n/content/core.ts.
import { docLang } from './i18n/docLang';
import { coreContent } from './i18n/content/core';

/** Commented starter for new diagram types. */
export const STARTER = (name: string, title: string, lang = docLang()) => coreContent(lang).graphStarter(name, title);

/** Commented starter for new blocks (attributes + HTML + CSS). */
export const BLOCK_STARTER = (name: string, title: string, lang = docLang()) => coreContent(lang).blockStarter(name, title);

/** Starter for customizing a built-in type with code (board, columns). */
export function extendStarter(def: { alias: string; title: string; icon: string; description: string; useWhen?: string; css?: string; template: string }, lang = docLang()) {
  const c = coreContent(lang);
  const q = (v: string) => JSON.stringify(v);
  const cssRef = (def.css ?? '').trim().split('\n').map((l) => `#   ${l}`).join('\n');
  return `${c.extendHead(def.title)}

extends: ${def.alias}
title: ${q(def.title)}
icon: ${q(def.icon)}
description: ${q(def.description)}
${def.useWhen ? `useWhen: ${q(def.useWhen)}\n` : ''}
${c.extendCssNote}
css: |
  /* ${c.extendExample} .board { background: var(--doc-surface); } */

template: |
${def.template.split('\n').map((l) => `  ${l}`).join('\n')}

${c.extendReference}
${cssRef}
`;
}
