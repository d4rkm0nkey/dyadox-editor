// All message catalogs, flattened to `area.key`. To add an area, import it here and add it to AREAS.
// To add a language: add its catalogs to each area file (or a separate file) and register it below.
import type { Msg } from './types';
import * as common from './messages/common';
// CLI and server texts only in Node: the browser build gets an empty catalog (package.json "imports").
import * as cli from '#cli-messages';
import * as core from './messages/core';
import * as content from './messages/content';
import * as editor from './messages/editor';
import * as diagramEditor from './messages/diagramEditor';
import * as ui from './messages/ui';
import * as tools from './messages/tools';
import * as ai from './messages/ai';
import * as graph from './messages/graph';
import * as views from './messages/views';
import * as settings from './messages/settings';
import * as mermaid from './messages/mermaid';

export type { Msg } from './types';

const AREAS = { common, cli, core, content, editor, diagramEditor, ui, tools, ai, graph, views, settings, mermaid };
type Areas = typeof AREAS;

/** Every message key, e.g. 'common.cancel' or 'cli.checkNoErrors'. */
export type MessageKey = { [A in keyof Areas]: `${A & string}.${keyof Areas[A]['en'] & string}` }[keyof Areas];

type Flat = Record<string, Msg>;

function flatten(lang: 'en' | 'de'): Flat {
  const out: Flat = {};
  for (const [area, mod] of Object.entries(AREAS)) {
    for (const [k, v] of Object.entries((mod as unknown as Record<string, Flat>)[lang])) out[`${area}.${k}`] = v;
  }
  return out;
}

/** Catalogs per language. English is complete; other languages fall back to English per key. */
export const catalogs: Record<string, Flat> & { en: Flat } = {
  en: flatten('en'),
  de: flatten('de'),
};
