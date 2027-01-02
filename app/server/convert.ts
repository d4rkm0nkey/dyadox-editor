// `dyadox convert [folder|file] [--write] [--json]`: Mermaid blocks → Dyadox diagrams (src/core/mermaid.ts).
// Without --write only shows what would change. `--to mermaid`: graph and sequence diagrams → Mermaid.
import fs from 'node:fs';
import path from 'node:path';
import { pathToWrite } from './storage/inside';
import { convertMermaidInText, kindForm, graphToMermaid, sequenceToMermaid, type Dropped } from '../src/core/mermaid';
import { mermaidType } from '../src/core/mermaidBlocks';
import { walk, readTypes } from './check';
import { diagramsIn } from './checkComponents';
import { parseSequence } from '../src/plugins/charts';
import { canonicalKeyword } from '../src/core/i18n/keywords';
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
  const flow = types.get('flow')?.dialect;
  const files = opts.files ?? walk(root).filter((p) => /\.(md|viz)$/.test(p));
  const items: ConvertItem[] = [];
  const changed: string[] = [];
  for (const file of files) {
    const abs = path.join(root, file);
    const text = fs.readFileSync(abs, 'utf8');
    const conv = convertMermaidInText(text, (tag) => types.has(tag), flow && kindForm(flow));
    for (const b of conv.blocks) {
      const r = b.result;
      const type = r.ok ? mermaidType(b.code) : r.type;
      const tag = r.ok ? r.tag : r.target;
      items.push({
        file, line: b.line, type, tag, converted: b.replaced,
        reason: b.replaced ? undefined : r.ok ? 'missing-type' : r.reason,
        dropped: r.ok ? r.dropped : [],
      });
    }
    if (conv.text !== text) {
      changed.push(file);
      if (opts.write) fs.writeFileSync(pathToWrite(root, file), conv.text);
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
  title: 'cli.convertDroppedTitle',
  time: 'cli.convertDroppedTime',
  unparsed: 'cli.convertDroppedUnparsed',
  kind: 'cli.convertDroppedKind',
  description: 'cli.convertDroppedDescription',
  link: 'cli.convertDroppedLink',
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

// ---------------------------------------------------------------------------------------------
// Dyadox → Mermaid

export interface ExportItem {
  file: string;
  line: number;
  /** Dyadox type */
  tag: string;
  /** Mermaid code; missing if the type has no export */
  mermaid?: string;
  dropped: { kind: Dropped; line: number }[];
}

/** Graph and sequence diagrams of `files` (default all pages and .viz files) as Mermaid, with what does not carry over. */
export function runExport(root: string, files?: string[]): ExportItem[] {
  const table = readTypes(root);
  const items: ExportItem[] = [];
  for (const file of files ?? walk(root).filter((p) => /\.(md|viz)$/.test(p))) {
    for (const d of diagramsIn(fs.readFileSync(path.join(root, file), 'utf8'), table)) {
      const type = table.types.get(d.type)!;
      const g = type.graph?.(d.raw);
      const r = g
        ? graphToMermaid(g, type.arrows ?? {}, d.attrs.direction ?? String(type.attributes?.direction?.default ?? 'tb'))
        : d.type === 'sequence'
          ? sequenceToMermaid(parseSequence(d.raw), d.attrs.numbered !== undefined && canonicalKeyword('yesNo', d.attrs.numbered) !== 'no')
          : null;
      items.push({ file, line: d.line, tag: d.type, mermaid: r?.code, dropped: r?.dropped ?? [] });
    }
  }
  return items;
}

/** Mermaid blocks for stdout, and per diagram what was left out or why there is no export (for stderr). */
export function formatExport(items: ExportItem[]): { mermaid: string; report: string } {
  if (!items.length) return { mermaid: '', report: t('cli.exportNone') + '\n' };
  const blocks: string[] = [];
  const report: string[] = [];
  for (const i of items) {
    const loc = `${i.file}:${i.line}`;
    if (!i.mermaid) { report.push(`${loc}  ${t('cli.exportUnsupported', { tag: i.tag })}`); continue; }
    blocks.push(`<!-- ${loc} <${i.tag}> -->\n\`\`\`mermaid\n${i.mermaid}\n\`\`\`\n`);
    const lost = describeDropped(i.dropped, i.line);
    report.push(`${loc}  ${t('cli.exportDone', { tag: i.tag })}${lost ? ` – ${lost}` : ''}`);
  }
  return { mermaid: blocks.join('\n'), report: report.join('\n') + '\n' };
}
