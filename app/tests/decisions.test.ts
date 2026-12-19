// Decisions and templates (docs/23-entscheidungen.md): front matter, links in it, templates, <page-list>,
// properties bar, backlinks, check rules, dyadox new / adr import / check --fix, drift with status.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { frontmatterRange, bodyStart, readFrontmatter, setFrontmatterValue, frontmatterEdit, removeFrontmatterKey, frontmatterRemoveEdit, frontmatterLinks, keyLines } from '../src/core/frontmatter';
import { linksIn, relinkText, mover, checkLinks } from '../src/core/linkCheck';
import { parseTemplate, instantiate, nextNumber, leadingNumber, fillPlaceholders, leftoverPlaceholders, readTemplates } from '../src/core/templates';
import { statusLook, isClosedStatus, supersededWord, statusClass, statusChoices, canonicalStatus, statusColor } from '../src/core/status';
import { buildPageList, pageListHtml, bodyFallback, fromDirs, parseWhere } from '../src/plugins/pageList/model';
import { propertiesHtml, statusBandHtml, pageLabel, pageName, backlinksMarkdown, keyLabel, pageWidth } from '../src/core/properties';
import { initDocs } from '../server/init';
import { buildBacklinks, supersededBy, countPages } from '../src/core/backlinkIndex';
import { runCheck } from '../server/check';
import { runNew, fixSupersedes, planAdrImport } from '../server/newPage';
import { templateSection, generateSection } from '../server/agentDocs';
import { runDrift } from '../server/drift';
import { loadTypes } from '../server/checkComponents';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

// The fixtures and expected texts below are German
setLocale('de');
setDocLang('de');

// ---------------------------------------------------------------------------------------------
// Front matter

const page = `---
status: angenommen # gilt seit November
date: 2026-11-20
supersedes: [0001-kafka.md, "0002 alt.md"]
also:
  - ../X.md
  - kein-link
covers: src/**/*.md
---
# 3. Pulsar

Siehe [Kafka](0001-kafka.md).
`;
{
  const r = frontmatterRange(page)!;
  assert.equal(page.slice(r.to, r.to + 11), '# 3. Pulsar');
  assert.equal(frontmatterRange('# ohne'), null);
  assert.equal(frontmatterRange('---\n---\n# leer')!.bodyTo, 4);
  // A page opens below the header, on the first line of text
  assert.equal(bodyStart('---\nstatus: offen\n---\n\n# Titel'), 23);
  assert.equal(bodyStart('---\r\na: 1\r\n---\r\n\r\n# T'), 18);
  assert.equal(bodyStart('# ohne'), 0);
  assert.equal(bodyStart('\n\n# Titel'), 2);
  assert.equal(bodyStart('---\na: 1\n---\n'), 13);
  assert.equal(bodyStart(''), 0);
  const fm = readFrontmatter(page).data;
  assert.equal(fm.status, 'angenommen');
  assert.equal(fm.date, '2026-11-20', 'date stays text');
  assert.deepEqual(fm.supersedes, ['0001-kafka.md', '0002 alt.md']);
  assert.ok(readFrontmatter('---\na: [\n---\n').error, 'broken YAML is reported, not thrown');
  assert.deepEqual(keyLines(page).map((k) => k.key), ['status', 'date', 'supersedes', 'also', 'covers']);

  // Only that one line changes, the comment stays
  const changed = setFrontmatterValue(page, 'status', 'abgelöst');
  assert.ok(changed.includes('status: abgelöst # gilt seit November\n'));
  assert.equal(changed.replace('abgelöst', 'angenommen'), page);
  assert.ok(setFrontmatterValue(page, 'owner', 'Team A').includes('covers: src/**/*.md\nowner: Team A\n---'));
  assert.equal(setFrontmatterValue('# x\n', 'status', 'neu'), '---\nstatus: neu\n---\n\n# x\n');
  assert.equal(setFrontmatterValue(page, 'deciders', ['Team A', 'Team B']).includes('deciders: [Team A, Team B]'), true);
  assert.equal(setFrontmatterValue('---\na: 1\n---\n', 'b', 'true'), '---\na: 1\nb: "true"\n---\n', 'ambiguous values in quotes');
  const e = frontmatterEdit(page, 'status', 'x');
  assert.equal(page.slice(e.from, e.to), 'status: angenommen # gilt seit November');
  // Editing a value in the properties bar: only that key's lines change, the rest stays byte for byte
  const only = (text: string, key: string, line: string) => {
    const k = keyLines(page).find((l) => l.key === key)!;
    assert.equal(text, page.slice(0, k.from) + line + page.slice(k.to));
  };
  only(setFrontmatterValue(page, 'date', '2026-12-08'), 'date', 'date: 2026-12-08');
  only(setFrontmatterValue(page, 'also', ['../Y.md', 'Team A']), 'also', 'also: [../Y.md, Team A]');
  assert.equal(removeFrontmatterKey(page, 'date'), page.replace('date: 2026-11-20\n', ''), 'an emptied value removes its line');
  assert.ok(!removeFrontmatterKey(page, 'also').includes('kein-link'));
  assert.equal(removeFrontmatterKey('---\ntemplate:\n  title: X\n---\n# A\n', 'template'), '# A\n');

  // Page width (`width:`): read with German forms, set and remove; an empty front matter goes away entirely
  assert.equal(pageWidth(readFrontmatter('---\nwidth: full\n---\n').data), 'full');
  assert.equal(pageWidth(readFrontmatter('---\nwidth: Breit\n---\n').data), 'wide');
  assert.equal(pageWidth(readFrontmatter('---\nwidth: huge\n---\n').data), undefined);
  assert.equal(pageWidth({}), undefined);
  const plain = '# A\n\nText\n';
  const wide = setFrontmatterValue(plain, 'width', 'wide');
  assert.equal(wide, '---\nwidth: wide\n---\n\n# A\n\nText\n');
  assert.equal(removeFrontmatterKey(wide, 'width'), plain);
  assert.equal(removeFrontmatterKey(setFrontmatterValue(page, 'width', 'full'), 'width'), page);
  assert.deepEqual(frontmatterRemoveEdit(page, 'width'), null);
  assert.ok(!propertiesHtml('A.md', '---\nwidth: full\nowner: X\n---\n', { titleOf: () => undefined }).includes('width'), 'width is not shown in the bar');

  // Paths in the front matter: single, flow list, block list; covers is not a link
  assert.deepEqual(frontmatterLinks(page).map((l) => [l.key, l.raw, page.slice(l.start, l.end)]),
    [['supersedes', '0001-kafka.md', '0001-kafka.md'], ['supersedes', '0002 alt.md', '0002 alt.md'], ['also', '../X.md', '../X.md']]);
}

