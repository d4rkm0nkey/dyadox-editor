// Description files of diagram types (*.plugin.yaml): examples, errors, building blocks, customizations,
// texts per language, aliases of kinds, and copies in the example docs that must keep working.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import YAML from 'yaml';
import { parseSpec, buildGraphPlugin, SpecError, fillHtml } from '../src/plugins/graph/plugins';
import { STARTER, BLOCK_STARTER, extendStarter } from '../src/core/components-starter';
import { parseGraph, splitColumn, keyRow } from '../src/plugins/graph/model';
import { elkLayoutOptions } from '../src/plugins/graph/elk';
import { DIAGRAM_ICONS } from '../src/core/diagramIcons';
import { parseBlockSpec, buildBlockPlugin, parseExtendSpec, extendPlugin, specKind } from '../src/plugins/block/block';
import { graphTemplate, kindTag, kindOf, exampleFor, pickText } from '../src/plugins/graph/spec';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

// the checks below use the German texts of the examples and German error messages
setLocale('de');
setDocLang('de');

// built-in types are valid and result in complete plugins
// examples are in category subfolders; a name may only occur once across all folders
const exampleFiles = (fs.readdirSync('src/plugins/examples', { recursive: true }) as string[])
  .filter((f) => f.endsWith('.plugin.yaml')).map((f) => f.replace(/\\/g, '/'));
const ex = (name: string) => {
  const f = exampleFiles.find((x) => x.endsWith(`/${name}.plugin.yaml`) || x === `${name}.plugin.yaml`);
  assert.ok(f, `example ${name} missing`);
  return fs.readFileSync(`src/plugins/examples/${f}`, 'utf8');
};
assert.ok(exampleFiles.every((f) => f.includes('/')), 'every example is in a category');
const exampleNames = exampleFiles.map((f) => f.slice(f.lastIndexOf('/') + 1));
assert.equal(new Set(exampleNames).size, exampleNames.length, 'example names are unique across all folders');
for (const f of exampleFiles) {
  const text = fs.readFileSync(`src/plugins/examples/${f}`, 'utf8');
  if (specKind(text) === 'extends') {
    const e = parseExtendSpec(text, (n) => ['board', 'columns', 'sequence', 'pipeline', 'bars', 'timeline', 'gantt', 'git-graph', 'story-map', 'kanban', 'journey', 'matrix', 'risk-matrix', 'decisions', 'page-list'].includes(n));
    if (!f.endsWith(`/${e.name}.plugin.yaml`)) assert.fail(`${f}: file name does not match name "${e.name}"`);
    continue;
  }
  if (specKind(text) === 'block') {
    const b = buildBlockPlugin(parseBlockSpec(text));
    assert.equal(b.editor, 'properties');
    assert.ok(b.template.startsWith(`<${b.alias}`), b.template);
    continue;
  }
  const spec = parseSpec(text);
  const def = buildGraphPlugin(spec);
  assert.equal(def.name, `sd-${spec.name}`);
  assert.ok(def.template.startsWith(`<${spec.name}>`), def.template);
  assert.ok(def.syntax!.length > 3);
}
const c4 = buildGraphPlugin(parseSpec(ex('c4-context')));
assert.deepEqual(c4.dialect.arrows, ['->', '-->']);
assert.deepEqual(c4.tagOptions.map((t) => t.tag), ['person', 'external', 'db']);
assert.ok(c4.css!.includes('.t-person{'));
const cls = buildGraphPlugin(parseSpec(ex('classes')));
assert.equal(cls.dialect.members, true);
assert.equal(cls.style({}).edge('<|--').start, 'triangle-open');
assert.deepEqual(cls.style({}).edge('..|>'), { dashed: true, start: undefined, end: 'triangle-open' });
assert.equal(cls.style({}).edge('--').end, 'none');

// the template for new types is valid
const starter = buildGraphPlugin(parseSpec(STARTER('er', 'ER-Diagramm')));
assert.equal(starter.alias, 'er');

