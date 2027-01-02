// Mermaid types for "New diagram" and the slash menu: the ones one most often needs. All others can be written by hand.
import { mermaidFence } from './mermaidBlocks';
import { t, translate } from './i18n';
import { docLang } from './i18n/docLang';

/** [key of the messages, icon (diagramIcons.ts), page of the Mermaid docs] */
const KINDS = [
  ['flowchart', 'flow', 'flowchart'],
  ['sequence', 'sequence', 'sequenceDiagram'],
  ['class', 'classes', 'classDiagram'],
  ['state', 'states', 'stateDiagram'],
  ['er', 'erd', 'entityRelationshipDiagram'],
  ['gantt', 'gantt', 'gantt'],
  ['gitGraph', 'git-graph', 'gitgraph'],
  ['mindmap', 'mindmap', 'mindmap'],
  ['timeline', 'timeline', 'timeline'],
  ['journey', 'journey', 'userJourney'],
  ['quadrant', 'matrix', 'quadrantChart'],
  ['pie', 'chart', 'pie'],
  ['xychart', 'bars', 'xyChart'],
  ['sankey', 'workflow', 'sankey'],
  ['architecture', 'network', 'architecture'],
] as const;

type Kind = (typeof KINDS)[number][0];
const tplKey = (k: Kind) => `mermaid.tpl${k[0].toUpperCase()}${k.slice(1)}` as `mermaid.tpl${Capitalize<Kind>}`;

export const MERMAID_DOCS = 'https://mermaid.js.org/';
export const syntaxUrl = (page: string) => `${MERMAID_DOCS}syntax/${page}.html`;

export interface MermaidKind { key: string; icon: string; title: string; docs: string; /** Code block to insert, with texts in the language of the docs */ template: string }

export const mermaidKinds = (): MermaidKind[] => KINDS.map(([key, icon, docs]) => ({
  key, icon, title: t(`mermaid.${key}`), docs: syntaxUrl(docs), template: mermaidFence(translate(docLang(), tplKey(key))),
}));

/** Name of the type a Mermaid text has, as far as it is one of the list; otherwise Mermaid's own word for it. */
export function kindOf(type: string): { title: string; docs: string } {
  const w = type.toLowerCase().replace(/-(beta|v2)$/, '').replace(/^graph$/, 'flowchart');
  const k = KINDS.find(([key]) => w === key.toLowerCase() || w === `${key.toLowerCase()}diagram` || w === `${key.toLowerCase()}chart`);
  return k ? { title: t(`mermaid.${k[0]}`), docs: syntaxUrl(k[2]) } : { title: type, docs: MERMAID_DOCS };
}