// Links in the front matter: link check and renaming
{
  const file = 'A/E/0003-pulsar.md';
  const links = linksIn(file, page);
  assert.deepEqual(links.filter((l) => l.kind === 'frontmatter').map((l) => l.target), ['A/E/0001-kafka.md', 'A/E/0002 alt.md', 'A/X.md']);
  assert.equal(links.filter((l) => !l.kind).length, 1, 'link in the text stays a normal link');
  // Renaming: path in the front matter without percent encoding, in the text as before
  const moved = relinkText(file, file, page, mover([{ from: 'A/E/0002 alt.md', to: 'A/E/0002 sehr alt.md' }, { from: 'A/E/0001-kafka.md', to: 'A/E/0001-kafka-cluster.md' }]));
  assert.ok(moved.includes('supersedes: [0001-kafka-cluster.md, "0002 sehr alt.md"]'), moved);
  assert.ok(moved.includes('[Kafka](0001-kafka-cluster.md)'));
  const issues = checkLinks([file, 'A/E/0001-kafka.md', 'A/X.md'], new Map([[file, page]]));
  assert.deepEqual(issues.map((i) => [i.code, i.line]), [['frontmatter-link', 4]]);
}

// ---------------------------------------------------------------------------------------------
// Templates

const tplText = `---
template:
  title: Entscheidung (ADR)
  description: Architekturentscheidung
  folder: Architektur/Entscheidungen
  name: "{{nummer}}-{{titel|slug}}"
  digits: 4
status: vorgeschlagen
date: "{{datum}}"
deciders: ["{{autor}}"]
---
# {{nummer|zahl}}. {{titel}}

Text mit {{unbekannt}}.
`;
{
  const t = parseTemplate('templates/entscheidung.md', tplText)!;
  assert.equal(t.name, 'entscheidung');
  assert.equal(t.title, 'Entscheidung (ADR)');
  assert.equal(t.folder, 'Architektur/Entscheidungen');
  assert.equal(t.numbered, true);
  assert.equal(t.digits, 4);
  assert.ok(!t.body.includes('template:'));
  assert.equal(parseTemplate('templates/x.md', '# ohne Kopf'), null);

  assert.equal(leadingNumber('E/0007-pulsar.md'), 7);
  assert.equal(leadingNumber('E/ADR-7.md'), null);
  assert.equal(leadingNumber('E/2026-12-03-planung.md'), 2026);
  assert.equal(nextNumber(['E/0001-a.md', 'E/0004-b.md', 'E/README.md']), 5, 'gaps stay');
  assert.equal(nextNumber([]), 1);
  assert.equal(fillPlaceholders('{{ titel | slug }}/{{nummer|zahl}}/{{titel|gross}}', { title: 'Größe & Gewicht', number: 7, date: 'x', digits: 4 }), 'größe-gewicht/7/GRÖSSE & GEWICHT');
  // English canonical placeholders and filters; German aliases mixed in; case-insensitive
  assert.equal(fillPlaceholders('{{ title | slug }}/{{number|number}}/{{number}}/{{title|upper}}/{{date}}/{{author|lower}}', { title: 'Size & Weight', number: 7, date: '2026-12-03', author: 'Ada', digits: 4 }), 'size-weight/7/0007/SIZE & WEIGHT/2026-12-03/ada');
  assert.equal(fillPlaceholders('{{Titel|klein}} {{datum}} {{autor}} {{TITLE}}', { title: 'X', date: 'd', author: 'A' }), 'x d A X');

  const files = ['Architektur/Entscheidungen/0001-a.md', 'Architektur/Entscheidungen/0002-b.md', 'Anderes/0009-c.md'];
  const p = instantiate(t, { title: 'Pulsar statt Kafka', files, date: '2026-12-03', author: 'Ada' });
  assert.equal(p.path, 'Architektur/Entscheidungen/0003-pulsar-statt-kafka.md');
  assert.equal(p.number, 3);
  assert.ok(p.text.startsWith('---\nstatus: vorgeschlagen\ndate: 2026-12-03\ndeciders: ["Ada"]\n---\n# 3. Pulsar statt Kafka\n'), p.text);
  assert.ok(p.text.includes('{{unbekannt}}'), 'unknown placeholders stay');
  // Other folder: its own number sequence; a free name if it is already taken
  assert.equal(instantiate(t, { title: 'X', folder: 'Anderes', files, date: 'd' }).path, 'Anderes/0010-x.md');
  const noNum = parseTemplate('templates/b.md', '---\ntemplate:\n  folder: B\n---\n# {{titel}}\n')!;
  assert.equal(instantiate(noNum, { title: 'Planung', files: ['B/Planung.md'] }).path, 'B/Planung 2.md');

  assert.deepEqual(leftoverPlaceholders('a {{titel}} b {{xyz}} {{ nummer|zahl }}').map((x) => x.text), ['{{titel}}', '{{ nummer|zahl }}']);
  assert.deepEqual(leftoverPlaceholders('{{title}} {{number|number}} {{date}} {{author}} {{datum}}').map((x) => x.name), ['title', 'number', 'date', 'author', 'date']);
  // English template: numbered by {{number}}
  const en = parseTemplate('templates/decision.md', '---\ntemplate:\n  folder: Decisions\n  name: "{{number}}-{{title|slug}}"\nstatus: proposed\ndate: "{{date}}"\n---\n# {{number|number}}. {{title}}\n')!;
  assert.equal(en.numbered, true);
  assert.equal(en.digits, 4);
  const pe = instantiate(en, { title: 'Use Pulsar', files: ['Decisions/0002-a.md'], date: '2026-12-03' });
  assert.equal(pe.path, 'Decisions/0003-use-pulsar.md');
  assert.equal(pe.number, 3);
  assert.equal(pe.text, '---\nstatus: proposed\ndate: 2026-12-03\n---\n# 3. Use Pulsar\n');
  assert.equal(parseTemplate('templates/x.md', '---\ntemplate: {}\n---\n')!.pattern, '{{title}}');
  assert.deepEqual(readTemplates([['templates/entscheidung.md', tplText], ['Seite.md', tplText], ['templates/leer.md', '# leer']]).map((x) => x.name), ['entscheidung']);
}

