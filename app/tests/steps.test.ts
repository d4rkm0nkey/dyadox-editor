// Numbered connections (plugins/graph/steps.ts): steps of a domain story, suggestion of the next step
// when connecting, the `numbered:` field in descriptions, and the examples domain-story and eventstorming.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { splitStep, maxStep, nextStepLabel, isStepOnly, edgeSteps } from '../src/plugins/graph/steps';
import { parseGraph } from '../src/plugins/graph/model';
import * as G from '../src/plugins/graph/edit';
import { parseSpec, buildGraphPlugin } from '../src/plugins/graph/plugins';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

setLocale('de');
setDocLang('de');

// splitting a label into step and text
assert.deepEqual(splitStep('1 fills in'), { step: '1', text: 'fills in' });
assert.deepEqual(splitStep('12. books'), { step: '12', text: 'books' });
assert.deepEqual(splitStep('3) checks'), { step: '3', text: 'checks' });
assert.deepEqual(splitStep('4'), { step: '4', text: '' });
assert.deepEqual(splitStep('to the'), { text: 'to the' });
assert.deepEqual(splitStep('2FA code'), { text: '2FA code' }, 'a number glued to a word is not a step');
assert.deepEqual(splitStep('1000 items'), { text: '1000 items' }, 'four digits are a quantity, not a step');

assert.equal(isStepOnly('3'), true);
assert.equal(isStepOnly('3 checks'), false);
assert.equal(isStepOnly('checks'), false);

// the domain story example: work objects continue the sentence, actors start a new one
const spec = parseSpec(fs.readFileSync('src/plugins/examples/processes/domain-story.plugin.yaml', 'utf8'));
assert.ok(spec.numbered && typeof spec.numbered === 'object');
const def = buildGraphPlugin(spec);
assert.equal(def.style({}).numbered, true);
const raw = `
  Kundin [person] -> Retourenschein [dokument]: 1 füllt aus
  Retourenschein -> Shop [system]: im
  Kundin -> Paket [ding]: 2 schickt
`;
const m = parseGraph(raw, def.dialect);
assert.equal(maxStep(m), 2);
assert.equal(def.newEdgeLabel(m, 'Kundin'), '3', 'actor: next free step');
assert.equal(def.newEdgeLabel(m, 'Shop'), '3', 'system actor: next free step');
assert.equal(def.newEdgeLabel(m, 'Paket'), '', 'work object (German alias): sentence goes on');
assert.equal(nextStepLabel(parseGraph('A -> B', def.dialect), 'A'), '1', 'first step');

// playing step by step: a connection without a number belongs to the sentence that leads to where it starts
const played = (src: string) => [...edgeSteps(parseGraph(src, def.dialect))].map(([e, n]) => `${e.from}>${e.to}:${n}`);
assert.deepEqual(played(raw), ['Kundin>Retourenschein:1', 'Retourenschein>Shop:1', 'Kundin>Paket:2']);
assert.deepEqual(played('A -> B: 1 x\nC -> D: y\nE -> B: 2 z\nB -> F'), ['A>B:1', 'E>B:2', 'B>F:2'], 'the latest sentence into B, nothing for C -> D');
assert.deepEqual([...edgeSteps(parseGraph('C -> D: y\nA -> B: 1 x', def.dialect), true).values()], [1, 2], 'in order: every connection by its line');

// the suggested label is written into the new connection
const next = G.addEdge(raw, def.dialect, 'Kundin', 'Shop', '->', def.newEdgeLabel(m, 'Kundin'));
assert.ok(next.includes('Kundin -> Shop: 3'), next);
assert.equal(G.addEdge('A\nB', def.dialect, 'A', 'B').trim().split('\n').pop(), 'A -> B', 'no label without numbering');

// types without numbering suggest nothing and draw labels as they are
const flow = buildGraphPlugin(parseSpec(fs.readFileSync('src/plugins/examples/processes/flow.plugin.yaml', 'utf8')));
assert.equal(flow.newEdgeLabel(parseGraph('A -> B: 1 x', flow.dialect), 'A'), '');
assert.equal(flow.style({}).numbered, false);

// numbered: true without continue: every connection gets the next step
const plain = buildGraphPlugin(parseSpec('name: steps\ntitle: Steps\nnumbered: true'));
assert.equal(plain.newEdgeLabel(parseGraph('A -> B: 1 x', plain.dialect), 'B'), '2');

// errors in the description
assert.throws(() => parseSpec('name: x\ntitle: X\nnumbered: yes please'), /„numbered“ ist true, false/); // i18n-ok: German message
assert.throws(() => parseSpec('name: x\ntitle: X\nnumbered: { continue: doc }'), /„numbered“ ist true, false/); // i18n-ok: German message
assert.throws(() => parseSpec('name: x\ntitle: X\ntags: { doc: {} }\nnumbered: { continue: [paper] }'), /Art „paper“ steht nicht unter „tags“/); // i18n-ok: German message
// aliases are resolved to the kind
const alias = parseSpec('name: x\ntitle: X\ntags: { document: { aliases: { de: dokument } } }\nnumbered: { continue: [Dokument] }');
assert.deepEqual((alias.numbered as { continue: string[] }).continue, ['document']);

// the examples parse without errors in both languages
for (const lang of ['de', 'en']) {
  setDocLang(lang);
  for (const name of ['domain-story', 'eventstorming']) {
    const d = buildGraphPlugin(parseSpec(fs.readFileSync(`src/plugins/examples/processes/${name}.plugin.yaml`, 'utf8'), lang));
    const tpl = d.template.split('\n').slice(1, -1).join('\n');
    const gm = parseGraph(tpl, d.dialect);
    assert.deepEqual(gm.errors, [], `${name} (${lang})`);
    const kinds = new Set(Object.keys(d.spec.tags ?? {}));
    for (const n of gm.nodes.values()) for (const t of n.tags) assert.ok(kinds.has(t), `${name} (${lang}): unknown kind ${t}`);
  }
}

console.log('steps ok');
