// Graph base: shorthand parser (plugins/graph/model.ts) and minimal text edits (edit.ts).
import assert from 'node:assert/strict';
import { parseGraph, teamsOf } from '../src/plugins/graph/model';
import * as G from '../src/plugins/graph/edit';
import { segment, findParts } from '../src/core/scan';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

// error texts below are checked in German
setLocale('de');

const c4 = { arrows: ['->', '-->'] };
const cls = { arrows: ['<|--', '*--', 'o--', '..>', '-->', '->'], members: true };

const raw = `
  Kundin [person]: kauft
  Lumora:
    Web-Shop: Katalog
    Web-Shop -> Bestellservice: legt an
  Kundin -> Web-Shop: bestellt
  Web-Shop -> Zahlung [extern]: autorisieren

  <part for="Zahlung">
    <b>PayFlux</b>
  </part>
`;
const m = parseGraph(raw, c4);
assert.deepEqual([...m.nodes.keys()].sort(), ['Bestellservice', 'Kundin', 'Web-Shop', 'Zahlung']);
assert.equal(m.nodes.get('Web-Shop')!.group, 'Lumora');
assert.deepEqual(m.nodes.get('Zahlung')!.tags, ['extern']);
assert.equal(m.edges.length, 3);
assert.equal(m.parts.length, 1);

// round trip: no change → identical text
assert.equal(G.setNode(raw, c4, 'Kundin', {}), raw);

// add a connection: exactly one more line, before the part
const r2 = G.addEdge(raw, c4, 'Kundin', 'Zahlung');
assert.equal(r2.split('\n').length, raw.split('\n').length + 1);
assert.ok(r2.indexOf('Kundin -> Zahlung') < r2.indexOf('<part'));

// rename including the part
const r3 = G.renameNode(raw, c4, 'Zahlung', 'PayFlux');
assert.ok(r3.includes('Web-Shop -> PayFlux [extern]: autorisieren'));
assert.ok(r3.includes('<part for="PayFlux">'));
assert.ok(!r3.includes('Zahlung'));

// description for an implicit element → new declaration line
const r4 = G.setNode(raw, c4, 'Bestellservice', { desc: 'Bestellungen' });
assert.ok(r4.includes('    Bestellservice: Bestellungen'), r4);
assert.equal(parseGraph(r4, c4).nodes.get('Bestellservice')!.group, 'Lumora');

// deleting removes connections, declaration and part
const r5 = G.deleteNode(raw, c4, 'Zahlung');
assert.ok(!r5.includes('Zahlung') && !r5.includes('<part'), r5);

// new element in a group
const r6 = G.addNode(raw, c4, 'Lager', 'Lumora');
assert.equal(parseGraph(r6, c4).nodes.get('Lager')!.group, 'Lumora');

// change a connection
const e = m.edges.find((x) => x.to === 'Web-Shop')!;
const r7 = G.setEdge(raw, c4, e.line, { label: 'buys now', arrow: '-->' });
assert.ok(r7.includes('  Kundin --> Web-Shop: buys now'), r7);
// hang an end onto another element (dragging the end in the graph editor)
assert.ok(G.setEdge(raw, c4, e.line, { to: 'Zahlung' }).includes('  Kundin -> Zahlung: bestellt'));

// classes including an enum without +/-
const craw = `
  Bestellung:
    +nummer: string
  Status [enum]:
    NEU
    BEZAHLT
  Bestellung ..> Status
`;
const cm = parseGraph(craw, cls);
assert.deepEqual(cm.nodes.get('Status')!.members, ['NEU', 'BEZAHLT']);
assert.equal(cm.groups.size, 0);
const c2 = G.setMembers(craw, cls, 'Bestellung', ['+nummer: string', '+summe(): Geld']);
assert.deepEqual(parseGraph(c2, cls).nodes.get('Bestellung')!.members, ['+nummer: string', '+summe(): Geld']);

// texts at the ends (multiplicities) in quotes beside the arrow; edits and renaming keep them
const uml = { ...cls, arrows: [...cls.arrows, '--'] };
const mraw = '  Bestellung [x] "1" *-- "1..*" Position: enthält\n  Kunde -- "*" Bestellung\n';
const me = parseGraph(mraw, uml).edges;
assert.deepEqual(me.map((x) => [x.from, x.to, x.arrow, x.ends]), [['Bestellung', 'Position', '*--', ['1', '1..*']], ['Kunde', 'Bestellung', '--', ['', '*']]]);
assert.equal(parseGraph('  A -> B\n', uml).edges[0].ends, undefined);
assert.match(G.setEdge(mraw, uml, 0, { label: 'hat' }), /Bestellung \[x\] "1" \*-- "1\.\.\*" Position: hat/);
assert.match(G.renameNode(mraw, uml, 'Bestellung', 'Auftrag'), /Kunde -- "\*" Auftrag/);
assert.match(G.setNode(mraw, uml, 'Bestellung', { tags: [] }), /^ {2}Bestellung "1" \*-- "1\.\.\*" Position/m);

