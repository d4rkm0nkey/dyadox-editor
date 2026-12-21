// The question "How do you want to write?" (core/writing.ts, ui/WritingDialog.vue) in the browser: asked once at the
// first start with Markdown preselected, the answer is the setting, Esc keeps it; the page menu switches as well.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`writing: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const stateFile = path.join(process.env.XDG_STATE_HOME!, 'dyadox', 'state.json');
  const settingsFile = path.join(process.env.XDG_CONFIG_HOME!, 'dyadox', 'settings.json');
  const readJson = (f: string) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) as Record<string, unknown> : {});
  const waitFor = async (f: () => boolean, what: string) => {
    for (let i = 0; i < 40 && !f(); i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(f(), what);
  };
  const fresh = () => fs.writeFileSync(stateFile, '{}');

  // First start: the question, Markdown preselected; axe in light and dark
  fresh();
  for (const dark of [false, true]) {
    const page = await h.open('#/Einstieg.md', { dark });
    const dialog = page.getByRole('dialog', { name: 'Wie möchtest du schreiben?' });
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('radio', { name: 'Markdown' }).isChecked(), true, 'Markdown is preselected');
    assert.equal(await dialog.getByRole('button', { name: 'Später entscheiden' }).count(), 0, 'no "later" locally');
    await page.waitForTimeout(400);
    const res = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    assert.deepEqual(res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), [], `axe, ${dark ? 'dark' : 'light'}`);
    await page.context().close();
  }

  // Choosing "Visual" with the keyboard and Continue: the setting is visual, the question is answered
  const page = await h.open('#/Einstieg.md');
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await dialog.getByRole('radio', { name: 'Visuell' }).isChecked(), true);
  await dialog.getByRole('button', { name: 'Weiter' }).click();
  await waitFor(() => readJson(settingsFile)['editor.writing'] === 'visual', 'visual is stored');
  await waitFor(() => readJson(stateFile)['writing.asked'] === true, 'the question counts as answered');
  assert.equal(await dialog.count(), 0);
  // The page menu switches back to Markdown
  await page.locator('main .more-wrap > button').click();
  await page.getByRole('menuitemradio', { name: 'Markdown' }).click();
  await waitFor(() => readJson(settingsFile)['editor.writing'] === undefined, 'Markdown, the default, is not written');
  await page.reload();
  await page.locator('main .cm-content').first().waitFor();
  await page.waitForTimeout(300);
  assert.equal(await page.getByRole('dialog').count(), 0, 'asked only once');
  await page.context().close();

  // Esc: closes, the setting stays, not asked again
  fresh();
  const esc = await h.open('#/Einstieg.md');
  await esc.getByRole('dialog').waitFor();
  await esc.keyboard.press('Escape');
  await waitFor(() => readJson(stateFile)['writing.asked'] === true, 'Esc answers the question');
  assert.equal(readJson(settingsFile)['editor.writing'], undefined);
  await esc.context().close();
  console.log('writing: ok');
} finally {
  await h.close();
}
