// `dyadox convert [folder|file] [--write] [--json]`: Mermaid blocks → Dyadox diagrams (src/core/mermaid.ts).
// Without --write only shows what would change. Concept: docs/27-mermaid.md.
import fs from 'node:fs';
import path from 'node:path';
import { convertMermaidInText, type Dropped } from '../src/core/mermaid';
import { walk, readTypes } from './check';
import { t } from '../src/core/i18n/index';

export interface ConvertItem {
  file: string;
  line: number;
  /** Mermaid type as written */
  type: string;
  /** Dyadox type, if there is one */
  tag?: string;
  converted: boolean;
  /** Why not: no converter yet, type missing in the docs, unknown Mermaid type */
  reason?: 'unsupported' | 'missing-type' | 'unknown' | 'empty';
  dropped: { kind: Dropped; line: number }[];
}
export interface ConvertResult { root: string; write: boolean; items: ConvertItem[]; files: string[] }

/** Converts the Mermaid blocks of `files` (paths relative to root; default all pages and .viz files). */
export function runConvert(root: string, opts: { files?: string[]; write?: boolean } = {}): ConvertResult {
  const types = readTypes(root).types;
  const files = opts.files ?? walk(root).filter((p) => /\.(md|viz)$/.test(p));
  const items: ConvertItem[] = [];
  const changed: string[] = [];
  for (const file of files) {
    const abs = path.join(root, file);
    const text = fs.readFileSync(abs, 'utf8');
    const conv = convertMermaidInText(text, (tag) => types.has(tag));
    for (const b of conv.blocks) {
      const r = b.result;
      const type = r.ok ? (b.code.trim().split(/\s+/)[0] ?? '') : r.type;
      const tag = r.ok ? r.tag : r.target;
      items.push({
        file, line: b.line, type, tag, converted: b.replaced,
        reason: b.replaced ? undefined : r.ok ? 'missing-type' : r.reason,
        dropped: r.ok ? r.dropped : [],
      });
    }
    if (conv.text !== text) {
      changed.push(file);
      if (opts.write) fs.writeFileSync(abs, conv.text);
    }
  }
  return { root, write: !!opts.write, items, files: changed };
}

const DROPPED = {
  styling: 'cli.convertDroppedStyling',
  click: 'cli.convertDroppedClick',
  shape: 'cli.convertDroppedShape',
  arrowhead: 'cli.convertDroppedArrowhead',
  'subgraph-edge': 'cli.convertDroppedSubgraphEdge',
  axis: 'cli.convertDroppedAxis',
  series: 'cli.convertDroppedSeries',
  line: 'cli.convertDroppedLine',
  unparsed: 'cli.convertDroppedUnparsed',
} as const satisfies Record<Dropped, string>;

/** Losses of a block, each kind once with its lines: "styling (lines 4, 7)". */
export function describeDropped(dropped: ConvertItem['dropped'], offset = 0): string {
  const byKind = new Map<Dropped, number[]>();
  for (const d of dropped) byKind.set(d.kind, [...(byKind.get(d.kind) ?? []), d.line + offset]);
  return [...byKind].map(([k, lines]) => t(DROPPED[k], { lines: lines.join(', ') })).join('; ');
}

export function formatConvert(r: ConvertResult): string {
  if (!r.items.length) return t('cli.convertNone') + '\n';
  const out: string[] = [];
  for (const i of r.items) {
    const loc = `${i.file}:${i.line}`;
    if (i.converted) {
      // Lines in the Mermaid code start after the fence line
      const lost = describeDropped(i.dropped, i.line);
      out.push(`${loc}  ${t(r.write ? 'cli.convertDone' : 'cli.convertWould', { type: i.type, tag: i.tag! })}${lost ? ` – ${lost}` : ''}`);
    } else if (i.reason === 'missing-type') out.push(`${loc}  ${t('cli.convertMissingType', { type: i.type, tag: i.tag! })}`);
    else if (i.reason === 'unsupported') out.push(`${loc}  ${t('cli.convertUnsupported', { type: i.type, tag: i.tag! })}`);
    else out.push(`${loc}  ${t('cli.convertUnknown', { type: i.type || '?' })}`);
  }
  const n = r.items.filter((i) => i.converted).length;
  out.push('', r.write ? t('cli.convertSummaryWritten', { n, files: r.files.length }) : n ? t('cli.convertSummaryDry', { n }) : t('cli.convertSummaryNothing'));
  return out.join('\n') + '\n';
}