// create a new part
const p1 = G.setPart(raw, { forName: 'Kundin' }, '<i>x</i>');
assert.equal(findParts(p1).length, 2);
assert.equal(parseGraph(p1, c4).edges.length, 3);

// segmentation
const doc = `# Titel\n\nText\n\n<c4-context>\n  A -> B\n\n  C -> D\n</c4-context>\n\n<div>\n  <kpi value="1"></kpi>\n\n  more div\n</div>\n\n\`\`\`\n<flow>do not detect</flow>\n\`\`\`\n<style>\n.x{}\n</style>\n`;
const segs = segment(doc, (n) => ['c4-context', 'kpi', 'flow'].includes(n));
assert.deepEqual(segs.map((s) => s.kind), ['md', 'plugin', 'md', 'html', 'md', 'style']);
// keys: the same name as separate elements
const kraw = `
  k1 = Kundin [actor]
  k2 = Kundin [actor]: Zweite
  $k1 -> Retoure anmelden [command]
  $k2 --> Retourenstatus
  Kundin -> Shop
  Kundin -> Lager
`;
const km = parseGraph(kraw, c4);
assert.equal(km.errors.length, 0);
assert.equal(km.nodes.get('$k1')!.label, 'Kundin');
assert.deepEqual(km.nodes.get('$k1')!.tags, ['actor']);
assert.equal(km.nodes.get('$k2')!.desc, 'Zweite');
assert.equal(km.nodes.get('Kundin')!.label, 'Kundin');      // without a key: same name = one element
assert.equal([...km.nodes.values()].filter((n) => n.label === 'Kundin').length, 3);
assert.equal(km.edges.filter((e) => e.from === 'Kundin').length, 2);
// renaming only changes the displayed name
const k2 = G.renameNode(kraw, c4, '$k1', 'Kunde');
assert.match(k2, /k1 = Kunde \[actor\]/);
assert.match(k2, /\$k1 -> Retoure anmelden/);
// tags/description at elements with a key
const k3 = G.setNode(kraw, c4, '$k2', { desc: 'neu' });
assert.match(k3, /k2 = Kundin \[actor\]: neu/);
// duplicate: copy and paste into the same diagram
const dup = (raw: string, ids: string[], group?: string) => G.pasteLines(raw, c4, G.copyLines(raw, c4, ids), group);
const d1 = dup(kraw, ['Kundin']);
assert.equal(d1.ids.get('Kundin'), '$kundin');
assert.equal(parseGraph(d1.raw, c4).nodes.get('$kundin')!.label, 'Kundin');
const d2 = dup(d1.raw, ['$k1']);
assert.equal(d2.ids.get('$k1'), '$kundin2');
// several elements with the connections between them (not the ones to the rest); pasting again gives new keys
const cp = G.copyLines('  A [db]: Daten\n  B\n  C\n  A -> B: liest\n  B -> C\n', c4, ['A', 'B']);
assert.equal(cp, 'A [db]: Daten\nB\nA -> B: liest');
const pa = G.pasteLines('  A\n  B\n', c4, cp);
assert.deepEqual([...pa.ids.values()], ['$a', '$b']);
assert.equal(pa.raw, '  A\n  B\n  a = A [db]: Daten\n  b = B\n  $a -> $b: liest\n');
assert.deepEqual([...G.pasteLines(pa.raw, c4, cp).ids.values()], ['$a2', '$b2']);
// into another diagram: free names stay; plain text becomes elements; into a group
assert.equal(G.pasteLines('  X\n', c4, cp).raw, '  X\n  A [db]: Daten\n  B\n  A -> B: liest\n');
assert.equal(G.pasteLines('  X\n', c4, 'Notiz').raw, '  X\n  Notiz\n');
assert.equal(G.pasteLines('  X\n', c4, '').raw, '  X\n');
assert.equal(dup('G:\n  A\nB\n', ['A'], 'G').raw, 'G:\n  A\n  a = A\nB\n');
// errors: reference without definition, duplicate definition
assert.match(parseGraph('$x -> A', c4).errors[0].message, /\$x ist nicht definiert/); // i18n-ok: German message
assert.match(parseGraph('a = A\na = B', c4).errors[0].message, /weiter oben schon definiert/); // i18n-ok: German message
// unknown arrow: an error with line, allowed arrows and the closest one, instead of an element named after the line
const ua = parseGraph('A -> B\nA -- B: text', c4);
assert.deepEqual(ua.errors.map((e) => e.line), [1]);
assert.equal(ua.errors[0].message, 'Unbekannter Pfeil -- – meintest du ->? Erlaubt sind: ->, -->'); // i18n-ok: German message
assert.deepEqual([...ua.nodes.keys()], ['A', 'B']);
assert.equal(parseGraph('A\nB\nB --|> A', cls).errors[0].message, 'Unbekannter Pfeil --|> – meintest du -->? Erlaubt sind: <|--, *--, o--, ..>, -->, ->'); // i18n-ok: German message
assert.equal(parseGraph('k = A -- B', c4).errors.length, 1);
// no false alarm: hyphens in names, a single hyphen or dash between words, dashes in the description, members, an ellipsis
for (const ok of ['E-Mail -> Check-in', 'Frontend - Backend', 'Bestellung – Zahlung', 'Shop: Katalog -- Suche und Warenkorb', 'Order:\n  +total -- netto: decimal', 'A -> B: x -- y', 'Warten ... weiter']) {
  assert.deepEqual(parseGraph(ok, ok.includes('+') ? cls : c4).errors, [], ok);
}
// deleting removes definition and connections
const k4 = G.deleteNode(kraw, c4, '$k1');
assert.ok(!k4.includes('k1'));

