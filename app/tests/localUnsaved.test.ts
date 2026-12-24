// The local editor with its real server, which has no versions: a text someone else wrote is never replaced without
// asking, and a file that cannot be read is not shown as empty (core/store.ts, core/localBackend.ts). The cases in detail:
// tests/libTextLoss.test.ts. Skipped without Chromium or dist/ (npm run build).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findRenderBrowser } from '../server/browser';
import { startHarness } from './a11y/harness';

if (!findRenderBrowser() || !fs.existsSync('dist/index.html')) { console.log('localUnsaved: skipped (no Chromium or no dist/)'); process.exit(0); }
const h = await startHarness(path.resolve('dist'), path.resolve('fixtures/handbook-en'));
try {
  fs.writeFileSync(path.join(h.root, 'Branch.md'), '# Branch\n\nText.\n');
  fs.writeFileSync(path.join(h.root, 'Closed.md'), '# Closed\n\nImportant.\n');
  fs.chmodSync(path.join(h.root, 'Closed.md'), 0o000);
  const file = path.join(h.root, 'Branch.md');
  const page = await h.open('#/Branch.md');
  const text = page.locator('main .cm-content');
  const conflict = page.locator('.toasts .toast').filter({ hasText: /in the meantime|inzwischen/ });
  const type = async (what: string) => { await text.locator('.cm-line').last().click(); await page.keyboard.press('Control+End'); await page.keyboard.type(what); };

  // A save failed, then the file changes (git pull)
  await text.getByText('Text.').waitFor();
  await page.waitForTimeout(500);
  await page.route('**/api/file?**', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, body: '{"error":"disk full"}' }) : r.continue()));
  await type('mine');
  await page.locator('.crumbs .save.unsaved').waitFor();
  await page.unroute('**/api/file?**');
  fs.writeFileSync(file, '# Branch\n\nPulled.\n');
  await conflict.waitFor();
  assert.equal(fs.readFileSync(file, 'utf8'), '# Branch\n\nPulled.\n');
  await text.getByText('mine').waitFor();
  await conflict.getByRole('button').nth(1).click();
  await text.getByText('Pulled.').waitFor();

  // Typed, deleted, and back with another text (git checkout)
  await page.waitForTimeout(600);
  await type('typed');
  fs.rmSync(file);
  await page.waitForTimeout(700);
  fs.writeFileSync(file, '# Branch\n\nOther branch.\n');
  await conflict.waitFor();
  assert.equal(fs.readFileSync(file, 'utf8'), '# Branch\n\nOther branch.\n');

  // A file nobody may read (root may read everything, e.g. in a container)
  if (process.getuid?.() !== 0) {
    await page.evaluate(() => { location.hash = '#/Closed.md'; });
    const closed = page.locator('main .empty');
    await closed.getByText(/EACCES/).waitFor();
    fs.chmodSync(path.join(h.root, 'Closed.md'), 0o644);
    // The change of the rights is noticed by itself in most cases; "Try again" is for the others
    await closed.getByRole('button').click({ timeout: 1500 }).catch(() => { /* already shown */ });
    await text.getByText('Important.').waitFor();
  }
} finally {
  await h.close();
}
console.log('localUnsaved: ok');
