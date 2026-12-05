import assert from 'node:assert/strict';
import { isSpecFile, specFileName, typeFolder, folderLabel, specPath, compareFolders, folderTree, rootCategory } from '../src/core/typePaths';
import { setLocale } from '../src/core/i18n/index';

// Detection: directly in components/ and in subfolders
assert.ok(isSpecFile('components/erd.plugin.yaml'));
assert.ok(isSpecFile('components/models/erd.plugin.yaml'));
assert.ok(isSpecFile('components/a/b/erd.plugin.yaml'));
assert.ok(!isSpecFile('Page/components/erd.plugin.yaml'));
assert.ok(!isSpecFile('components/erd.yaml'));

// Name and folder
assert.equal(specFileName('components/erd.plugin.yaml'), 'erd');
assert.equal(specFileName('components/models/erd.plugin.yaml'), 'erd');
assert.equal(typeFolder('components/erd.plugin.yaml'), '');
assert.equal(typeFolder('components/models/erd.plugin.yaml'), 'models');
assert.equal(typeFolder('components/architecture/internal/x.plugin.yaml'), 'architecture/internal');
assert.equal(typeFolder('models/erd.plugin.yaml'), 'models');   // relative (examples)

// Display (UI language English)
setLocale('en');
assert.equal(folderLabel(''), rootCategory());
assert.equal(folderLabel(''), 'General');
assert.equal(folderLabel('architecture'), 'Architecture');
assert.equal(folderLabel('architektur'), 'Architecture', 'German folder names of known categories are translated too');
assert.equal(folderLabel('zahlen'), 'Numbers');
assert.equal(folderLabel('architecture/team-a'), 'Architecture / Team a');
assert.equal(folderLabel('my_types'), 'My types', 'unknown folders stay as written');

// Display (UI language German)
setLocale('de');
assert.equal(folderLabel(''), 'Allgemein'); // i18n-ok
assert.equal(folderLabel('architecture'), 'Architektur');
assert.equal(folderLabel('architektur'), 'Architektur');
assert.equal(folderLabel('architektur/team-a'), 'Architektur / Team a');

// Building the path
assert.equal(specPath('erd'), 'components/erd.plugin.yaml');
assert.equal(specPath('erd', 'models'), 'components/models/erd.plugin.yaml');
assert.equal(specPath('erd', '/models/'), 'components/models/erd.plugin.yaml');

// Order: alphabetical by display name, the root category last; English and German folder names alike
setLocale('en');
assert.deepEqual(['', 'numbers', 'architecture'].sort(compareFolders), ['architecture', 'numbers', '']);
assert.deepEqual(['', 'zahlen', 'architektur'].sort(compareFolders), ['architektur', 'zahlen', '']);
assert.deepEqual(['zahlen', 'processes', 'modelle'].sort(compareFolders), ['modelle', 'zahlen', 'processes']);
setLocale('de');
assert.deepEqual(['', 'zahlen', 'architektur'].sort(compareFolders), ['architektur', 'zahlen', '']);
assert.deepEqual(['numbers', 'processes', 'models'].sort(compareFolders), ['models', 'processes', 'numbers']);

// Tree: folders nested and sorted, root entries stay on top
const tree = folderTree([
  { file: 'components/numbers/kpi.plugin.yaml', item: 'kpi' },
  { file: 'components/status.plugin.yaml', item: 'status' },
  { file: 'components/architecture/c4.plugin.yaml', item: 'c4' },
  { file: 'components/architecture/internal/x.plugin.yaml', item: 'x' },
]);
assert.deepEqual(tree.items, ['status']);
assert.deepEqual(tree.children.map((c) => c.name), ['Architektur', 'Zahlen']);
assert.deepEqual(tree.children[0].items, ['c4']);
assert.equal(tree.children[0].children[0].folder, 'architecture/internal');
assert.equal(tree.children[0].children[0].name, 'Internal');
assert.deepEqual(tree.children[0].children[0].items, ['x']);

console.log('typePaths: ok');
