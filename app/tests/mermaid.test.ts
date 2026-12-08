// Mermaid → Dyadox (src/core/mermaid.ts), the check warning, `dyadox convert` and the MCP tool.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { convertMermaid, findMermaidBlocks, convertMermaidInText, type Converted } from '../src/core/mermaid';
import { runCheck } from '../server/check';
import { runConvert, formatConvert, runExport, formatExport } from '../server/convert';
import { DocsTools } from '../server/mcp';
import { parseSequence } from '../src/plugins/charts';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

setLocale('en');
setDocLang('en');

const ok = (code: string): Converted => {
  const r = convertMermaid(code);
  assert.ok(r.ok, `not converted: ${JSON.stringify(r)}`);
  return r as Converted;
};
const lines = (r: Converted) => r.body.split('\n');

// --- flowchart: nodes, shapes, connections ------------------------------------------------------

{
  const r = ok('flowchart LR\n  A[Order received] --> B{In stock?}\n  B -->|yes| C[Ship]\n  B -- no --> D(Reorder)\n  D -.-> C');
  assert.equal(r.tag, 'flow');
  assert.deepEqual(r.attrs, { direction: 'lr' });
  assert.deepEqual(lines(r), [
    'In stock? [decision]',
    '',
    'Order received -> In stock?',
    'In stock? -> Ship: yes',
    'In stock? -> Reorder: no',
    'Reorder --> Ship',
  ]);
  assert.deepEqual(r.dropped, []);
}
{
  // graph, default direction top to bottom, no spaces, statements separated by ;
  const r = ok('graph\n  a-->b; b-->c');
  assert.deepEqual(r.attrs, { direction: 'tb' });
  assert.deepEqual(lines(r), ['a -> b', 'b -> c']);
  assert.deepEqual(ok('graph BT\na-->b').attrs, { direction: 'tb' });
  assert.deepEqual(ok('flowchart RL\na-->b').attrs, { direction: 'lr' });
}
{
  // Chains and &
  const r = ok('flowchart TD\n  A --> B --> C\n  C --> D & E\n  F & G --> H');
  assert.deepEqual(lines(r), ['A -> B', 'B -> C', 'C -> D', 'C -> E', 'F -> H', 'G -> H']);
}
{
  // Quoted labels, <br>, entities, Markdown strings, labels with characters of the shorthand
  const r = ok('flowchart TD\n  A["Step 1: check"] --> B["`**Bold** text`"]\n  B --> C[Line<br>break] --> D["Say #quot;hi#quot;"]\n  D --> E[List [x]]');
  const body = lines(r);
  assert.ok(body.includes('Step 1 – check -> **Bold** text'), r.body);
  assert.ok(body.includes('**Bold** text -> Line break'), r.body);
  assert.ok(body.includes('Line break -> Say "hi"'), r.body);
  assert.ok(body.some((l) => l.startsWith('Say "hi" -> List (x')), r.body);
}
{
  // Text in the middle, thick and dotted lines, label on dotted lines
  const r = ok('flowchart LR\n  A == heavy ==> B\n  B -. maybe .-> C\n  C ==> D\n  D -.->|later| E');
  assert.deepEqual(lines(r), ['A -> B: heavy', 'B --> C: maybe', 'C -> D', 'D --> E: later']);
  assert.deepEqual(r.dropped, []);
}
{
  // Ends without an arrow, circle, cross, both directions: drawn as arrows, reported
  const r = ok('flowchart LR\n  A --- B\n  B --o C\n  C --x D\n  D <--> E');
  assert.deepEqual(lines(r), ['A -> B', 'B -> C', 'C -> D', 'D -> E']);
  assert.deepEqual(r.dropped.map((d) => `${d.kind}@${d.line}`), ['arrowhead@2', 'arrowhead@3', 'arrowhead@4', 'arrowhead@5']);
}
{
  // Shapes: decision becomes a tag, plain boxes are no loss, others are reported
  const r = ok('flowchart TD\n  A([Start]) --> B[(Database)]\n  B --> C((Circle))\n  C --> D{{Hex}}\n  D --> E{Choice}\n  E --> F@{ shape: diamond, label: "New syntax" }');
  assert.ok(lines(r).includes('Choice [decision]'));
  assert.ok(lines(r).includes('New syntax [decision]'));
  assert.deepEqual(r.dropped.map((d) => `${d.kind}@${d.line}`), ['shape@2', 'shape@3', 'shape@4']);
}
{
  // Styling and click are left out and reported, comments ignored
  const r = ok('flowchart LR\n  %% comment\n  A:::hot --> B\n  classDef hot fill:#f00\n  class B hot\n  style A stroke:#333\n  linkStyle 0 stroke:red\n  click A "https://example.com"');
  assert.deepEqual(lines(r), ['A -> B']);
  assert.deepEqual(r.dropped.map((d) => `${d.kind}@${d.line}`), ['styling@3', 'styling@4', 'styling@5', 'styling@6', 'styling@7', 'click@8']);
}
{
  // Subgraphs become groups, nested; an element named inside a subgraph moves there
  const r = ok([
    'flowchart LR',
    '  A[Shop] --> B[Payment]',
    '  subgraph back [Backend]',
    '    B',
    '    subgraph db [Storage]',
    '      C[(Orders)]',
    '    end',
    '  end',
    '  B --> C',
    '  subgraph Empty',
    '  end',
  ].join('\n'));
  assert.deepEqual(lines(r), [
    'Backend:',
    '  Payment',
    '  Storage:',
    '    Orders',
    '',
    'Shop -> Payment',
    'Payment -> Orders',
  ]);
}
{
  // Connections to a subgraph are left out
  const r = ok('flowchart LR\n  subgraph one\n    A\n  end\n  X --> one');
  assert.ok(!r.body.includes('->'));
  assert.deepEqual(r.dropped.map((d) => d.kind), ['subgraph-edge']);
}
{
  // Equal labels stay separate elements: keys
  const r = ok('flowchart LR\n  a[Check] --> b[Fix]\n  b --> c[Check]');
  assert.deepEqual(lines(r), ['a = Check', 'c = Check', '', '$a -> Fix', 'Fix -> $c']);
}
{
  // Not understood lines are reported, the rest is kept
  const r = ok('flowchart LR\n  A --> B\n  ??? what\n  B --> C');
  assert.deepEqual(lines(r), ['A -> B', 'B -> C']);
  assert.deepEqual(r.dropped, [{ kind: 'unparsed', line: 3 }]);
  // Element without connections gets its own line
  assert.deepEqual(lines(ok('flowchart LR\n  A[Alone]')), ['Alone']);
}
{
  // Front matter and %%{init}%% (layout, look) do not apply: Dyadox draws itself; line numbers stay
  const r = ok('---\nconfig:\n  layout: elk\n  look: handDrawn\n---\n%%{init: {"look": "neo"}}%%\nflowchart LR\n  A --> B\n  ??? what');
  assert.deepEqual(lines(r), ['A -> B']);
  assert.deepEqual(r.dropped, [{ kind: 'unparsed', line: 9 }]);
}