// errors with line number
const bad = (text: string, re: RegExp, line?: number) => {
  try { parseSpec(text); assert.fail('no error'); } catch (e) {
    assert.ok(e instanceof SpecError, String(e));
    assert.match(e.message, re);
    if (line) assert.equal(e.line, line, e.message);
  }
};
bad('title: X', /name/);
bad('name: Er\ntitle: X', /name/, 1);
bad('name: er\ntitle: X\ntags:\n  a:\n    shape: stern', /shape/, 5);
bad('name: er\ntitle: X\narrows:\n  "->":\n    end: pfeil', /end/, 5);
bad('name: er\ntitle: [unclosed', /./, 2);
// html templates
bad('name: er\ntitle: X\ntags:\n  a:\n    html: "<b>{{titel}}</b>"', /unbekannter Platzhalter \{\{titel\}\}/, 5); // i18n-ok: German message
assert.equal(fillHtml('<b>{{name}}</b>{{#desc}}<i>{{desc}}</i>{{/desc}}', { name: 'A<B', desc: '' }), '<b>A&lt;B</b>');
assert.equal(fillHtml('{{#desc}}<i>{{ desc }}</i>{{/desc}}', { desc: 'x' }), '<i>x</i>');
parseSpec('name: er\ntitle: X\nnode:\n  html: |\n    <b>{{name}}</b>\n    {{#desc}}<i>{{desc}}</i>{{/desc}}');
// building blocks
const kpi = buildBlockPlugin(parseBlockSpec(ex('kpi')));
assert.equal(kpi.attributes!.status.type, 'enum');
assert.deepEqual(kpi.attributes!.status.values, ['neutral', 'good', 'warning', 'bad']);
assert.equal(kpi.htmlContent, false);
const card = buildBlockPlugin(parseBlockSpec(ex('card')));
assert.equal(card.htmlContent, true);
assert.equal(buildBlockPlugin(parseBlockSpec(BLOCK_STARTER('ampel', 'Ampel'))).alias, 'ampel');
assert.equal(specKind(BLOCK_STARTER('a', 'A')), 'block');
// kind: block is the canonical form, baustein its German alias; starters write the form of the document language
assert.equal(specKind('name: a\nkind: block\n'), 'block');
assert.equal(specKind('name: a\nkind: "Baustein"\n'), 'block'); // i18n-ok: German alias
assert.equal(specKind('name: a\nkind: other\n'), 'graph');
const starterEn = BLOCK_STARTER('a', 'A', 'en'), starterDe = BLOCK_STARTER('a', 'A', 'de');
assert.ok(starterEn.includes('kind: block') && starterEn.includes('{{content}}') && !/\{\{inhalt\}\}|kind: baustein/.test(starterEn), starterEn); // i18n-ok: checks the German form is absent
assert.ok(starterDe.includes('kind: baustein') && starterDe.includes('{{inhalt}}')); // i18n-ok: German starter
assert.equal(buildBlockPlugin(parseBlockSpec(starterEn)).htmlContent, true);
// content placeholder: {{content}} and the alias {{inhalt}}; both names are reserved for attributes
assert.equal(buildBlockPlugin(parseBlockSpec('name: x\nkind: block\ntitle: X\nhtml: "<div>{{content}}</div>"')).htmlContent, true);
assert.equal(buildBlockPlugin(parseBlockSpec('name: x\nkind: baustein\ntitle: X\nhtml: "<div>{{inhalt}}</div>"')).htmlContent, true); // i18n-ok: German alias
const badBlock = (text: string, re: RegExp) => { try { parseBlockSpec(text); assert.fail('no error'); } catch (e) { assert.match((e as Error).message, re); } };
badBlock('name: x\nkind: baustein\ntitle: X\nhtml: "{{farbe}}"', /unbekannter Platzhalter \{\{farbe\}\}/); // i18n-ok: German message
badBlock('name: x\nkind: baustein\ntitle: X\nattributes:\n  a: {}\nhtml: "{{a|blau}}"', /unbekannter Filter/);
badBlock('name: x\nkind: baustein\ntitle: X', /„html“ fehlt/); // i18n-ok: German message
badBlock('name: x\nkind: block\ntitle: X\nattributes:\n  content: {}\nhtml: "x"', /reserviert/);
badBlock('name: x\nkind: block\ntitle: X\nattributes:\n  inhalt: {}\nhtml: "x"', /reserviert/); // i18n-ok: German alias
badBlock('name: x\nkind: block\ntitle: X\nattributes:\n  a: {}\nhtml: "{{a|blau}}"', /unbekannter Filter „\|blau“. Möglich: \|direction, \|arrow, \|lower, \|upper/); // i18n-ok: German message
// filters and sections
assert.equal(fillHtml('{{t|pfeil}} {{t|richtung}}', { t: '-12' }), '▼ fällt'); // i18n-ok: format words
assert.equal(fillHtml('{{t|pfeil}} {{t|richtung}}', { t: '+6 %' }), '▲ steigt');
// English filter names return English words; the German names return German words
assert.equal(fillHtml('{{t|arrow}} {{t|direction}} {{u|direction}}', { t: '-12', u: '0' }), '▼ down same');
assert.equal(fillHtml('{{t|upper}} {{t|lower}} {{t|gross}} {{t|Klein}}', { t: 'Ab' }), 'AB ab AB ab');
// in class attributes keyword values get all their forms, so CSS for the old and the new form applies
assert.equal(fillHtml('<div class="kpi {{s}}">{{s}}</div>', { s: 'gut' }, { classAliases: true }), '<div class="kpi gut good">gut</div>'); // i18n-ok: German alias
assert.equal(fillHtml('<div class="kpi {{s}}"></div>', { s: 'warning' }, { classAliases: true }), '<div class="kpi warning warnung"></div>'); // i18n-ok: German alias
assert.equal(fillHtml('<i class="t {{t|direction}}"></i>', { t: '-3' }, { classAliases: true }), '<i class="t down fällt faellt"></i>'); // i18n-ok: German alias
assert.equal(fillHtml('<i class="t {{t|richtung}}"></i>', { t: '+3' }, { classAliases: true }), '<i class="t steigt up"></i>'); // i18n-ok: German alias
assert.equal(fillHtml('<i class="{{s}}"></i>', { s: 'gut' }), '<i class="gut"></i>', 'only with classAliases');
assert.equal(fillHtml('{{^t}}empty{{/t}}{{#t}}full{{/t}}', { t: '' }), 'empty');
assert.equal(fillHtml('{{#a}}A{{#b}}B{{/b}}{{/a}}', { a: '1', b: '' }), 'A');

