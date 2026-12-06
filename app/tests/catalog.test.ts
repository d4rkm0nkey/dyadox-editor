// Catalog of the shipped types and updates of the docs' copies (docs/28-diagrammtypen-aktualisieren.md).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  classify, normalizeSpec, specHash, parseOrigin, setOrigin, specName, planUpdate, keepLocal, requiresNewer,
  compareVersions, catalogOrigin, variantFor, type Catalog, type CatalogTexts,
} from '../src/core/catalog';
import { merge3, mergeText, resolveAll, hasConflictMarkers } from '../src/core/merge';
import { buildCatalog, readCatalog, catalogJson, SOURCES, CATALOG_DIR } from '../scripts/catalog';
import { updateTypes, keepTypes, checkUpdate, fileTexts } from '../server/types';
import { markOrigins } from '../server/init';
import { runCheck } from '../server/check';
import { setLocale } from '../src/core/i18n/index';

setLocale('en');

// --- The shipped catalog is current: every changed example needs `npm run catalog` -------------------------
{
  const built = buildCatalog(readCatalog());
  assert.deepEqual(built.changes, [], `catalog is stale, run npm run catalog:\n${built.changes.join('\n')}`);
  assert.equal(catalogJson(built.catalog), fs.readFileSync(path.join(CATALOG_DIR, 'catalog.json'), 'utf8'), 'catalog.json is not formatted as the script writes it');
  // Every current source file has its text in history/ (the app reads catalog texts from there)
  const texts = fileTexts(path.join(CATALOG_DIR, 'history'));
  for (const [name, e] of Object.entries(built.catalog.types)) {
    for (const [variant, rel] of Object.entries(e.files)) {
      const src = fs.readFileSync(path.join(SOURCES[variant as 'en' | 'de'], rel), 'utf8');
      assert.equal(await texts(name, e.version, variant as 'en' | 'de'), src, `history of ${name}/${variant}`);
    }
  }
}

// --- Text, hash, origin -----------------------------------------------------------------------------------
const V1 = '# Flow chart\n# explanation\nname: flow\ntitle: Flow\ntags:\n  step: { color: primary }\n';
{
  const withO = setOrigin(V1, { name: 'flow', version: 1, variant: 'en' });
  assert.equal(withO, '# Flow chart\n# explanation\norigin: flow@1\nname: flow\ntitle: Flow\ntags:\n  step: { color: primary }\n', 'origin goes after the comment block');
  assert.equal(specHash(withO), specHash(V1), 'the origin line does not change the hash');
  assert.equal(specHash(V1.replace(/\n/g, '\r\n') + '\n\n'), specHash(V1), 'line ends and trailing blank lines do not matter');
  assert.notEqual(specHash(V1.replace('primary', 'danger')), specHash(V1));
  assert.deepEqual(parseOrigin(withO), { name: 'flow', version: 1, variant: 'en' });
  assert.deepEqual(parseOrigin('origin: card@3/de\nname: card'), { name: 'card', version: 3, variant: 'de' });
  assert.equal(parseOrigin('name: x'), null);
  assert.equal(setOrigin(withO, { name: 'flow', version: 4, variant: 'de' }).match(/^origin:.*$/gm)!.join(), 'origin: flow@4/de', 'an existing origin is replaced');
  assert.equal(normalizeSpec('origin: a@1\nname: a\n'), 'name: a');
  assert.equal(specName('extends: board\n'), 'board');
  assert.equal(specName('extends: matrix\nname: risk-matrix\n'), 'risk-matrix');
}

// --- requires ---------------------------------------------------------------------------------------------
assert.ok(compareVersions('0.10.0', '0.9.3') > 0);
assert.equal(compareVersions('1.0', '1.0.0'), 0);
assert.deepEqual(requiresNewer('name: x\nrequires: 0.9.0\n', '0.1.0'), { required: '0.9.0', line: 2 });
assert.equal(requiresNewer('requires: 0.1.0\n', '0.1.0'), null);