// --- other Mermaid types -------------------------------------------------------------------------

assert.deepEqual(convertMermaid('classDiagram\n  A <|-- B'), { ok: false, type: 'classDiagram', target: 'classes', reason: 'unsupported' });
assert.deepEqual(convertMermaid('stateDiagram-v2\n  [*] --> A'), { ok: false, type: 'stateDiagram-v2', target: 'states', reason: 'unsupported' });
assert.deepEqual(convertMermaid('gitGraph\n  commit'), { ok: false, type: 'gitGraph', reason: 'unknown' });

// --- sequenceDiagram → sequence: participants, arrows, notes, frames -----------------------------------

{
  const r = ok([
    'sequenceDiagram', '  autonumber', '  actor U as User', '  participant S as Shop', '  activate S',
    '  U->>+S: order', '  loop Every minute', '    S-)Q: poll', '    alt paid', '      S-->>-U: ok', '    else open', '      S--xU: fail',
    '    end', '  end', '  par', '    S->>A: x', '  and', '    S->>B: y', '  end', '  rect rgb(0,0,0)', '    Note right of U: hi', '  end', '  opt', '    U->U: self',
  ].join('\n'));
  assert.deepEqual(r.attrs, { numbered: 'yes' });
  assert.deepEqual(lines(r), [
    'User [person]', 'Shop', 'User -> Shop: order', 'loop: Every minute', '  Shop --> Q: poll', '  alt: paid', '    Shop --> User: ok', '  else: open', '    Shop --> User: fail',
    '  end', 'end', 'par:', '  Shop -> A: x', 'else:', '  Shop -> B: y', 'end', 'note User: hi', 'opt:', '  User -> User: self', 'end',
  ]);
  assert.deepEqual(r.dropped, [{ kind: 'arrowhead', line: 12 }, { kind: 'styling', line: 20 }, { kind: 'arrowhead', line: 24 }]);
  // the result is valid sequence shorthand: frames nest and close
  assert.deepEqual(parseSequence(r.body).problems, []);
}

