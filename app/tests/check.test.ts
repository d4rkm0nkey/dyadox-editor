// dyadox check, components part (server/checkComponents.ts)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCheck, readTypes, errorCount } from '../server/check';
import { formatGitlab, formatSarif, formatJunit } from '../server/report';
import { selectChanged } from '../server/changed';
import { mergeAgents, generateSection, writeAgents, beginMarker, projectDocLang, typesInLang, END } from '../server/agentDocs';
import { formatText } from '../server/check';
import { checkComponents, loadTypes } from '../server/checkComponents';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

// The expected texts below are German: UI language and document language German
setLocale('de');
setDocLang('de');
const BEGIN = beginMarker('de');

const ex = (p: string) => fs.readFileSync(path.join('src/plugins/examples', p), 'utf8');

function doc(files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-check-'));
  for (const [p, t] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(path.join(root, p), t);
  }
  return runCheck(root);
}
function dir(files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-check-'));
  for (const [p, t] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(path.join(root, p), t);
  }
  return root;
}
const codes = (r: ReturnType<typeof runCheck>) => r.issues.map((i) => `${i.file}:${i.line} ${i.code}`);

const base = {
  'components/flow.plugin.yaml': ex('processes/flow.plugin.yaml'),
  'components/kpi.plugin.yaml': ex('numbers/kpi.plugin.yaml'),
  'components/board.plugin.yaml': ex('layout/board.plugin.yaml'),
  'components/timeline.plugin.yaml': ex('planning/timeline.plugin.yaml'),
};

// Clean page: no findings
{
  const r = doc({ ...base, 'A.md': '# A\n\n<flow direction="lr">\n  A -> B\n</flow>\n\n<kpi label="x" status="gut"></kpi>\n' });
  assert.deepEqual(codes(r), []);
}

// Values of keywords: English canonical form and German alias both pass (kpi example uses English values)
{
  const r = doc({ ...base, 'A.md': '<kpi status="good"></kpi>\n<kpi status="Warnung"></kpi>\n<kpi status="bad"></kpi>\n<kpi status="mies"></kpi>\n' });
  assert.deepEqual(codes(r), ['A.md:4 attribute-value']);
}
// Blocks with kind: block and kind: baustein, content as {{content}} or {{inhalt}}
{
  const r = doc({
    ...base,
    'components/box.plugin.yaml': 'name: box\nkind: block\ntitle: Box\nattributes:\n  tone: { values: [good, bad] }\nhtml: "<div class=\'{{tone}}\'>{{content}}</div>"\n',
    'components/kiste.plugin.yaml': 'name: kiste\nkind: baustein\ntitle: Kiste\nhtml: "<div>{{inhalt}}</div>"\n', // i18n-ok: German alias
    'A.md': '<box tone="gut">\n\n<kpi status="good"></kpi>\n\n</box>\n\n<kiste>Text</kiste>\n', // i18n-ok: German alias
  });
  assert.deepEqual(codes(r), []);
}

// <column> inside <columns> is part of the format; components inside it are still checked; align takes both spellings
{
  const cols = { ...base, 'components/columns.plugin.yaml': ex('layout/columns.plugin.yaml') };
  const ok = doc({ ...cols, 'A.md': '<columns align="mittig">\n<column>\n\nText\n\n</column>\n<column>\n\n<flow>\n  A -> B\n</flow>\n\n</column>\n</columns>\n\n<columns align="bottom"></columns>\n' });
  assert.deepEqual(codes(ok), []);
  const bad = doc({ ...cols, 'A.md': '<columns align="links">\n<column>\n\n<flwo></flwo>\n\n</column>\n</columns>\n' });
  assert.deepEqual(codes(bad), ['A.md:1 attribute-value', 'A.md:4 unknown-component']);
}

// Unknown component with a suggestion; examples in code stay untouched
{
  const r = doc({ ...base, 'A.md': '# A\n\n<flwo>\n  A -> B\n</flwo>\n\n`<gibtsnicht>` und\n\n```html\n<auchnicht></auchnicht>\n```\n' });
  assert.deepEqual(codes(r), ['A.md:3 unknown-component']);
  assert.equal(r.issues[0].suggestion, '<flow>');
  assert.equal(errorCount(r), 1);
}