// --- Three-way merge --------------------------------------------------------------------------------------
{
  const base = ['a', 'b', 'c', 'd', 'e'];
  // team changes b, catalog changes d: both taken
  let r = merge3(base, ['a', 'B', 'c', 'd', 'e'], ['a', 'b', 'c', 'D', 'e', 'f']);
  assert.equal(r.conflicts, 0);
  assert.equal(mergeText(r), 'a\nB\nc\nD\ne\nf');
  // same change on both sides: once
  r = merge3(base, ['a', 'X', 'c', 'd', 'e'], ['a', 'X', 'c', 'd', 'e']);
  assert.equal(mergeText(r), 'a\nX\nc\nd\ne');
  // both change c differently: conflict with markers
  r = merge3(base, ['a', 'b', 'mine', 'd', 'e'], ['a', 'b', 'theirs', 'd', 'e']);
  assert.equal(r.conflicts, 1);
  assert.equal(mergeText(r, { local: 'docs', theirs: 'new' }), 'a\nb\n<<<<<<< docs\nmine\n=======\ntheirs\n>>>>>>> new\nd\ne');
  assert.ok(hasConflictMarkers(mergeText(r)));
  assert.equal(resolveAll(r, 'local'), 'a\nb\nmine\nd\ne');
  assert.equal(resolveAll(r, 'theirs'), 'a\nb\ntheirs\nd\ne');
  // deletion on one side
  r = merge3(base, ['a', 'c', 'd', 'e'], ['a', 'b', 'c', 'd', 'e', 'z']);
  assert.equal(mergeText(r), 'a\nc\nd\ne\nz');
  // without a base everything that differs conflicts
  r = merge3([], ['x'], ['y']);
  assert.equal(r.conflicts, 1);
}