// ---------------------------------------------------------------------------------------------
// Status

assert.equal(statusLook('Angenommen'), 'active');
assert.equal(statusLook('Superseded by [3. X](0003-x.md)'), 'closed');
assert.equal(statusLook('wartet'), 'other');
assert.ok(isClosedStatus('abgelehnt') && isClosedStatus('deprecated') && !isClosedStatus('vorgeschlagen') && !isClosedStatus(''));
assert.equal(supersededWord('accepted'), 'superseded');
assert.equal(supersededWord('angenommen'), 'abgelöst');
assert.equal(supersededWord(undefined), 'abgelöst');   // document language German (set above)
assert.equal(supersededWord('wartet'), 'abgelöst');
assert.equal(supersededWord('closed'), 'superseded', 'the language of the current status wins');
assert.equal(supersededWord(undefined, 'en'), 'superseded');
assert.equal(statusClass('Angenommen'), 'sd-status s-active s-angenommen s-accepted');
assert.equal(statusClass('accepted'), 'sd-status s-active s-accepted');
assert.equal(statusClass('wartet'), 'sd-status s-other s-wartet');
assert.equal(statusColor('Abgelöst'), 'var(--doc-warning)');
// English canonical forms and German aliases
assert.equal(statusLook('proposed'), 'open');
assert.equal(statusLook('Akzeptiert'), 'active');
assert.equal(statusLook('abgeloest'), 'closed');
assert.ok(isClosedStatus('superseded') && isClosedStatus('Abgelöst durch 4') && isClosedStatus('veraltet'));
assert.equal(canonicalStatus('Vorgeschlagen'), 'proposed');
assert.deepEqual(statusChoices('vorgeschlagen'), ['vorgeschlagen', 'angenommen', 'abgelehnt', 'veraltet', 'abgelöst']);
assert.deepEqual(statusChoices('proposed'), ['proposed', 'accepted', 'rejected', 'deprecated', 'superseded']);
assert.deepEqual(statusChoices('wartet', 'en'), ['proposed', 'accepted', 'rejected', 'deprecated', 'superseded']);
setDocLang('en');
assert.equal(supersededWord(undefined), 'superseded', 'without a status: the document language');
assert.equal(supersededWord('angenommen'), 'abgelöst', 'the form the page already uses');
setDocLang('de');