// Front matter is YAML, not Markdown: <name> in it is text; lines after it are still counted correctly
{
  const r = doc({ ...base, 'A.md': '---\ndescription: Typ <name> anlegen, z. B. <c4-context>\n---\n# A\n\n<flwo>\n</flwo>\n' });
  assert.deepEqual(codes(r), ['A.md:6 unknown-component']);
}

// Attributes: unknown, wrong value, not a number; global attributes are allowed
{
  const r = doc({ ...base, 'A.md': '<kpi lable="x" status="super" id="k" data-x="1"></kpi>\n\n<flow direction="rl" class="c">\n  A -> B\n</flow>\n' });
  assert.deepEqual(codes(r), ['A.md:1 unknown-attribute', 'A.md:1 attribute-value', 'A.md:3 attribute-value']);
  assert.equal(r.issues[0].suggestion, 'label');
  assert.equal(r.issues[1].suggestion, undefined);
}

// Shorthand: errors with the line in the file, also in .viz and nested in a board
{
  const r = doc({
    ...base,
    'A.md': '# A\n\n![x](A/k.viz)\n',
    'A/k.viz': '<flow>\n  A -> B\n  $lager -> C\n</flow>\n',
    'B.md': '<board>\n  <kpi status="schlecht"></kpi>\n  <kpi status="mies"></kpi>\n</board>\n',
    'C.md': '<timeline year="2026">\n  Projekt: Jan–Mär\n  Kaputt: irgendwann\n</timeline>\n',
  });
  assert.deepEqual(codes(r), ['A/k.viz:3 syntax', 'B.md:3 attribute-value', 'C.md:3 syntax']);
  assert.match(r.issues[0].message, /Kennung \$lager ist nicht definiert/);
}

// Closing tag missing
{
  const r = doc({ ...base, 'A.md': '# A\n\n<flow>\n  A -> B\n' });
  assert.deepEqual(codes(r), ['A.md:3 unclosed-component']);
}

// Spec files: errors with line, duplicate names, fixed colors (shadows excepted)
{
  const r = doc({
    ...base,
    'components/kaputt.plugin.yaml': 'name: kaputt\ntitle: Kaputt\ndirection: diagonal\n',
    'components/x/flow.plugin.yaml': ex('processes/flow.plugin.yaml'),
    'components/bunt.plugin.yaml': 'name: bunt\ntitle: Bunt\ncss: |\n  .n { color: #c0392b; box-shadow: 0 1px 2px rgba(0,0,0,.1); }\n',
  });
  assert.deepEqual(codes(r), ['components/bunt.plugin.yaml:4 fixed-color', 'components/kaputt.plugin.yaml:3 component-spec', 'components/x/flow.plugin.yaml:1 component-name']);
  assert.equal(r.issues[0].severity, 'warning');
}

// Black/white in color-mix() for darkening is no fixed color
{
  const r = doc({ 'components/m.plugin.yaml': 'name: m\ntitle: M\ncss: |\n  /* z. B. .st { background: #fff; } */\n  .n { border-color: color-mix(in srgb, var(--c) 60%, #000); color: color-mix(in srgb, var(--doc-primary), white); }\n' });
  assert.deepEqual(codes(r), []);
}

// Reports for pipelines: paths relative to the Git root, stable fingerprints
{
  const r = doc({ ...base, 'A.md': '<flwo></flwo>\n\n<kpi status="x"></kpi>\n' });
  const gl = JSON.parse(formatGitlab(r, 'docs'));
  assert.equal(gl.length, 2);
  assert.equal(gl[0].location.path, 'docs/A.md');
  assert.equal(gl[0].location.lines.begin, 1);
  assert.equal(gl[0].severity, 'major');
  assert.equal(gl[0].check_name, 'dyadox/unknown-component');
  assert.match(gl[0].description, /meintest du <flow>/);
  assert.notEqual(gl[0].fingerprint, gl[1].fingerprint);
  const sarif = JSON.parse(formatSarif(r, 'docs', '0.1.0'));
  assert.equal(sarif.runs[0].results[1].locations[0].physicalLocation.artifactLocation.uri, 'docs/A.md');
  assert.equal(sarif.runs[0].results[1].locations[0].physicalLocation.region.startLine, 3);
  const junit = formatJunit(r, '');
  assert.match(junit, /failures="1"/);
  assert.match(junit, /&lt;flwo&gt;/);
  assert.match(formatJunit(doc({ 'A.md': '# A\n' }), ''), /<testcase classname="dyadox.check" name="1 Dateien"\/>/);
  // English UI: messages and summary in English, codes unchanged
  setLocale('en');
  const en = doc({ ...base, 'A.md': '<flwo></flwo>\n\n<kpi status="x"></kpi>\n' });
  assert.deepEqual(en.issues.map((i) => i.code), ['unknown-component', 'attribute-value']);
  assert.match(en.issues[0].message, /is no known component/);
  assert.match(formatText(en), /did you mean <flow>\?/);
  assert.match(formatText(en), /2 errors in \d+ files\n$/);
  assert.match(formatJunit(doc({ 'A.md': '# A\n' }), ''), /name="1 file"/);
  setLocale('de');
}