// customization of built-in code types
const base = { name: 'sd-board', alias: 'board', title: 'Board', icon: '🧭', description: 'd', editor: 'board' as const, template: '<board></board>', css: '.board{}', render() {} };
const ext = parseExtendSpec(extendStarter(base), (n) => n === 'board');
assert.equal(ext.name, 'board');
const merged = extendPlugin(base, { ...ext, css: '.board{color:red}', icon: '🗺' });
assert.equal(merged.editor, 'board');
assert.equal(merged.icon, '🗺');
assert.ok(merged.css!.indexOf('.board{}') < merged.css!.indexOf('color:red'));
assert.throws(() => parseExtendSpec('extends: board\nhtml: x', () => true), /geht bei Typen mit eingebautem Verhalten/); // i18n-ok: German message
assert.throws(() => parseExtendSpec('extends: nonexistent', () => false), /gibt es nicht/); // i18n-ok: German message
const variant = parseExtendSpec('extends: board\nname: overview', () => true);
assert.equal(extendPlugin(base, variant).name, 'sd-overview');
// getters of the base type stay lazy: read when used (language at that time), not when the type is loaded
{
  let lang = 'en';
  const lazy = {
    ...base, render() {},
    get title() { return lang === 'en' ? 'Board' : 'Tafel'; },
    get template() { return `<board>${lang}</board>`; },
    get syntax() { return [{ code: '<board>', text: lang }]; },
    get attributes() { return { height: { label: lang, type: 'number' as const } }; },
  };
  const m = extendPlugin(lazy, parseExtendSpec('extends: board\nname: lazy', () => true));
  assert.deepEqual([m.title, m.template, m.syntax![0].text, m.attributes!.height.label, m.alias], ['Board', '<board>en</board>', 'en', 'en', 'lazy']);
  lang = 'de';
  assert.deepEqual([m.title, m.template, m.syntax![0].text, m.attributes!.height.label], ['Tafel', '<board>de</board>', 'de', 'de']);
  assert.equal(m.editor, 'board');
}