// --- pie → bars -------------------------------------------------------------------------------------

{
  const r = ok('pie showData title Returns by reason\n  "Too small" : 42.5\n  "Damaged": 30\n  "Other: misc" : 1.234\n  accTitle: x');
  assert.equal(r.tag, 'bars');
  assert.deepEqual(r.attrs, { title: 'Returns by reason', scale: 'share' });
  // 1.234 would be read as 1234 in bars: written so that it stays 1.234
  assert.deepEqual(lines(r), ['Too small: 42.5', 'Damaged: 30', 'Other: misc: 1.2340']);
  assert.deepEqual(r.dropped, []);
}
{
  const r = ok('pie\n  title "Say "hi""\n  "#1" : 5\n  "b" : lots');
  assert.equal(r.attrs.title, "Say 'hi'");
  assert.deepEqual(lines(r), ['1: 5']);
  assert.deepEqual(r.dropped, [{ kind: 'unparsed', line: 4 }]);
}

// --- xychart → bars ---------------------------------------------------------------------------------

{
  const r = ok('xychart-beta\n  title "Sales"\n  x-axis "Month" [jan, "feb, early", mar]\n  y-axis "Revenue" 0 --> 100\n  bar [50, 60.5, 70]\n  line [50, 60, 70]\n  bar [1, 2, 3]');
  assert.deepEqual(r.attrs, { title: 'Sales', form: 'columns' });
  assert.deepEqual(lines(r), ['jan: 50', 'feb, early: 60.5', 'mar: 70']);
  assert.deepEqual(r.dropped, [{ kind: 'axis', line: 3 }, { kind: 'axis', line: 4 }, { kind: 'series', line: 6 }, { kind: 'series', line: 7 }]);
}
{
  // Horizontal, numeric x range, only a line
  const r = ok('xychart-beta horizontal\n  x-axis 0 --> 10\n  line [1, 2, 3]');
  assert.deepEqual(r.attrs, { form: 'line' });
  assert.deepEqual(lines(r), ['0: 1', '5: 2', '10: 3']);
  assert.deepEqual(r.dropped, []);
  // Without x-axis: numbered
  assert.deepEqual(lines(ok('xychart\n  bar [3, 4]')), ['1: 3', '2: 4']);
}
assert.deepEqual(convertMermaid('  \n%% only a comment\n'), { ok: false, type: '', reason: 'empty' });

// --- blocks in a page ------------------------------------------------------------------------------

{
  const page = [
    '# Page',                 // 1
    '',
    '```mermaid',             // 3
    'graph LR',
    '  a --> b',
    '```',
    '',
    '````markdown',           // 8: example inside another fence is not a block
    '```mermaid',
    'graph LR',
    '```',
    '````',
    '',
    '- item',                 // 14
    '',
    '  ~~~ Mermaid',          // 16: indented in a list, tilde, case
    '  flowchart TD',
    '    x --> y',
    '  ~~~',
    '',
    '```mermaid',             // 21
    'sequenceDiagram',
    '```',
    '',
  ].join('\n');
  const blocks = findMermaidBlocks(page);
  assert.deepEqual(blocks.map((b) => b.line), [3, 16, 21]);
  assert.equal(blocks[1].indent, '  ');
  assert.equal(blocks[1].code, 'flowchart TD\n  x --> y');

  const conv = convertMermaidInText(page, (tag) => tag === 'flow');
  assert.deepEqual(conv.blocks.map((b) => b.replaced), [true, true, false]);
  assert.ok(conv.text.includes('<flow direction="lr">\n  a -> b\n</flow>\n\n````markdown'), conv.text);
  assert.ok(conv.text.includes('- item\n\n  <flow direction="tb">\n    x -> y\n  </flow>\n\n```mermaid\nsequenceDiagram'), conv.text);
  // Without the type in the docs nothing is replaced
  assert.equal(convertMermaidInText(page, () => false).text, page);
}