// --- States -----------------------------------------------------------------------------------------------
const V2 = V1.replace('  step: { color: primary }\n', '  step: { color: primary }\n  decision: { shape: circle }\n');
const CARD_DE = 'kind: baustein\nname: card\ntitle: Karte\nhtml: <div>{{inhalt}}</div>\n';
const CARD_EN = 'kind: block\nname: card\ntitle: Card\nhtml: <div>{{content}}</div>\n';
const catalog: Catalog = {
  revision: 2,
  types: {
    flow: { since: 1, version: 2, files: { en: 'processes/flow.plugin.yaml' }, versions: { 1: { en: specHash(V1) }, 2: { en: specHash(V2) } } },
    card: { since: 1, version: 1, files: { en: 'layout/card.plugin.yaml', de: 'layout/card.plugin.yaml' }, versions: { 1: { en: specHash(CARD_EN), de: specHash(CARD_DE) } } },
    kanban: { since: 2, version: 1, files: { en: 'planning/kanban.plugin.yaml' }, versions: { 1: { en: 'k1' } } },
    'old-type': { since: 1, version: 1, removed: 2, replacedBy: 'flow', files: {}, versions: { 1: { en: 'o1' } } },
    erd: { since: 1, version: 1, files: { en: 'models/erd.plugin.yaml' }, versions: { 1: { en: 'e1' } } },
  },
};
const TEXTS: Record<string, string> = { 'flow@1/en': V1, 'flow@2/en': V2, 'card@1/en': CARD_EN, 'card@1/de': CARD_DE };
const texts: CatalogTexts = async (n, v, x) => TEXTS[`${n}@${v}/${x}`];
const state = (list: ReturnType<typeof classify>, name: string, file?: string) => list.find((s) => s.name === name && (!file || s.file === file));
{
  // unchanged copy of version 1 with origin → update without asking
  let st = classify(catalog, [{ file: 'components/flow.plugin.yaml', text: setOrigin(V1, { name: 'flow', version: 1, variant: 'en' }) }], { seen: 1 });
  assert.equal(state(st, 'flow')!.state, 'outdated');
  // unchanged copy without origin (docs from before the catalog): recognized by its hash
  st = classify(catalog, [{ file: 'components/flow.plugin.yaml', text: V1 }], { seen: 1 });
  assert.equal(state(st, 'flow')!.state, 'outdated');
  assert.equal(state(st, 'flow')!.base, 1);
  // current copy
  st = classify(catalog, [{ file: 'components/flow.plugin.yaml', text: V2 }], { seen: 1 });
  assert.equal(state(st, 'flow')!.state, 'current');
  // changed copy of version 1 → three-way merge
  const changed = setOrigin(V1.replace('primary', 'danger'), { name: 'flow', version: 1, variant: 'en' });
  st = classify(catalog, [{ file: 'components/flow.plugin.yaml', text: changed }], { seen: 1 });
  assert.equal(state(st, 'flow')!.state, 'diverged');
  // changed, but already at the latest version → only "changed here"
  st = classify(catalog, [{ file: 'components/flow.plugin.yaml', text: keepLocal(state(st, 'flow')!, changed) }], { seen: 1 });
  assert.equal(state(st, 'flow')!.state, 'customized');
  // changed copy without origin from before the catalog: base assumed to be version 1
  st = classify(catalog, [{ file: 'components/flow.plugin.yaml', text: V1.replace('primary', 'danger') }], { seen: 1 });
  assert.equal(state(st, 'flow')!.state, 'diverged');
  assert.equal(state(st, 'flow')!.baseAssumed, true);
  // renamed copy keeps its origin: erd is no longer "missing", the copy gets the update
  st = classify(catalog, [{ file: 'components/my-flow.plugin.yaml', text: setOrigin(V1.replace('name: flow', 'name: my-flow'), { name: 'flow', version: 1, variant: 'en' }) }], { seen: 1 });
  assert.equal(state(st, 'flow')!.state, 'diverged');
  assert.equal(state(st, 'flow')!.localName, 'my-flow');
  // German variant
  st = classify(catalog, [{ file: 'components/layout/card.plugin.yaml', text: CARD_DE }], { seen: 1 });
  assert.equal(state(st, 'card')!.state, 'current');
  assert.equal(state(st, 'card')!.variant, 'de');
  // missing types: new since the person last looked, or just available (deleted or never added)
  st = classify(catalog, [], { seen: 1 });
  assert.equal(state(st, 'kanban')!.state, 'new');
  assert.equal(state(st, 'erd')!.state, 'available');
  assert.equal(state(st, 'old-type'), undefined, 'removed types are not offered');
  st = classify(catalog, [], { seen: 2 });
  assert.equal(state(st, 'kanban')!.state, 'available', 'after looking at the catalog, nothing is new any more');
  st = classify(catalog, []);
  assert.equal(state(st, 'kanban')!.state, 'available', 'without a known revision nothing counts as new');
  // own type with the name of a later catalog type
  st = classify(catalog, [{ file: 'components/kanban.plugin.yaml', text: 'name: kanban\ntitle: Our board\n' }], { seen: 1 });
  assert.equal(state(st, 'kanban')!.state, 'clash');
  // own type with the name of a type the catalog had from the start counts as a changed copy
  st = classify(catalog, [{ file: 'components/old.plugin.yaml', text: 'origin: old-type@1\nname: old-type\ntitle: Old\n' }], { seen: 2 });
  assert.equal(state(st, 'old-type')!.state, 'retired');
  assert.equal(state(st, 'old-type')!.replacedBy, 'flow');
  // own types outside the catalog are ignored
  st = classify(catalog, [{ file: 'components/x.plugin.yaml', text: 'name: x\ntitle: X\n' }], { seen: 2 });
  assert.ok(!st.some((s) => s.file === 'components/x.plugin.yaml'));
  assert.equal(variantFor(catalog.types.card, 'de'), 'de');
  assert.equal(variantFor(catalog.types.card, 'fr'), 'en');
  assert.equal(variantFor(catalog.types.flow, 'de'), 'en', 'without a German variant the default one');
}