// ---------------------------------------------------------------------------------------------
// Page list

const adr = (n: string, fm: string, title: string, body = '') => ({ path: `Architektur/Entscheidungen/${n}.md`, text: `---\n${fm}\n---\n# ${title}\n${body}` });
const pages = [
  { path: 'Architektur/Entscheidungen.md', text: '# Entscheidungen\n\n<page-list></page-list>\n' },
  adr('0001-adrs', 'status: angenommen\ndate: 2026-09-02\ndeciders: [Team A, Team B]', '1. ADRs festhalten'),
  adr('0002-kafka', 'status: abgelöst\ndate: 2026-09-10', '2. Kafka'),
  adr('0003-postgres', 'status: angenommen\ndate: 2026-10-01', '3. Postgres je Service'),
  adr('0004-pulsar', 'status: angenommen\ndate: 2026-11-20\nsupersedes: [0002-kafka.md]', '4. Pulsar statt Kafka'),
  { path: 'Architektur/Entscheidungen/0005-alt.md', text: '# 5. Alt im Stil von adr-tools\n\nDate: 2026-01-05\n\n## Status\n\nAccepted\n\n## Context\n' },
  { path: 'Architektur/Entscheidungen/Unterordner/0009-tief.md', text: '---\nstatus: offen\n---\n# Tief\n' },
  { path: 'templates/entscheidung.md', text: tplText },
];
const dirs = new Set(['Architektur', 'Architektur/Entscheidungen', 'Architektur/Entscheidungen/Unterordner', 'templates']);
const list = (attrs: Record<string, string>, file = 'Architektur/Entscheidungen.md') => buildPageList({ file, attrs, pages, dirExists: (d) => dirs.has(d) });
{
  assert.deepEqual(fromDirs('Architektur/Entscheidungen.md', undefined), ['Architektur/Entscheidungen']);
  assert.deepEqual(fromDirs('README.md', undefined), ['']);
  assert.deepEqual(fromDirs('Architektur.md', 'Entscheidungen, /Andere'), ['Entscheidungen', 'Andere']);
  assert.deepEqual(bodyFallback(pages[5].text), { status: 'Accepted', date: '2026-01-05' });
  assert.deepEqual(parseWhere('status=angenommen|offen, !supersedes, owner'), [
    { key: 'status', not: false, values: ['angenommen', 'offen'] }, { key: 'supersedes', not: true, values: null }, { key: 'owner', not: false, values: null }]);

  // Default: own folder, depth 1, automatic columns (number, title, keys of the majority)
  const l = list({});
  assert.deepEqual(l.columns.map((c) => c.key), ['nummer', 'titel', 'status', 'date']);
  assert.deepEqual(l.groups[0].rows.map((r) => r.cells.nummer.kind === 'text' && r.cells.nummer.text), ['1', '2', '3', '4', '5']);
  const t1 = l.groups[0].rows[0].cells.titel;
  assert.ok(t1.kind === 'links' && t1.items[0].label === 'ADRs festhalten' && t1.items[0].href === 'Entscheidungen/0001-adrs.md', 'number in the title is dropped if there is a number column');
  const d1 = l.groups[0].rows[0].cells.date;
  assert.ok(d1.kind === 'date' && d1.text === '02.09.2026');
  assert.equal(l.groups[0].rows[4].cells.status.kind === 'status' && l.groups[0].rows[4].cells.status.text, 'Accepted', 'status from "## Status"');

  // Sorting, filter, depth, groups
  assert.deepEqual(list({ sort: '-nummer' }).groups[0].rows.map((r) => leadingNumber(r.path)), [5, 4, 3, 2, 1]);
  assert.deepEqual(list({ sort: 'status, -date' }).groups[0].rows.map((r) => leadingNumber(r.path)), [2, 5, 4, 3, 1]);
  assert.equal(list({ where: 'status=angenommen' }).count, 3, 'Accepted is not angenommen');
  assert.equal(list({ where: 'status=angenommen|accepted' }).count, 4);
  assert.equal(list({ where: 'status!=abgelöst, !supersedes' }).count, 3);
  assert.equal(list({ where: 'supersedes' }).count, 1);
  assert.equal(list({ depth: '2' }).count, 6);
  const g = list({ group: 'status', columns: 'titel' });
  assert.deepEqual(g.groups.map((x) => `${x.label}:${x.rows.length}`), ['angenommen:3', 'abgelöst:1', 'Accepted:1']);

  // Paths in the front matter as links with number and title; rename column titles
  const s = list({ columns: 'titel, supersedes:Löst ab, date:Beschlossen' });
  assert.deepEqual(s.columns.map((c) => c.label), ['Titel', 'Löst ab', 'Beschlossen']);
  const sup = s.groups[0].rows[3].cells.supersedes;
  assert.ok(sup.kind === 'links' && sup.items[0].label === '2. Kafka' && sup.items[0].href === 'Entscheidungen/0002-kafka.md');

  // Errors and HTML
  assert.deepEqual(list({ from: 'Fehlt' }).problems, ['Ordner „Architektur/Fehlt“ gibt es nicht (from="Fehlt").']);
  const html = pageListHtml(list({ columns: 'nummer, titel, status' }));
  assert.ok(!/\n\s*\n/.test(html), 'no blank lines, otherwise the HTML block falls apart');
  assert.ok(html.includes('<a href="Entscheidungen/0004-pulsar.md">Pulsar statt Kafka</a>'));
  assert.ok(html.includes('<span class="sd-status s-closed s-abgelöst s-superseded" style="--sd-st: var(--doc-warning)">abgelöst</span>'));
  assert.ok(pageListHtml(list({ view: 'cards', columns: 'titel, status, date' })).includes('class="pl-card"'));
  assert.ok(pageListHtml(list({ where: 'status=nix', empty: 'Noch nichts.' })).includes('Noch nichts.'));
  // Board: one column per group, by status unless group is given; filter and sorting apply within
  const b = list({ view: 'board', columns: 'titel, date', where: 'status!=abgelöst', sort: '-date' });
  assert.deepEqual(b.groups.map((x) => `${x.label}:${x.rows.map((r) => leadingNumber(r.path)).join('')}`), ['angenommen:431', 'Accepted:5']);
  const bh = pageListHtml(b);
  assert.equal(bh.match(/class="pl-column"/g)?.length, 2);
  assert.ok(bh.includes('<div class="pl-board"><div class="pl-column"><div class="pl-group">angenommen <span class="pl-n">3</span></div><div class="pl-cards">'));
  assert.deepEqual(list({ view: 'board', group: 'deciders' }).groups.map((x) => x.label), ['Team A, Team B', '(ohne Angabe)']);
  // Templates never belong in a list
  assert.equal(buildPageList({ file: 'README.md', attrs: { from: 'templates' }, pages, dirExists: () => true }).count, 0);
}