// --- check, convert and MCP on a docs folder -------------------------------------------------------

function dir(files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-mermaid-'));
  for (const [p, t] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(path.join(root, p), t);
  }
  return root;
}
const ex = (p: string) => fs.readFileSync(path.join('src/plugins/examples', p), 'utf8');
const flowPage = '# Orders\n\n```mermaid\nflowchart LR\n  A[Order] --> B{Paid?}\n  B -->|yes| C[Ship]\n  classDef x fill:red\n```\n\n```mermaid\nclassDiagram\n  A <|-- B\n```\n\n```mermaid\ngitGraph\n  commit\n```\n';

{
  const root = dir({ 'components/flow.plugin.yaml': ex('processes/flow.plugin.yaml'), 'components/classes.plugin.yaml': ex('models/classes.plugin.yaml'), 'Orders.md': flowPage });
  const issues = runCheck(root).issues.filter((i) => i.code === 'mermaid');
  assert.deepEqual(issues.map((i) => `${i.file}:${i.line} ${i.severity}`), ['Orders.md:3 warning', 'Orders.md:10 warning']);
  assert.match(issues[0].message, /<flow>.*dyadox convert Orders\.md --write/);
  assert.match(issues[1].message, /classDiagram.*<classes>/);
  // Without a counterpart: info, not a warning
  const info = runCheck(root).issues.filter((i) => i.code === 'mermaid-unsupported');
  assert.deepEqual(info.map((i) => `${i.line} ${i.severity}`), ['15 info']);
  assert.match(info[0].message, /gitGraph.*code block/);

  // Dry run changes nothing
  const dry = runConvert(root);
  assert.equal(fs.readFileSync(path.join(root, 'Orders.md'), 'utf8'), flowPage);
  assert.deepEqual(dry.items.map((i) => `${i.line} ${i.type} ${i.converted} ${i.reason ?? ''}`), ['3 flowchart true ', '10 classDiagram false unsupported', '15 gitGraph false unknown']);
  const text = formatConvert(dry);
  assert.match(text, /Orders\.md:3 {2}flowchart → <flow> – styling left out \(line 7\)/);
  assert.match(text, /1 block can be converted/);

  // Write: converted page passes the check apart from the remaining Mermaid block
  runConvert(root, { write: true });
  const after = fs.readFileSync(path.join(root, 'Orders.md'), 'utf8');
  assert.ok(after.includes('<flow direction="lr">\n  Paid? [decision]\n\n  Order -> Paid?\n  Paid? -> Ship: yes\n</flow>'), after);
  const left = runCheck(root).issues;
  assert.deepEqual(left.map((i) => i.code), ['mermaid', 'mermaid-unsupported'], JSON.stringify(left));
  assert.match(left[0].message, /classDiagram/);
}
{
  // Without the flow type: no conversion, no warning for flowchart
  const root = dir({ 'Orders.md': flowPage });
  assert.deepEqual(runCheck(root).issues.filter((i) => i.code === 'mermaid'), []);
  const r = runConvert(root, { write: true });
  assert.equal(r.items[0].reason, 'missing-type');
  assert.equal(fs.readFileSync(path.join(root, 'Orders.md'), 'utf8'), flowPage);
}
{
  // MCP: convert_mermaid writes and returns the check findings; read-only refuses
  const root = dir({ 'components/flow.plugin.yaml': ex('processes/flow.plugin.yaml'), 'Orders.md': flowPage });
  const ro = await new DocsTools({ root, distDir: '', readOnly: true, version: 't' }).call('convert_mermaid', { path: 'Orders.md' });
  assert.ok(ro.isError);
  const r = await new DocsTools({ root, distDir: '', version: 't' }).call('convert_mermaid', { path: 'Orders.md' });
  const out = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');
  assert.match(out, /line 3: flowchart → <flow> converted \(left out: styling\)/);
  assert.match(out, /line 10: classDiagram no converter yet: rewrite it yourself as <classes>/);
  assert.match(out, /Orders\.md changed/);
  assert.ok(fs.readFileSync(path.join(root, 'Orders.md'), 'utf8').includes('<flow direction="lr">'));
}
{
  // Pie and xychart with the bars type in the docs: warning, convert, then the page passes the check
  const page = '# Returns\n\n```mermaid\npie title Reasons\n  "Too small" : 42\n  "Damaged" : 30\n```\n\n```mermaid\nxychart-beta\n  x-axis [Mo, Tu]\n  y-axis 0 --> 50\n  bar [12, 30]\n```\n';
  const root = dir({ 'components/bars.plugin.yaml': ex('numbers/bars.plugin.yaml'), 'Returns.md': page });
  const issues = runCheck(root).issues.filter((i) => i.code === 'mermaid');
  assert.deepEqual(issues.map((i) => i.line), [3, 9]);
  assert.match(issues[0].message, /<bars>/);
  const dry = formatConvert(runConvert(root));
  assert.match(dry, /Returns\.md:9 {2}xychart-beta → <bars> – axis title and range left out \(line 12\)/);
  runConvert(root, { write: true });
  const after = fs.readFileSync(path.join(root, 'Returns.md'), 'utf8');
  assert.ok(after.includes('<bars title="Reasons" scale="share">\n  Too small: 42\n  Damaged: 30\n</bars>'), after);
  assert.ok(after.includes('<bars form="columns">\n  Mo: 12\n  Tu: 30\n</bars>'), after);
  assert.deepEqual(runCheck(root).issues, []);
}