// --- Plans ------------------------------------------------------------------------------------------------
{
  const local = setOrigin(V1, { name: 'flow', version: 1, variant: 'en' });
  let s = state(classify(catalog, [{ file: 'f', text: local }]), 'flow')!;
  let plan = await planUpdate(s, local, texts);
  assert.equal(plan.conflicts, 0);
  assert.equal(normalizeSpec(plan.text), normalizeSpec(V2));
  assert.equal(parseOrigin(plan.text)!.version, 2);

  // team changed the color, catalog added a kind: both in the result
  const changed = setOrigin(V1.replace('primary', 'danger'), { name: 'flow', version: 1, variant: 'en' });
  s = state(classify(catalog, [{ file: 'f', text: changed }]), 'flow')!;
  plan = await planUpdate(s, changed, texts);
  assert.equal(plan.conflicts, 0);
  assert.match(plan.text, /step: \{ color: danger \}/);
  assert.match(plan.text, /decision: \{ shape: circle \}/);
  assert.equal(parseOrigin(plan.text)!.version, 2);

  // renamed copy: the update keeps the own name
  const renamed = setOrigin(V1.replace('name: flow', 'name: my-flow'), { name: 'flow', version: 1, variant: 'en' });
  s = state(classify(catalog, [{ file: 'f', text: renamed }]), 'flow')!;
  plan = await planUpdate(s, renamed, texts);
  assert.equal(plan.conflicts, 0);
  assert.equal(specName(plan.text), 'my-flow');
  assert.match(plan.theirs, /^name: my-flow$/m);

  // conflict: both changed the same line
  const conflicting = setOrigin(V1.replace('  step: { color: primary }', '  step: { color: success }'), { name: 'flow', version: 1, variant: 'en' });
  const V2b = V1.replace('  step: { color: primary }', '  step: { color: warning }');
  const t2: CatalogTexts = async (n, v) => (v === 1 ? V1 : V2b);
  s = state(classify({ ...catalog, types: { flow: { ...catalog.types.flow, versions: { 1: { en: specHash(V1) }, 2: { en: specHash(V2b) } } } } }, [{ file: 'f', text: conflicting }]), 'flow')!;
  plan = await planUpdate(s, conflicting, t2);
  assert.equal(plan.conflicts, 1);
  assert.ok(hasConflictMarkers(plan.text));
  assert.match(plan.text, />>>>>>> flow@2/);
  assert.equal(parseOrigin(plan.text)!.version, 1, 'with conflicts the origin stays at the base');
}