// ---------------------------------------------------------------------------------------------
// Backlinks and properties bar

{
  const texts = new Map(pages.map((p) => [p.path, p.text] as [string, string]));
  texts.set('Betrieb.md', '# Betrieb\n\n## Messaging\n\nSiehe [Pulsar](Architektur/Entscheidungen/0004-pulsar.md) und noch einmal [hier](Architektur/Entscheidungen/0004-pulsar.md).\n');
  const index = buildBacklinks(texts);
  const kafka = 'Architektur/Entscheidungen/0002-kafka.md';
  assert.deepEqual(supersededBy(index, kafka).map((b) => b.from), ['Architektur/Entscheidungen/0004-pulsar.md']);
  assert.deepEqual(index.get('Architektur/Entscheidungen/0004-pulsar.md'), [{ from: 'Betrieb.md', title: 'Betrieb', heading: 'Messaging', key: undefined }], 'same section only once');
  assert.equal(countPages(index.get('Architektur/Entscheidungen/0004-pulsar.md')), 1);
  assert.ok(!index.has('Architektur/Entscheidungen/0001-adrs.md') || !index.get('Architektur/Entscheidungen/0001-adrs.md')!.some((b) => b.from.startsWith('templates/')));

  const titleOf = (p: string) => (texts.has(p) ? (texts.get(p)!.match(/^# (.+)$/m)?.[1]) : undefined);
  const pulsar = texts.get('Architektur/Entscheidungen/0004-pulsar.md')!;
  const bar = propertiesHtml('Architektur/Entscheidungen/0004-pulsar.md', pulsar, { titleOf });
  assert.ok(bar.startsWith('<div class="sd-props"><span class="sd-prop sd-prop-status" data-key="status"><span class="sd-status s-active s-angenommen s-accepted" style="--sd-st: var(--doc-success)">angenommen</span>'), bar);
  assert.ok(bar.includes('<span class="sd-prop-k">Datum</span> 20.11.2026'));
  assert.ok(bar.includes('<span class="sd-prop-k">Löst ab</span> <a href="0002-kafka.md">2. Kafka</a>'));
  const old = propertiesHtml(kafka, texts.get(kafka)!.replace('abgelöst', 'angenommen'), { titleOf, supersededBy: supersededBy(index, kafka), interactive: true });
  assert.ok(old.includes('Abgelöst durch</span> <a href="0004-pulsar.md">4. Pulsar statt Kafka</a>'));
  assert.ok(old.includes('data-act="superseded"'), 'button, because the status does not fit yet');
  assert.ok(!propertiesHtml(kafka, texts.get(kafka)!, { titleOf, supersededBy: supersededBy(index, kafka), interactive: true }).includes('data-act'));
  assert.equal(propertiesHtml('x.md', '---\nstatus: a\nproperties: false\n---\n', { titleOf }), '');
  // Band above superseded and rejected pages, with the successor even while the status still says accepted
  assert.equal(statusBandHtml(kafka, texts.get(kafka)!.replace('abgelöst', 'angenommen'), { titleOf, supersededBy: supersededBy(index, kafka) }),
    '<div class="sd-band" role="note" style="--sd-st: var(--doc-warning)">Abgelöst durch <a href="0004-pulsar.md">4. Pulsar statt Kafka</a></div>');
  assert.ok(statusBandHtml('x.md', '---\nstatus: superseded\n---\n', { titleOf }).includes('>Diese Seite ist abgelöst.</div>'));
  assert.ok(statusBandHtml('x.md', '---\nstatus: Abgelehnt\n---\n', { titleOf }).includes('style="--sd-st: var(--doc-danger)">Diese Seite wurde abgelehnt.</div>'));
  assert.equal(statusBandHtml('Architektur/Entscheidungen/0004-pulsar.md', pulsar, { titleOf }), '', 'accepted: no band');
  assert.equal(propertiesHtml('x.md', '---\norder: [a]\n---\n', { titleOf }), '', 'only internal keys: no bar');
  assert.equal(pageLabel('E/0007-x.md', 'Pulsar'), '7. Pulsar');
  assert.equal(pageLabel('E/0007-x.md', '7. Pulsar'), '7. Pulsar');
  // Tree, breadcrumbs, quick open: a decision as "2 · Title" with its status, other pages by their title
  assert.deepEqual(pageName('E/0002-kafka.md', '---\nstatus: abgelöst\n---\n# 2. Kafka für alle\n'), { label: '2 · Kafka für alle', status: 'abgelöst' });
  assert.deepEqual(pageName('E/0002-kafka.md', '---\nstatus: offen\n---\nText\n'), { label: '2 · kafka', status: 'offen' });
  assert.deepEqual(pageName('E/0002-kafka.md', '# 2. Kafka\n'), { label: '2. Kafka' }, 'without a status no decision');
  assert.deepEqual(pageName('Warum-Dyadox.md', '# Warum Dyadox\n'), { label: 'Warum Dyadox' });
  const back = backlinksMarkdown('Architektur/Entscheidungen/0004-pulsar.md', index.get('Architektur/Entscheidungen/0004-pulsar.md')!);
  assert.ok(back.includes('<summary>Verlinkt von (1)</summary>') && back.includes('- [Betrieb](../../Betrieb.md) – Messaging'), back);
}

// ---------------------------------------------------------------------------------------------
// Command line: new, check, --fix, adr import, AGENTS.md, drift

{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-adr-'));
  const put = (p: string, t: string) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), t); };
  const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
  put('templates/entscheidung.md', tplText.replace('Text mit {{unbekannt}}.\n', ''));
  put('components/page-list.plugin.yaml', 'extends: page-list\n');
  put('Architektur.md', '# Architektur\n');
  put('Architektur/Entscheidungen.md', '# Entscheidungen\n\n<page-list columns="nummer, titel, stauts"></page-list>\n\nIm Text: `<page-list>` mit `from` und `</page-list>`, kein Befund.\n');

  const a = runNew(root, 'entscheidung', 'Kafka für alles');
  assert.equal(a.path, 'Architektur/Entscheidungen/0001-kafka-für-alles.md');
  put(a.path, read(a.path).replace('vorgeschlagen', 'angenommen'));
  const b = runNew(root, 'entscheidung', 'Pulsar statt Kafka', { supersedes: a.path });
  assert.equal(b.path, 'Architektur/Entscheidungen/0002-pulsar-statt-kafka.md');
  assert.equal(b.superseded, a.path);
  assert.ok(read(b.path).includes('supersedes: [0001-kafka-für-alles.md]'));
  assert.ok(read(a.path).includes('status: abgelöst'));
  assert.throws(() => runNew(root, 'gibtsnicht', 'X'), /Vorhanden: entscheidung/);
  assert.throws(() => runNew(root, 'entscheidung', '  '), /Titel/);

  // Check: column with a typo, duplicate number, status, placeholder
  put('Architektur/Entscheidungen/0002-doppelt.md', '# 2. Doppelt {{titel}}\n');
  put(a.path, read(a.path).replace('status: abgelöst', 'status: angenommen'));
  put('Architektur/Breit.md', '---\nwidth: riesig\n---\n# Breit\n');
  const r = runCheck(root);
  const codes = r.issues.map((i) => `${i.file} ${i.code}`).sort();
  assert.deepEqual(codes, [
    'Architektur/Breit.md page-width',
    'Architektur/Entscheidungen.md page-list-column',
    'Architektur/Entscheidungen/0001-kafka-für-alles.md supersedes-status',
    'Architektur/Entscheidungen/0002-doppelt.md template-placeholder',
    'Architektur/Entscheidungen/0002-pulsar-statt-kafka.md number-duplicate',
    'components/page-list.plugin.yaml type-update', // the bare copy counts as version 1 of the catalog
  ], codes.join('\n'));
  assert.equal(r.issues.find((i) => i.code === 'page-list-column')!.suggestion, 'status');
  assert.equal(r.issues.find((i) => i.code === 'number-duplicate')!.suggestion, 'Architektur/Entscheidungen/0003-pulsar-statt-kafka.md');
  assert.deepEqual(fixSupersedes(root), [a.path]);
  assert.ok(read(a.path).includes('status: abgelöst'));

  // AGENTS.md: templates section with rules for pages with a status
  const sec = templateSection(readTemplates([['templates/entscheidung.md', read('templates/entscheidung.md')]]));
  assert.ok(sec.includes('- `entscheidung` – Entscheidung (ADR): Architekturentscheidung → `Architektur/Entscheidungen/`'), sec);
  assert.ok(sec.includes('`status: vorgeschlagen`'));
  assert.ok(generateSection(loadTypes(new Map()), []).indexOf('## Vorlagen') < 0);
  // English docs get an English section
  const secEn = templateSection(readTemplates([['templates/entscheidung.md', read('templates/entscheidung.md')]]), 'en');
  assert.ok(!secEn.includes('## Vorlagen') && secEn.includes('`status: vorgeschlagen`'), secEn);

  // Import from adr-tools
  put('doc/adr/0001-record.md', '# 1. Record architecture decisions\n\nDate: 2026-03-01\n\n## Status\n\nSuperseded by [2. Use Pulsar](0002-use-pulsar.md)\n');
  put('doc/adr/0002-use-pulsar.md', '# 2. Use Pulsar\n\nDate: 2026-04-01\n\n## Status\n\nAccepted\n');
  const changes = planAdrImport(root, 'doc/adr');
  assert.deepEqual(changes.map((c) => c.file), ['doc/adr/0001-record.md', 'doc/adr/0002-use-pulsar.md']);
  assert.ok(changes[0].after.startsWith('---\nstatus: superseded\ndate: 2026-03-01\n---\n\n# 1. Record'), changes[0].after);
  assert.ok(changes[1].after.includes('supersedes: [0001-record.md]') && changes[1].after.includes('status: accepted'));
  assert.ok(changes[1].after.endsWith('## Status\n\nAccepted\n'), 'text stays');
  fs.rmSync(root, { recursive: true, force: true });
}