// --- Dyadox → Mermaid (convert --to mermaid) and back ----------------------------------------------

{
  const page = [
    '# Orders', '',
    '<flow direction="lr">',
    '  Shop:',
    '    Check [decision]: is it paid?',
    '  Order [start] -> Check',
    '  Check -> [Ship](Ship.md): yes',
    '  Check --> Order: no',
    '</flow>', '',
    '<sequence numbered="yes">',
    '  Customer [person]',
    '  Customer -> Shop: order',
    '  alt: paid',
    '    Shop -> Stock: reserve',
    '  else: open',
    '    Shop --> Customer: reminder',
    '  end',
    '  == later ==',
    '</sequence>', '',
    '<bars>',
    '  A: 1',
    '</bars>', '',
  ].join('\n');
  const root = dir({
    'components/flow.plugin.yaml': ex('processes/flow.plugin.yaml'), 'components/sequence.plugin.yaml': ex('processes/sequence.plugin.yaml'),
    'components/bars.plugin.yaml': ex('numbers/bars.plugin.yaml'), 'Orders.md': page,
  });
  const items = runExport(root);
  assert.deepEqual(items.map((i) => `${i.line} ${i.tag} ${!!i.mermaid}`), ['3 flow true', '11 sequence true', '22 bars false']);
  const [flow, seq] = items;
  // Layout and look fixed, so that Mermaid's defaults do not change the drawing
  assert.ok(flow.mermaid!.startsWith('---\nconfig:\n  layout: dagre\n  look: classic\n---\nflowchart LR\n'), flow.mermaid);
  const { mermaid, report } = formatExport(items);
  assert.match(mermaid, /<!-- Orders\.md:3 <flow> -->\n```mermaid\n---/);
  assert.match(report, /Orders\.md:3 {2}<flow> → Mermaid – descriptions left out \(line 5\); kinds left out \(line 6\); links left out \(line 7\)/);
  assert.match(report, /Orders\.md:22 {2}<bars>: no export to Mermaid/);
  // Round trip: what Mermaid can show comes back the same
  const back = convertMermaid(flow.mermaid!) as Converted;
  assert.deepEqual(back.attrs, { direction: 'lr' });
  assert.deepEqual(lines(back), ['Shop:', '  Check [decision]', '', 'Order -> Check', 'Check -> Ship: yes', 'Check --> Order: no']);
  assert.deepEqual(back.dropped, []);
  const seqBack = convertMermaid(seq.mermaid!) as Converted;
  assert.deepEqual(seqBack.attrs, { numbered: 'yes' });
  assert.deepEqual(lines(seqBack), [
    'Customer [person]', 'Shop', 'Stock',
    'Customer -> Shop: order', 'alt: paid', '  Shop -> Stock: reserve', 'else: open', '  Shop --> Customer: reminder', 'end',
    'note Customer, Stock: later',
  ]);
}

console.log('mermaid: ok');