// --- Catalog builder: new versions, new and removed types --------------------------------------------------
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-catalog-'));
  const en = path.join(tmp, 'en'), de = path.join(tmp, 'de'), hist = path.join(tmp, 'history');
  fs.mkdirSync(path.join(en, 'processes'), { recursive: true });
  fs.mkdirSync(de, { recursive: true });
  const build = (c: Catalog) => {
    const r = buildCatalog(c, { en, de }, hist);
    for (const [rel, text] of r.writes) { fs.mkdirSync(path.dirname(path.join(hist, rel)), { recursive: true }); fs.writeFileSync(path.join(hist, rel), text); }
    return r;
  };
  fs.writeFileSync(path.join(en, 'processes/flow.plugin.yaml'), V1);
  let r = build({ revision: 0, types: {} });
  assert.equal(r.catalog.revision, 1);
  assert.deepEqual(r.catalog.types.flow, { since: 1, version: 1, files: { en: 'processes/flow.plugin.yaml' }, versions: { 1: { en: specHash(V1) } } });
  assert.equal(r.writes.get('en/flow@1.yaml'), V1);
  // changed example → version 2, revision stays (no type added or removed)
  fs.writeFileSync(path.join(en, 'processes/flow.plugin.yaml'), V2);
  r = build(r.catalog);
  assert.equal(r.catalog.types.flow.version, 2);
  assert.equal(r.catalog.revision, 1);
  assert.deepEqual([...r.writes.keys()], ['en/flow@2.yaml']);
  // only whitespace changed → no new version
  fs.writeFileSync(path.join(en, 'processes/flow.plugin.yaml'), V2 + '\n\n');
  r = build(r.catalog);
  assert.deepEqual(r.changes, []);
  // new type → revision 2, since 2
  fs.writeFileSync(path.join(en, 'processes/states.plugin.yaml'), 'name: states\ntitle: States\n');
  r = build(r.catalog);
  assert.equal(r.catalog.revision, 2);
  assert.equal(r.catalog.types.states.since, 2);
  // moved into another folder: same version, new path
  fs.mkdirSync(path.join(en, 'models'));
  fs.renameSync(path.join(en, 'processes/states.plugin.yaml'), path.join(en, 'models/states.plugin.yaml'));
  r = build(r.catalog);
  assert.equal(r.catalog.types.states.version, 1);
  assert.equal(r.catalog.types.states.files.en, 'models/states.plugin.yaml');
  // removed → marked, revision 3; local copies are "retired" from then on
  fs.rmSync(path.join(en, 'models/states.plugin.yaml'));
  r = build(r.catalog);
  assert.equal(r.catalog.types.states.removed, 3);
  assert.equal(r.catalog.revision, 3);
  // a history file that does not match its hash is an error
  fs.writeFileSync(path.join(hist, 'en/flow@1.yaml'), 'changed by hand');
  assert.throws(() => buildCatalog(r.catalog, { en, de }, hist), /flow@1\.yaml does not match/);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// --- Docs: init marks origins, check reports updates, the CLI updates and checks usages --------------------
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-types-'));
  fs.mkdirSync(path.join(root, 'components/processes'), { recursive: true });
  // a real example: init (markOrigins) writes the origin of the current version
  const flowSrc = fs.readFileSync(path.join(SOURCES.en, 'processes/flow.plugin.yaml'), 'utf8');
  fs.writeFileSync(path.join(root, 'components/processes/flow.plugin.yaml'), flowSrc);
  fs.writeFileSync(path.join(root, 'components/own.plugin.yaml'), 'name: own\ntitle: Own\n');
  markOrigins(path.join(root, 'components'));
  const real = readCatalog();
  assert.deepEqual(parseOrigin(fs.readFileSync(path.join(root, 'components/processes/flow.plugin.yaml'), 'utf8')), { name: 'flow', version: real.types.flow.version, variant: 'en' });
  assert.equal(parseOrigin(fs.readFileSync(path.join(root, 'components/own.plugin.yaml'), 'utf8')), null, 'own types get no origin');
  assert.deepEqual(catalogOrigin(real, flowSrc), { name: 'flow', version: real.types.flow.version, variant: 'en' });
  // the origin line is valid in every kind of description (graph, block, extends)
  for (const rel of ['layout/card.plugin.yaml', 'layout/board.plugin.yaml', 'models/decisions.plugin.yaml']) {
    fs.mkdirSync(path.join(root, 'components', path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(root, 'components', rel), setOrigin(fs.readFileSync(path.join(SOURCES.en, rel), 'utf8'), { name: specName(fs.readFileSync(path.join(SOURCES.en, rel), 'utf8'))!, version: 1, variant: 'en' }));
  }
  fs.writeFileSync(path.join(root, 'Page.md'), '# Page\n\n<flow>\n  A -> B\n</flow>\n\n<erd>\n  Book\n</erd>\n');
  let check = runCheck(root);
  assert.deepEqual(check.issues.filter((i) => i.file.startsWith('components/')), [], 'origin is accepted by all parsers');
  const missing = check.issues.find((i) => i.code === 'type-missing');
  assert.ok(missing, 'a deleted catalog type is reported with the way back');
  assert.match(missing!.message, /dyadox types add erd/);

  // pretend the docs hold the old version 1 of a type whose catalog has a version 2 (synthetic catalog)
  const file = 'components/processes/flow.plugin.yaml';
  fs.writeFileSync(path.join(root, file), setOrigin(V1, { name: 'flow', version: 1, variant: 'en' }));
  let st = classify(catalog, [{ file, text: fs.readFileSync(path.join(root, file), 'utf8') }]);
  let out = await updateTypes(root, st, texts);
  assert.equal(out.length, 1);
  assert.equal(out[0].written, true, JSON.stringify({ reason: out[0].reason, check: out[0].check }));
  assert.equal(normalizeSpec(fs.readFileSync(path.join(root, file), 'utf8')), normalizeSpec(V2));

  // a changed copy is skipped without --merge, merged with it
  fs.writeFileSync(path.join(root, file), setOrigin(V1.replace('primary', 'danger'), { name: 'flow', version: 1, variant: 'en' }));
  st = classify(catalog, [{ file, text: fs.readFileSync(path.join(root, file), 'utf8') }]);
  out = await updateTypes(root, st, texts);
  assert.equal(out[0].written, false);
  assert.equal(out[0].reason, 'changed');
  out = await updateTypes(root, st, texts, { mode: 'merge' });
  assert.equal(out[0].written, true);
  assert.match(fs.readFileSync(path.join(root, file), 'utf8'), /color: danger[\s\S]*decision/);
  // keep: text stays, origin moves on
  fs.writeFileSync(path.join(root, file), setOrigin(V1.replace('primary', 'danger'), { name: 'flow', version: 1, variant: 'en' }));
  st = classify(catalog, [{ file, text: fs.readFileSync(path.join(root, file), 'utf8') }]);
  keepTypes(root, st);
  assert.equal(parseOrigin(fs.readFileSync(path.join(root, file), 'utf8'))!.version, 2);
  assert.match(fs.readFileSync(path.join(root, file), 'utf8'), /color: danger/);

  // a new version that breaks a usage is not written without --force: tone="warning" is no longer allowed
  const B1 = 'kind: block\nname: note\ntitle: Note\nattributes:\n  tone: { values: [info, warning] }\nhtml: <div class="{{tone}}">{{content}}</div>\n';
  const B2 = B1.replace('[info, warning]', '[info, danger]');
  const noteFile = 'components/note.plugin.yaml';
  const tBreak: CatalogTexts = async (n, v) => (v === 1 ? B1 : B2);
  const catBreak: Catalog = { revision: 1, types: { note: { since: 1, version: 2, files: { en: 'note.plugin.yaml' }, versions: { 1: { en: specHash(B1) }, 2: { en: specHash(B2) } } } } };
  fs.writeFileSync(path.join(root, noteFile), setOrigin(B1, { name: 'note', version: 1, variant: 'en' }));
  fs.writeFileSync(path.join(root, 'Notes.md'), '# Notes\n\n<note tone="info">fine</note>\n\n<note tone="warning">breaks</note>\n');
  const cmp = checkUpdate(root, noteFile, B2);
  assert.equal(cmp.total, 2);
  assert.equal(cmp.broken.length, 1);
  assert.equal(cmp.broken[0].usage.line, 5);
  st = classify(catBreak, [{ file: noteFile, text: fs.readFileSync(path.join(root, noteFile), 'utf8') }]);
  out = await updateTypes(root, st, tBreak);
  assert.equal(out[0].written, false);
  assert.equal(out[0].reason, 'breaks');
  assert.equal(normalizeSpec(fs.readFileSync(path.join(root, noteFile), 'utf8')), normalizeSpec(B1), 'file unchanged');
  out = await updateTypes(root, st, tBreak, { force: true });
  assert.equal(out[0].written, true);

  // requires: a description for a newer Dyadox is reported as such
  fs.writeFileSync(path.join(root, file), 'name: flow\ntitle: Flow\nrequires: 99.0.0\n');
  check = runCheck(root);
  assert.match(check.issues.find((i) => i.file === file && i.code === 'component-spec')!.message, /needs Dyadox 99\.0\.0/);
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('catalog: ok');