// English: dyadox init --lang en writes English placeholders, dyadox new reports `number`, check knows English placeholders
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-adr-en-'));
  const r = initDocs(root, path.join(root, 'none'), { dir: path.join(root, 'none') }, { lang: 'en' });
  assert.ok(r.created.includes('templates/decision.md'), r.created.join(', '));
  const tpl = fs.readFileSync(path.join(root, 'templates/decision.md'), 'utf8');
  assert.ok(tpl.includes('{{number}}-{{title|slug}}') && tpl.includes('"{{date}}"') && tpl.includes('{{author}}'), tpl);
  assert.doesNotMatch(tpl, /\{\{\s*(titel|nummer|datum|autor)|\|zahl/);
  const n = runNew(root, 'decision', 'Use Pulsar');
  assert.equal(n.path, 'Decisions/0001-use-pulsar.md');
  assert.equal(n.number, 1);
  assert.ok(!('nummer' in n));
  const text = fs.readFileSync(path.join(root, n.path), 'utf8');
  assert.ok(text.includes('status: proposed') && text.includes('# 1. Use Pulsar'), text);
  fs.writeFileSync(path.join(root, 'Left.md'), '# Left {{title}} and {{datum}}\n');
  assert.deepEqual(runCheck(root).issues.filter((i) => i.code === 'template-placeholder').map((i) => i.message.includes('{{title}}') || i.message.includes('{{datum}}')), [true, true]);
  fs.rmSync(root, { recursive: true, force: true });
  setDocLang('de');
}

// Front matter keys: English canonical forms and German aliases get the same label
assert.equal(keyLabel('datum'), keyLabel('date'));
assert.equal(keyLabel('teilnehmende'), keyLabel('participants'));
assert.equal(keyLabel('Autor'), keyLabel('author'));
assert.equal(keyLabel('my-key'), 'My key');

// drift: superseded decisions report nothing, valid ones ask whether they still apply
{
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-adr-drift-'));
  const g = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
  const put = (p: string, t: string) => { fs.mkdirSync(path.dirname(path.join(repo, p)), { recursive: true }); fs.writeFileSync(path.join(repo, p), t); };
  g('init', '-q', '-b', 'main');
  put('src/Messaging/Client.cs', 'a\n');
  put('docs/E/0001-kafka.md', '---\nstatus: abgelöst\ncovers: src/Messaging/**\n---\n# 1. Kafka\n');
  put('docs/E/0002-pulsar.md', '---\nstatus: angenommen\ncovers: src/Messaging/**\nsupersedes: [0001-kafka.md]\n---\n# 2. Pulsar\n');
  put('docs/Betrieb.md', '---\ncovers: src/Messaging/**\n---\n# Betrieb\n');
  g('add', '-A');
  g('-c', 'user.email=t@x', '-c', 'user.name=t', 'commit', '-qm', 'base');
  const commit = g('rev-parse', 'HEAD').trim();
  put('src/Messaging/Client.cs', 'b\n');
  const r = runDrift(path.join(repo, 'docs'), { commit, base: 'main' });
  assert.deepEqual(r.issues.map((i) => i.file), ['Betrieb.md', 'E/0002-pulsar.md']);
  assert.match(r.issues[1].message, /gilt die Entscheidung noch \(Status „angenommen“\)/);
  assert.match(r.issues[0].message, /die Seite wurde im MR nicht angepasst/);
  fs.rmSync(repo, { recursive: true, force: true });
}

console.log('decisions: ok');