// graph types: example templates parse without errors, groups/columns/arrows arrive
const example = (name: string) => {
  const def = buildGraphPlugin(parseSpec(ex(name)));
  const m = parseGraph(def.spec.template!, def.dialect);
  assert.deepEqual(m.errors, [], name);
  return { def, m };
};
const erd = example('erd');
assert.deepEqual(erd.m.nodes.get('Kunde')!.members, ['id: uuid PK', 'email: text']);
assert.equal(erd.def.style({}).edge('--<').end, 'crowfoot');
assert.equal(erd.def.style({}).edge('--').end, 'one');
assert.equal(erd.def.style({}).edge('--<').start, 'one');
assert.equal(erd.def.style({}).edge('>--<').start, 'crowfoot');
// columns: name, type, keys; an edge attaches at the foreign key named after the other table, there at the primary key
assert.deepEqual(splitColumn('kunde_id: uuid FK'), { name: 'kunde_id', type: 'uuid', keys: ['FK'] });
assert.deepEqual(splitColumn('id: int PK, FK'), { name: 'id', type: 'int', keys: ['PK', 'FK'] });
assert.deepEqual(splitColumn('email: text'), { name: 'email', type: 'text', keys: [] });
const row = erd.def.style({}).row!, tbl = (id: string) => erd.m.nodes.get(id)!;
assert.deepEqual([row(tbl('Bestellung'), tbl('Kunde')), row(tbl('Kunde'), tbl('Bestellung'))], [1, 0]);
assert.deepEqual([row(tbl('Position'), tbl('Bestellung')), row(tbl('Kunde'), tbl('Position'))], [0, undefined]);
assert.equal(keyRow({ ...tbl('Bestellung'), members: ['customer_id: uuid FK'] }, { ...tbl('Kunde'), label: 'Customers' }), 0);
assert.deepEqual(erd.m.edges.map((e) => e.arrow), ['--<', '--<']);
const dep = example('deployment');
assert.equal(dep.m.groups.get('shop')!.parent, 'prod-1');
assert.equal(dep.m.groups.get('prod-1')!.parent, 'Produktion');
// A group's kind ([umgebung] is an alias of environment) is the mark at its title
assert.deepEqual(dep.m.groups.get('Produktion')!.tags, ['environment']);
assert.ok(['Umgebung', 'Environment'].includes(dep.def.style({}).groupKind!(dep.m.groups.get('Produktion')!.tags)!));
assert.equal(dep.m.nodes.get('Bestell-API')!.group, 'shop');
assert.equal(example('c4-component').m.nodes.get('Bestell-Dienst')!.group, 'Bestell-API');
const msg = example('messaging');
assert.ok(msg.m.nodes.get('order.created.dlq')!.tags.includes('dlq'));
assert.ok(msg.m.edges.some((e) => e.arrow === '..>'));
const cm = example('context-map');
assert.ok(cm.m.edges.some((e) => e.arrow === '<->'));
assert.equal(cm.def.style({}).edge('<->').start, 'arrow');

// arrangement (layout): default layered, mind map radial; invalid values with line number
assert.equal(example('mindmap').def.style({}).layout, 'radial');
assert.equal(example('erd').def.style({}).layout, 'layered');
assert.equal(example('erd').def.style({ layout: 'tree' }).layout, 'tree');
assert.equal(example('erd').def.style({ layout: 'quatsch' }).layout, 'layered');
assert.equal(example('mindmap').def.attributes!.layout.default, 'radial');
// org chart: tree from the top, person as description, functional line dashed
const org = example('org-chart');
assert.equal(org.def.style({}).layout, 'tree');
assert.ok(org.m.nodes.get('Vertrieb')!.tags.includes('lead'));
assert.equal(org.m.nodes.get('Vertrieb')!.desc, 'Jonas Weber');
assert.ok(org.m.edges.some((e) => e.arrow === '..'));
// role abbreviations of single persons are combined
const rollen = parseGraph('Team -- Anna [tl, be]', org.def.dialect);
assert.deepEqual(rollen.nodes.get('Anna')!.tags, ['tl', 'be']);
assert.equal(org.def.spec.tags!.tl.badge, 'TL');
bad('name: x\ntitle: X\nlayout: circle', /„layout“ muss/, 3);
assert.equal(elkLayoutOptions(undefined, 'DOWN')['elk.algorithm'], 'layered');
// state machine: condition and action stay in the label
const st = example('states');
assert.ok(st.m.edges.some((e) => e.label === '[verpackt] / Mail an Kunde'));
assert.ok(st.m.nodes.get('Start')!.tags.includes('start'));
// impact map: four levels as kinds
assert.deepEqual(example('impact-map').def.tagOptions.map((t) => t.tag), ['goal', 'actor', 'impact', 'deliverable']);
// swimlane: lanes from the top-level groups, lane from the declaration
const sw = example('swimlane');
assert.equal(sw.def.style({}).lanes, true);
assert.equal(example('flow').def.style({}).lanes, false);
assert.equal(sw.m.nodes.get('Freigeben')!.group, 'Teamleitung');
assert.equal(sw.m.nodes.get('Resturlaub buchen')!.group, 'Personal');
bad('name: x\ntitle: X\nlanes: yes-please', /„lanes“ ist true oder false/, 3); // i18n-ok: German message
bad('name: x\ntitle: X\nlanes: true\nlayout: radial', /„lanes“ geht nur/, 4); // i18n-ok: German message
// rank: start and end of a flow, also through an alias
assert.equal(st.def.style({}).rank!(st.m.nodes.get('Start')!), 'first');
assert.equal(example('flow').def.style({}).rank!(parseGraph('X [ende]', example('flow').def.dialect).nodes.get('X')!), 'last');
bad('name: x\ntitle: X\ntags:\n  a:\n    rank: middle', /„rank“ ist first oder last/, 5); // i18n-ok: German message