// the same errors in English
setLocale('en');
assert.match(parseGraph('$x -> A', c4).errors[0].message, /\$x is not defined/);
assert.match(parseGraph('a = A\na = B', c4).errors[0].message, /already defined further up/);
assert.equal(parseGraph('A -- B', c4).errors[0].message, 'Unknown arrow -- – did you mean ->? Allowed are: ->, -->');
setLocale('de');

// kinds with aliases: every form (any case) is read as the canonical kind; edits keep the written form
const ext = { arrows: ['->'], tagAliases: { external: 'external', extern: 'external', db: 'db' }, spellTag: (k: string) => (k === 'external' ? 'extern' : k) };
const araw = `
  Shop -> Payment [Extern]
  Store [db]
  Mail [external]
`;
const am = parseGraph(araw, ext);
assert.deepEqual(am.nodes.get('Payment')!.tags, ['external']);
assert.deepEqual(am.nodes.get('Mail')!.tags, ['external']);
assert.equal(am.tagForms!.get('external'), 'Extern');
// the element keeps its own form, a new kind takes the form used in the diagram
assert.match(G.setNode(araw, ext, 'Payment', { desc: 'cards' }), /Payment \[Extern\]: cards/);
assert.match(G.setNode(araw, ext, 'Mail', { desc: 'x' }), /Mail \[external\]: x/);
assert.match(G.setNode(araw, ext, 'Store', { tags: ['db', 'external'] }), /Store \[db, Extern\]/);
// a kind the diagram does not use yet: the dialect's form (document language)
assert.match(G.setNode('  A -> B\n', ext, 'A', { tags: ['external'] }), /A \[extern\]/);
// without aliases in the dialect, tags stay as written
assert.deepEqual(parseGraph('X [Extern]', c4).nodes.get('X')!.tags, ['Extern']);
void setDocLang;

