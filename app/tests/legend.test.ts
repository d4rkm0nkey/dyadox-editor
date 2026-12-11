// Legend below a graph (plugins/graph/legend.ts): which arrows and kinds count, their names in the document
// language, and the attribute legend="no".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseSpec, buildGraphPlugin } from '../src/plugins/graph/plugins';
import { legendEntries } from '../src/plugins/graph/legend';
import { parseGraph } from '../src/plugins/graph/model';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

setLocale('en');
setDocLang('de');

const plugin = (file: string) => buildGraphPlugin(parseSpec(fs.readFileSync(`src/plugins/examples/${file}.plugin.yaml`, 'utf8')));
const entries = (def: ReturnType<typeof plugin>, src: string, attrs: Record<string, string> = {}) =>
  legendEntries(parseGraph(src, def.dialect), def.style(attrs).legend);

const flow = plugin('processes/flow');
// a simple flow: one arrow kind, two kinds → no legend
assert.deepEqual(entries(flow, 'A [start] -> B\nB [frage] -> C'), { arrows: [], kinds: [] });
// only arrows and kinds that are used count; aliases are the same kind
assert.deepEqual(entries(flow, 'A [start] -> B\nB [frage] -> C [ende]\nB --> D'), { arrows: ['->', '-->'], kinds: ['start', 'end', 'decision'] });
assert.deepEqual(entries(flow, 'A [start] -> B [fehler]\nB -> C [ende]'), { arrows: [], kinds: ['start', 'end', 'error'] }, 'three kinds without a second arrow');
assert.deepEqual(entries(flow, 'A -> B\nB --> C'), { arrows: ['->', '-->'], kinds: [] }, 'two arrows without kinds');
// names in the document language, not the UI language
const legend = flow.style({}).legend!;
assert.equal(legend.arrows['-->'], 'optional / später');
assert.equal(legend.kinds.decision, 'Entscheidung');
// switched off in any language
for (const no of ['no', 'nein', 'off']) assert.equal(flow.style({ legend: no }).legend, undefined, no);
assert.ok(flow.style({ legend: 'ja' }).legend);

// kinds that name themselves in their box (kind, badge) do not count: C4 explains only its arrows
const c4 = plugin('architecture/c4-container');
assert.deepEqual(Object.keys(c4.style({}).legend!.kinds), []);
assert.deepEqual(entries(c4, 'K [person] -> W [web]\nW -> D [db]\nW --> T [topic]'), { arrows: ['->', '-->'], kinds: [] });

console.log('legend: ok');
