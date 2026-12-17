// Teams in graph diagrams: line in the box, link to the team's page, team of the group in filter and screen reader
// text, fields in the graph editor. Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { planRelinks } from '../src/core/linkCheck';
import { shownNode, skipReason, startHarness } from './a11y/harness';

// Moving the page of the team adapts its line in the diagram, like any link
{
  const text = '<flow>\n  A [@Shop]\n  [@Shop](Teams/Shop.md)\n</flow>\n';
  const out = planRelinks([{ at: 'a.md', now: 'a.md', text }], [{ from: 'Teams/Shop.md', to: 'Org/Shop.md' }]);
  assert.equal(out.get('a.md'), text.replace('Teams/Shop.md', 'Org/Shop.md'));
}

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`graphTeams: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Teams.md');
  fs.writeFileSync(path.join(h.root, 'Team-Shop.md'), '# Team Shop\n');
  fs.writeFileSync(file, '# Teams\n\n<c4-container>\n  [@Shop](Team-Shop.md)\n  System [@Shop]:\n    [API](Seiten.md): eins\n    DB [db, @Daten]\n  Job [@Shop]\n  API -> DB\n</c4-container>\n\n<states>\n  Neu [start, @Shop] -> Offen\n</states>\n');
  const page = await h.open('#/Teams.md', { mode: 'read' });
  const c4 = page.locator('sd-c4-container');
  await c4.locator('.sd-node').first().waitFor();
  const teams = await c4.evaluate((el) => Object.fromEntries(Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('.sd-node, .sd-group'), (n) => [n.dataset.id, n.querySelector('.sd-team')?.textContent ?? ''])));
  assert.deepEqual(teams, { System: 'Shop', API: '', DB: 'Daten', Job: 'Shop' }, 'drawn where it is written, no box for the line with the page');
  assert.equal(await page.locator('sd-states .sd-node .sd-team').count(), 0, 'none in a start point');
  assert.equal(await c4.locator('.sd-team a').count(), 2, 'linked at the group and at Job, "Daten" has no page');
  assert.match(await c4.locator('.sd-sr').innerText(), /API, .*Team Shop \(in System\)|API, .*team Shop \(in System\)/i);

  await c4.getByRole('button', { name: '@Shop' }).click();
  assert.deepEqual(await c4.evaluate((el) => Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('.sd-node.sd-tag-on'), (n) => n.dataset.id)), ['API', 'Job'], 'the filter knows the team of the group');

  await c4.locator('.sd-node', { hasText: 'Job' }).locator('.sd-team a').click();
  await page.waitForFunction(() => location.hash.includes('Team-Shop'));
  await page.context().close();

  // Graph editor: team, its page and the docs of an element or group, each a small change in the text
  const viz = path.join(h.root, 'Teams.viz');
  const start = '<c4-container id="t">\n  System [@Shop]:\n    API: eins\n  Job\n  API -> Job\n</c4-container>\n';
  fs.writeFileSync(viz, start);
  const edit = await h.open('#/Darstellungen/Diagramme.md', { locale: 'en' });
  await edit.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Teams.viz', start: 0 } })));
  await edit.locator(shownNode('API')).click();
  const field = (name: string) => edit.locator('aside[data-region="panel"]').getByLabel(name, { exact: true });
  const saved = async (text: string, what: string) => {
    const end = Date.now() + 15000;
    while (fs.readFileSync(viz, 'utf8') !== text && Date.now() < end) await edit.waitForTimeout(100);
    assert.equal(fs.readFileSync(viz, 'utf8'), text, what);
  };
  const set = async (name: string, value: string) => { await field(name).fill(value); await field(name).press('Tab'); };
  assert.equal(await field('Team').getAttribute('placeholder'), 'Shop (from the group)');
  assert.equal(await field('Page of the team (for the whole diagram)').count(), 0, 'no page without a team of its own');
  await set('Docs (page)', 'Seiten.md');
  let text = start.replace('API: eins', '[API](Seiten.md): eins');
  await saved(text, 'docs');
  await set('Team', '@Daten');
  text = text.replace('(Seiten.md): eins', '(Seiten.md) [@Daten]: eins');
  await saved(text, 'team, with or without the @');
  await set('Page of the team (for the whole diagram)', 'Team Shop.md');
  text = text.replace('  API -> Job\n', '  API -> Job\n  [@Daten](Team%20Shop.md)\n');
  await saved(text, 'page of the team, a space is encoded');
  await set('More tags (comma-separated)', 'pii');
  text = text.replace('[@Daten]: eins', '[@Daten, pii]: eins');
  await saved(text, 'other tags keep the team');
  // The source below the canvas suggests the teams of the diagram
  await edit.locator('.cm-line', { hasText: /^Job$/ }).click();
  await edit.keyboard.press('End');
  await edit.keyboard.type(' [@');
  await edit.keyboard.press('Control+Space');
  const hints = edit.locator('.cm-tooltip-autocomplete .cm-completionLabel');
  await hints.first().waitFor();
  assert.deepEqual((await hints.allInnerTexts()).sort(), ['@Daten', '@Shop']);
  await edit.context().close();
} finally {
  await h.close();
}
console.log('graphTeams: ok');