// --changed: changed pages and pages that refer to something changed or deleted; new type = everything
{
  const texts = new Map([['A.md', 'Siehe [B](B.md)'], ['C.md', '<code-file src="../src/x.cs"></code-file>'], ['D.md', 'nichts']]);
  assert.deepEqual(selectChanged(texts, ['D.md'], []), ['D.md']);
  assert.deepEqual(selectChanged(texts, ['B2.md'], ['B.md']), ['A.md']);
  assert.deepEqual(selectChanged(texts, ['../src/x.cs'], []), ['C.md']);
  assert.equal(selectChanged(texts, ['components/flow.plugin.yaml'], []), undefined);
  assert.deepEqual(selectChanged(texts, [], []), []);
}

// AGENTS.md: generated part between markers, own text stays
{
  const root = dir(base);
  const table = readTypes(root);
  const section = generateSection(table);
  assert.ok(section.startsWith(BEGIN) && section.endsWith(END));
  assert.match(section, /### flow – /);
  assert.match(section, /### kpi – Kennzahl/);
  assert.match(section, /`status` \(neutral \| good \| warning \| bad\)/);
  assert.doesNotMatch(section.split('### flow')[1].split('###')[0], /Gruppe \(eingerückt\)/);   // shared syntax appears only once
  const team = `# Unsere Doku\n\nVorher.\n\n${BEGIN}\nalt\n${END}\n\nNachher bleibt.\n`;
  const merged = mergeAgents(team, section);
  assert.ok(merged.startsWith('# Unsere Doku\n\nVorher.\n\n' + BEGIN));
  assert.ok(merged.endsWith(END + '\n\nNachher bleibt.\n'));
  assert.equal(mergeAgents(merged, section), merged);
  assert.ok(mergeAgents('Nur Team-Text\n', section).startsWith('Nur Team-Text\n\n' + BEGIN));

  assert.equal(writeAgents(root, table, { check: true }).changed, true);
  assert.equal(fs.existsSync(path.join(root, 'AGENTS.md')), false);   // --check writes nothing
  const w = writeAgents(root, table);
  assert.equal(w.created, true);
  assert.equal(w.claude, 'created');
  assert.equal(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), '@AGENTS.md\n');
  assert.equal(writeAgents(root, table, { check: true }).changed, false);
  // AGENTS.md and CLAUDE.md are no doc pages
  assert.equal(runCheck(root).files, 4);
  fs.writeFileSync(path.join(root, 'components/neu.plugin.yaml'), 'name: neu\ntitle: Neu\n');
  assert.equal(writeAgents(root, readTypes(root), { check: true }).changed, true);
  // The check reports the outdated AGENTS.md, but not for a single page
  assert.ok(runCheck(root).issues.some((i) => i.code === 'agents-stale'));
  assert.ok(runCheck(root, ['components/neu.plugin.yaml']).issues.some((i) => i.code === 'agents-stale'));
  fs.writeFileSync(path.join(root, 'A.md'), '# A\n');
  assert.ok(!runCheck(root, ['A.md']).issues.some((i) => i.code === 'agents-stale'));
}

// AGENTS.md in the document language: dyadox.yaml, otherwise detected from the pages, otherwise English
{
  const root = dir({ ...base });
  assert.equal(projectDocLang(root), 'en');
  fs.writeFileSync(path.join(root, 'A.md'), '# A\n\nDas ist eine Seite, die auf Deutsch geschrieben ist und die man als deutsch erkennen kann.\n'); // i18n-ok
  assert.equal(projectDocLang(root), 'de');
  fs.writeFileSync(path.join(root, 'dyadox.yaml'), 'lang: en\n');
  assert.equal(projectDocLang(root), 'en');
  setDocLang('en');
  // types are read in the document language (typesInLang), independent of the UI language of the test
  const w = writeAgents(root, readTypes);
  assert.ok(w.created);
  const text = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  assert.ok(text.startsWith('# Docs with Dyadox\n'));
  assert.ok(text.includes(beginMarker('en')) && text.includes('## Rules') && text.includes('## Components'));
  // the shared graph syntax follows the document language, not the UI language (German here)
  assert.ok(text.includes('`Group: ⏎ A -> B` Group (indented)'), text);
  assert.ok(!text.includes('Gruppe (eingerückt)'));
  // the generated part of a German AGENTS.md is recognized and replaced
  const de = mergeAgents(null, generateSection(typesInLang(root, readTypes, 'de'), [], 'de'), 'de');
  assert.ok(de.startsWith('# Doku mit Dyadox\n')); // i18n-ok
  assert.ok(mergeAgents(de, generateSection(readTypes(root), [], 'en'), 'en').includes('## Rules'));
  setDocLang('de');
}

// Shared elements: same name across diagrams; spelling project-wide, kind and description per diagram type
{
  const types = { ...base, 'components/c4-container.plugin.yaml': ex('architecture/c4-container.plugin.yaml') };
  const files = {
    ...types,
    'A.md': '<c4-container>\n  Order API: .NET · orders\n  Order DB [db]: PostgreSQL\n</c4-container>\n',
    'B.md': '<c4-container>\n  Order API: .NET · takes orders\n  Order API -> Order DB\n  Order-API -> x\n</c4-container>\n',
    // other type: another description is fine; keyed elements stay in their diagram
    'C.md': '<flow>\n  Order API: receives the order\n  k = order db: local\n</flow>\n',
  };
  const r = doc(files);
  assert.deepEqual(codes(r), ['B.md:2 element-description', 'B.md:3 element-kind', 'B.md:4 element-name']);
  const name = r.issues.find((i) => i.code === 'element-name')!;
  assert.equal(name.suggestion, 'Order API');
  assert.ok(name.message.includes('A.md:2'), name.message);
  // --changed: reports only in the selected files, but compares with all
  const root = dir(files);
  assert.deepEqual(codes(runCheck(root, ['A.md'])), []);
  assert.equal(codes(runCheck(root, ['B.md'])).length, 3);
}

// Teams of shared elements: compared across diagram types, with the team of the group; no team is no finding and the tag is no kind
{
  const r = doc({
    ...base, 'components/c4-container.plugin.yaml': ex('architecture/c4-container.plugin.yaml'),
    'T.md': '# T\n',
    'A.md': '<c4-container>\n  [@Shop](T.md)\n  [@Gone](Gone.md)\n  Shop [@Shop]:\n    Order API\n    Order DB [db]\n  Mail [@Shop]\n</c4-container>\n',
    'B.md': '<c4-container>\n  Order API\n  Order DB [db, @Shop]\n  Mail [@Shop]\n</c4-container>\n\n<flow>\n  Order API [@Stock]: sends\n</flow>\n',
  });
  assert.deepEqual(codes(r), ['A.md:3 link-missing', 'B.md:8 element-team']);
  assert.ok(r.issues.find((i) => i.code === 'element-team')!.message.includes('A.md:5'));
}

// <web-panel>: part of the format; the address must be https (http only for localhost)
{
  setLocale('en');
  const table = loadTypes(new Map());
  const panel = (src: string) => checkComponents('A.md', `# A\n\n<web-panel src="${src}"></web-panel>\n`, table).map((i) => i.message);
  assert.deepEqual(panel('https://grafana.example.com/d/1?kiosk'), []);
  assert.deepEqual(panel('http://localhost:3000/d/1'), []);
  assert.match(panel('http://grafana.example.com/')[0], /must be an https address/);
  assert.match(panel('javascript:alert(1)')[0], /must be an https address/);
}

console.log('check: ok');