// icons of the examples: own diagram icons or app icons (Lucide), no emojis
const APP_ICONS = ['chart', 'workflow', 'columns', 'panel-top'];
for (const f of exampleFiles) {
  const icon = /^icon:\s*(.+)$/m.exec(fs.readFileSync(`src/plugins/examples/${f}`, 'utf8'))?.[1].trim();
  assert.ok(icon && (icon in DIAGRAM_ICONS || APP_ICONS.includes(icon)), `${f}: icon "${icon}" is no app icon`);
}
// own icons: only strokes in currentColor, no fixed colors
for (const [k, svg] of Object.entries(DIAGRAM_ICONS)) assert.ok(!/#[0-9a-f]{3}|rgb|stroke-width/i.test(svg), k);

// texts per language: plain text for all languages, objects per language, fallback to English, then the first
assert.equal(pickText('X', 'de'), 'X');
assert.equal(pickText({ en: 'E', de: 'D' }, 'de'), 'D');
assert.equal(pickText({ en: 'E', de: 'D' }, 'fr'), 'E');
assert.equal(pickText({ de: 'D' }, 'en'), 'D');
const bilingual = 'name: x\ntitle: { en: Flow, de: Ablauf }\ndescription:\n  en: Steps\n  de: Schritte\n'
  + 'tags:\n  external:\n    aliases: { de: extern }\n    label: { en: External, de: Extern }\n'
  + 'arrows:\n  "->": { label: { en: calls, de: ruft } }\n'
  + 'syntax:\n  - { code: "A", text: { en: one, de: zwei } }\n'
  + 'template:\n  en: |\n    A -> B [external]\n  de: |\n    A -> B [extern]\n';
const sEn = parseSpec(bilingual, 'en'), sDe = parseSpec(bilingual, 'de');
assert.deepEqual([sEn.title, sEn.description, sEn.tags!.external.label, sEn.arrows!['->'].label, sEn.syntax![0].text], ['Flow', 'Steps', 'External', 'calls', 'one']);
assert.deepEqual([sDe.title, sDe.description, sDe.tags!.external.label, sDe.arrows!['->'].label, sDe.syntax![0].text], ['Ablauf', 'Schritte', 'Extern', 'ruft', 'zwei']);
// the example follows the document language, not the UI language
assert.equal(exampleFor(sEn, 'de'), 'A -> B [extern]\n');
assert.equal(graphTemplate(sDe, 'en'), '<x>\n  A -> B [external]\n</x>');
setDocLang('en');
assert.ok(buildGraphPlugin(sDe).template.includes('[external]'));
setDocLang('de');
assert.ok(buildGraphPlugin(sEn).template.includes('[extern]'));
bad('name: x\ntitle: { en: [1] }', /„title“ muss Text sein oder ein Text je Sprache/, 2); // i18n-ok: German message
// aliases of kinds: written form per language, any form (and case) is the same kind
assert.equal(kindTag(sEn, 'external', 'de'), 'extern');
assert.equal(kindTag(sEn, 'external', 'en'), 'external');
assert.equal(kindOf(sEn, 'EXTERN'), 'external');
assert.equal(kindOf(sEn, 'other'), undefined);
const xdef = buildGraphPlugin(sEn);
assert.deepEqual(parseGraph('A [Extern] -> B [external]', xdef.dialect).nodes.get('A')!.tags, ['external']);
assert.deepEqual(parseSpec('name: x\ntitle: X\ntags:\n  a:\n    aliases: [b, c]', 'en').tags!.a.aliases, { '*': ['b', 'c'] });
bad('name: x\ntitle: X\ntags:\n  a: { aliases: [b] }\n  b: {}', /schon für die Art „a“ vergeben/, 5); // i18n-ok: German message
bad('name: x\ntitle: X\ntags:\n  a:\n    aliases: { de: "b c" }', /Alias „b c“/, 5);
// building blocks and customizations accept texts per language too
const blk = parseBlockSpec('name: b\nkind: baustein\ntitle: { en: Light, de: Ampel }\nattributes:\n  s: { label: { en: State, de: Zustand }, help: { en: h, de: H } }\nhtml: "{{s}}"\ntemplate: { en: "<b s=1></b>", de: "<b s=2></b>" }', 'en');
assert.deepEqual([blk.title, blk.attributes!.s!.label, blk.attributes!.s!.help], ['Light', 'State', 'h']);
assert.equal(buildBlockPlugin(blk).template, '<b s=2></b>');   // document language is de here
const ext2 = parseExtendSpec('extends: board\ntitle: { en: Overview, de: Lagebild }\ntemplate: { en: "<board>en</board>", de: "<board>de</board>" }', () => true, 'en');
assert.equal(ext2.title, 'Overview');
assert.equal(extendPlugin(base, ext2).template, '<board>de</board>');
// English error messages
setLocale('en');
bad('name: x\ntitle: X\nlayout: circle', /"layout" must be/, 3);
setLocale('de');

// copies of descriptions in the example docs (plain German texts, German kind keys without aliases) keep working
const specCopies = ['fixtures', '../examples/de/beispiel-doku']
  .filter((d) => fs.existsSync(d))
  .flatMap((d) => (fs.readdirSync(d, { recursive: true }) as string[]).filter((f) => f.endsWith('.plugin.yaml') && f.replace(/\\/g, '/').includes('components/')).map((f) => `${d}/${f}`));
assert.ok(specCopies.length > 50, `found ${specCopies.length} copies`);
const BEHAVIORS = ['board', 'columns', 'sequence', 'pipeline', 'bars', 'timeline', 'gantt', 'git-graph', 'story-map', 'kanban', 'journey', 'matrix', 'risk-matrix', 'decisions', 'page-list'];
for (const f of specCopies) {
  const text = fs.readFileSync(f, 'utf8');
  const kind = specKind(text);
  if (kind === 'extends') { parseExtendSpec(text, (n) => BEHAVIORS.includes(n)); continue; }
  if (kind === 'block') { buildBlockPlugin(parseBlockSpec(text)); continue; }
  const def = buildGraphPlugin(parseSpec(text));
  // plain texts are the same in every UI language (the English handbook has texts per language)
  if (typeof YAML.parse(text).title === 'string') assert.equal(parseSpec(text, 'en').title, def.title, f);
  // every kind key is still a kind under its own name, with its CSS class, and the example parses
  for (const k of Object.keys(def.spec.tags ?? {})) {
    assert.equal(def.dialect.tagAliases![k.toLowerCase()], k, `${f}: ${k}`);
    assert.equal(parseGraph(`X [${k}]`, def.dialect).nodes.get('X')!.tags[0], k, `${f}: ${k}`);
  }
  assert.deepEqual(parseGraph(def.template, def.dialect).errors, [], f);
}
const handbookC4 = buildGraphPlugin(parseSpec(fs.readFileSync('fixtures/handbuch/components/architektur/c4-context.plugin.yaml', 'utf8')));
assert.ok(handbookC4.tagOptions.some((o) => o.tag === 'extern'));
assert.deepEqual(parseGraph('Shop -> Pay [extern]', handbookC4.dialect).nodes.get('Pay')!.tags, ['extern']);
assert.ok(handbookC4.css!.includes('.t-extern{'));

console.log('spec tests passed');
