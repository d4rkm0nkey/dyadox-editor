import assert from 'node:assert/strict';
import { isStart, inStartDir, pageDir, pageTitle, HIDDEN_ROOT, START_FILE, START_DIR } from '../src/core/start';
import { attachmentDir, isAttachment, suggestPath } from '../src/core/media';
import { titleOf } from '../src/core/search';

// Only README.md in the root folder is the start page
assert.equal(isStart('README.md'), true);
assert.equal(isStart('Architektur/README.md'), false);
assert.equal(isStart(undefined), false);

// Own folder of the start page, otherwise X.md → X/
assert.equal(pageDir(START_FILE), START_DIR);
assert.equal(pageDir('Retoure.md'), 'Retoure');
assert.equal(pageDir('Retoure/Gutschrift.md'), 'Retoure/Gutschrift');
assert.equal(attachmentDir('README.md'), 'README');
assert.equal(attachmentDir('Retoure.md'), 'Retoure');

// Recognizing the folder of the start page
assert.equal(inStartDir('README'), true);
assert.equal(inStartDir('README/bild.png'), true);
assert.equal(inStartDir('READMEX/bild.png'), false);

// Name in the app
assert.equal(pageTitle('README.md'), 'Start');
assert.equal(pageTitle('Retoure.md'), 'Retoure');
assert.equal(titleOf('README.md'), 'Start');
assert.equal(titleOf('Architektur/README.md'), 'README');

// Hidden in the tree: start page and its folder
assert.ok(HIDDEN_ROOT.has('README.md') && HIDDEN_ROOT.has('README'));
// and the project settings, which the settings dialog edits
assert.ok(HIDDEN_ROOT.has('dyadox.yaml'));
assert.equal(suggestPath({ page: 'README.md', text: '## So geht es\n', pos: 14, name: 'image.png', taken: () => false }), 'README/so-geht-es.png');
assert.equal(isAttachment('README/so-geht-es.png', (p) => p === 'README.md'), true);

console.log('start: ok');
