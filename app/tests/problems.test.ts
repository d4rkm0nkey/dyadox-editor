// The rules behind `dyadox check` and the marks while writing (src/core/problems.ts): which characters a problem is
// about, and what the repair changes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { contentProblems, frontmatterProblems, mermaidProblem, shifted, tagProblems, type Problem, type TagTable } from '../src/core/problems';
import { detailsProblems } from '../src/core/detailsCheck';
import { parseTimeline } from '../src/plugins/timeline/model';
import { parseGraph, graphProblems } from '../src/plugins/graph/model';
import { lineNumber } from '../src/core/scan';
import { loadTypes } from '../server/checkComponents';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

setLocale('en');
setDocLang('en');

const ex = (p: string) => fs.readFileSync(`src/plugins/examples/${p}.plugin.yaml`, 'utf8');
const { types } = loadTypes(new Map(['processes/flow', 'numbers/kpi', 'layout/board', 'planning/timeline', 'architecture/c4-context'].map((p) => [`components/${p}.plugin.yaml`, ex(p)])));
const table: TagTable = { type: (n) => types.get(n.toLowerCase().replace(/^sd-/, '')), names: () => [...types.keys()] };

/** Marked text, code and, if there is a repair, the text after it. */
const fixed = (text: string, p: Problem) => [...p.fix!.changes].sort((a, b) => b.from - a.from).reduce((s, c) => s.slice(0, c.from) + c.insert + s.slice(c.to), text);
const marks = (text: string) => tagProblems(text, table).map((p) => [text.slice(p.from, p.to), p.code]);

// A tag: its name is marked, opening and closing tag are repaired together
{
  const text = '# A\n\n<flwo direction="lr">\n  A -> B\n</flwo>\n';
  const [p, ...rest] = tagProblems(text, table);
  assert.equal(rest.length, 0);
  assert.equal(text.slice(p.from, p.to), '<flwo');
  assert.equal(fixed(text, p), text.replaceAll('flwo', 'flow'));
  assert.ok(!p.message.includes('Known:'), 'the list of all types is only for a report');
  assert.deepEqual(text.slice(p.block!.from, p.block!.to), text.slice(5, -1));
}
assert.deepEqual(marks('<flow>\n  A -> B\n'), [['<flow', 'unclosed-component']]);
assert.deepEqual(marks('`<flwo>` and\n\n```\n<flwo></flwo>\n```\n'), []);

// Attributes: the name alone, or name and value; the repair keeps the quotes as they are
{
  const text = "<kpi lable=\"x\" status='godo' value=12></kpi>";
  const ps = tagProblems(text, table);
  assert.deepEqual(marks(text), [['lable', 'unknown-attribute'], ["status='godo'", 'attribute-value']]);
  assert.equal(fixed(text, ps[0]), text.replace('lable', 'label'));
  assert.equal(fixed(text, ps[1]), text.replace('godo', 'good'));
}

// Shorthand: the exact word, in the page and inside a board
{
  const text = '<board>\n  <flow>\n    stock = Stock\n    Order => Ship\n    $stok -> Ship\n  </flow>\n</board>\n';
  const ps = tagProblems(text, table);
  assert.deepEqual(ps.map((p) => [text.slice(p.from, p.to), p.tag]), [['=>', 'flow'], ['$stok', 'flow']]);
  assert.equal(fixed(text, ps[0]), text.replace('=>', '->'));
  assert.equal(fixed(text, ps[1]), text.replace('$stok', '$stock'));
}
// Without an exact place the whole line, without the space around it; an empty component: its tag
assert.deepEqual(marks('<timeline year="2026">\n   Broken: sometime  \n</timeline>'), [['Broken: sometime', 'syntax']]);

// Kinds with a typo: a warning, in every writing; free tags and longer words are fine
{
  const flow = types.get('flow')!.dialect!;
  const typos = (raw: string) => graphProblems(raw, flow).map((p) => [raw.split('\n')[p.line].slice(...p.span!), p.fix, p.severity]);
  assert.deepEqual(typos('A [desicion] -> B [Databse, db]\nC [docment, customer]'), [['desicion', 'decision', 'warning'], ['docment', 'document', 'warning']]);
  assert.deepEqual(typos('A [personal-data] -> B [documents]\nC [pers] -> D [@decison]\n# E [desicion]'), []);
  const c4 = types.get('c4-context')!.dialect!;
  assert.deepEqual(graphProblems('A [internal] -> B [external]', c4), []);
  // Everyday words next to a kind: core, zone, note
  const near = { ...c4, tagAliases: { core: 'core', zone: 'zone', note: 'note' } };
  assert.deepEqual(graphProblems('A [code] -> B [gone]\nC [node, score] -> D [done]', near), []);
}
// An error in the base comes once, not once per variant; one in a variant comes too
{
  const flow = types.get('flow')!.dialect!;
  assert.deepEqual(graphProblems('A => B\nvariant: later\n  A -> C\n  C => D', flow).map((p) => p.line), [0, 3]);
}

// The arrow of another notation in a sequence
{
  const seq = [...(await import('../src/core/registry')).allPlugins()].find((p) => p.alias === 'sequence')!;
  const raw = 'Shop ->> Bank: pay\nBank --> Shop: ok';
  assert.deepEqual(contentProblems(raw, {}, seq, table).map((p) => [raw.slice(p.from, p.to), p.fix?.label]), [['->>', '->']]);
}

// Positions in a part of a text
{
  const raw = '<kpi lable="x"></kpi>', p = tagProblems(raw, table)[0], s = shifted(p, 10);
  assert.deepEqual([s.from - p.from, s.to - p.to, s.fix!.changes[0].from - p.fix!.changes[0].from, s.block!.from], [10, 10, 10, 10]);
}

// Front matter: the line the parser names; collapsible sections: the tag, or the line that needs a blank one before it
{
  const text = '---\nstatus: ok\ntags: [a, b\n---\n# A\n';
  const [p] = frontmatterProblems(text);
  assert.equal(p.code, 'frontmatter-yaml');
  assert.ok(p.from >= 4 && p.to <= text.indexOf('\n---\n# A') + 1, 'inside the header');
  assert.deepEqual(frontmatterProblems('---\nstatus: ok\n---\n'), []);
  const d = '- x\n\n<details>\n<summary>A</summary>\nText\n</details>\n';
  assert.deepEqual(detailsProblems(d).map((x) => d.slice(x.from, x.to)), ['Text']);
}

// Mermaid: a place of one character is widened to the rest of the line, and the exact place kept
{
  const code = 'flowchart LR\n  A --> B\n  B -->> C';
  const p = mermaidProblem({ code: 'SYNTAX', offset: code.indexOf('>>') + 1, length: 1, shortMessage: 'Expected a node id.' }, code);
  assert.equal(code.slice(p.from, p.to), 'B -->> C');
  assert.equal(p.at, code.indexOf('>>') + 1);
  const t = mermaidProblem({ code: 'UNSUPPORTED_DIAGRAM' }, '---\ntitle: x\n---\nflowchrt LR\n');
  assert.deepEqual([t.from, t.to], [17, 25]);
}

// Lines are counted as the source below a diagram shows them: the rest of the opening tag's line is none
assert.deepEqual([lineNumber('\n  A\n  B', 2), lineNumber('A\nB', 1), lineNumber('  \n', 0)], [2, 2, 1]);
assert.match(parseTimeline('\n  Alpha: sometime\n', 2026).errors[0].message, /^Line 1:/);
assert.equal(parseGraph('a = A\n$a -> B', types.get('flow')!.dialect!).errors.length, 0);

console.log('problems ok');