// Linked names "[Name](target)": the name stays the key, connections use it without the link, edits keep the link
{
  const lraw = `
  [Bestell-API](Bestell-API.md) [api]: .NET 8
  pay = [Zahlung](https://pay.example/docs#a:b): extern
  [Lumora](Lumora.md):
    Web-Shop
  Web-Shop -> Bestell-API: REST
  Bestell-API -> $pay
  [Lager](Lager/kontext.viz) -> Web-Shop
`;
  const lm = parseGraph(lraw, c4);
  assert.deepEqual(lm.errors, []);
  assert.equal(lm.nodes.get('Bestell-API')!.link, 'Bestell-API.md');
  assert.deepEqual(lm.nodes.get('Bestell-API')!.tags, ['api']);
  assert.equal(lm.nodes.get('Bestell-API')!.desc, '.NET 8');
  // a ":" in the target does not end the name
  assert.equal(lm.nodes.get('$pay')!.label, 'Zahlung');
  assert.equal(lm.nodes.get('$pay')!.link, 'https://pay.example/docs#a:b');
  assert.equal(lm.nodes.get('$pay')!.desc, 'extern');
  assert.equal(lm.groups.get('Lumora')!.link, 'Lumora.md');
  assert.equal(lm.nodes.get('Web-Shop')!.group, 'Lumora');
  assert.equal(lm.nodes.get('Lager')!.link, 'Lager/kontext.viz');
  assert.equal(lm.edges.length, 3);

  // editing keeps the link
  assert.match(G.setNode(lraw, c4, 'Bestell-API', { desc: 'Java' }), /^ {2}\[Bestell-API\]\(Bestell-API\.md\) \[api\]: Java$/m);
  assert.match(G.setLabel(lraw, c4, '$pay', 'PayFlux'), /^ {2}pay = \[PayFlux\]\(https:\/\/pay\.example\/docs#a:b\): extern$/m);
  const ren = G.renameNode(lraw, c4, 'Bestell-API', 'Order-API');
  assert.match(ren, /^ {2}\[Order-API\]\(Bestell-API\.md\) \[api\]: \.NET 8$/m);
  assert.match(ren, /Web-Shop -> Order-API: REST/);
  assert.match(G.renameNode(lraw, c4, 'Lager', 'Depot'), /\[Depot\]\(Lager\/kontext\.viz\) -> Web-Shop/);
  assert.match(dup(lraw, ['Bestell-API']).raw, /bestell-api = \[Bestell-API\]\(Bestell-API\.md\) \[api\]: \.NET 8/);
  // without a link the text stays as before
  assert.equal(parseGraph('  A [x]: b', c4).nodes.get('A')!.link, undefined);
}

// Teams: a tag with @, at a group for everything inside; "[@Team](page)" names the page and draws no element
{
  const traw = `
  [@Shop](Teams/Shop.md)
  Shop [@Shop]:
    Web [web]
    Kern:
      API [db, @Core, @Data]: .NET
      Job
  Lager [@Lager]
  @Frei
  Web -> Lager
`;
  const tm = parseGraph(traw, c4);
  assert.deepEqual(tm.errors, []);
  assert.deepEqual([...tm.nodes.keys()], ['Web', 'API', 'Job', 'Lager', '@Frei'], 'the line of the team is no element, "@Frei" without a link is one');
  assert.deepEqual([...tm.teams], [['@Shop', { line: 1, link: 'Teams/Shop.md' }]]);
  const of = (id: string) => teamsOf(tm, tm.nodes.get(id)!);
  assert.deepEqual([of('Web'), of('Job'), of('API'), of('Lager'), of('@Frei')], [['@Shop'], ['@Shop'], ['@Core', '@Data'], ['@Lager'], []], 'own team first, else the nearest group with one');

  // editing: one line changes, the team stays with the element
  assert.match(G.setNode(traw, c4, 'API', { desc: 'Java' }), /^ {6}API \[db, @Core, @Data\]: Java$/m);
  assert.match(G.setNode(traw, c4, 'API', { link: 'API.md' }), /^ {6}\[API\]\(API\.md\) \[db, @Core, @Data\]: \.NET$/m);
  assert.equal(G.setNode('  [A](a.md): x\n', c4, 'A', { link: '' }), '  A: x\n');
  assert.equal(G.setNode('  [A](a.md) -> B\n', c4, 'A', { link: 'b.md' }), '  [A](b.md)\n  A -> B\n');
  assert.equal(G.setGroup(traw, c4, 'Shop', { tags: ['@Neu'], link: 'S.md' }), traw.replace('Shop [@Shop]:', '[Shop](S.md) [@Neu]:'));
  assert.equal(G.setGroup(traw, c4, 'Shop', { tags: [] }), traw.replace('Shop [@Shop]:', 'Shop:'));
  assert.equal(G.setTeamPage(traw, c4, '@Shop', 'X.md'), traw.replace('Teams/Shop.md', 'X.md'));
  assert.equal(G.setTeamPage(traw, c4, '@Shop', ''), traw.replace('  [@Shop](Teams/Shop.md)\n', ''));
  assert.equal(G.setTeamPage('  A [@X]\n', c4, '@X', 'X.md'), '  A [@X]\n  [@X](X.md)\n');
}

console.log('graph tests passed');
