// A drag the system cancels (pointercancel) ends cleanly in the drawings of the plugins too: graph (move an element,
// connect, selection frame), grid views (Kanban card, matrix point) and sequence (message). Nothing is saved, nothing
// of the drag stays on screen, and the release afterwards changes nothing.
// Each part is checked on its own; the failures are listed together at the end.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from 'playwright-core';
import { shownNode, skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`pluginDragCancel: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
const failures: string[] = [];
// The mouse of Playwright's Chromium has pointer id 1
const cancel = (at: Locator) => at.dispatchEvent('pointercancel', { pointerId: 1, isPrimary: true, bubbles: true, composed: true });
const files = () => {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p); else if (/\.(viz|json|md)$/.test(e.name)) out[p] = fs.readFileSync(p, 'utf8');
    }
  };
  walk(h.root);
  return out;
};
/** Opens `text` as its own file in the type's editor. */
const openFile = async (page: Page, name: string, text: string) => {
  fs.writeFileSync(path.join(h.root, name), text);
  await page.evaluate((f) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: f, start: 0 } })), name);
};
// the preview draws again right after opening: wait until the element stays
const box = async (page: Page, l: Locator) => {
  let b = await l.boundingBox();
  for (let i = 0; i < 20 && !b; i++) { await page.waitForTimeout(100); b = await l.boundingBox(); }
  return b!;
};
/**
 * Presses on `from`, drags to `to`, cancels on `cancelOn`, checks `leftover` (nothing of the drag on screen), then moves on
 * and releases: no file may change, then `after` checks the screen.
 */
async function cancelledDrag(name: string, page: Page, o: { from: { x: number; y: number }; to: { x: number; y: number }; cancelOn: Locator; leftover: () => Promise<string | null>; after?: () => Promise<string | null> }) {
  try {
    const before = files();
    await page.mouse.move(o.from.x, o.from.y);
    await page.mouse.down();
    await page.mouse.move(o.to.x, o.to.y, { steps: 8 });
    await cancel(o.cancelOn);
    await page.waitForTimeout(100);
    const left = await o.leftover();
    if (left) failures.push(`${name}: after the cancel ${left}`);
    await page.mouse.move(o.to.x + 10, o.to.y + 10, { steps: 2 });
    await page.mouse.up();
    await page.waitForTimeout(1200);
    const now = files();
    const changed = Object.keys({ ...before, ...now }).filter((f) => before[f] !== now[f]).map((f) => path.relative(h.root, f));
    if (changed.length) failures.push(`${name}: the release after the cancel saved ${changed.join(', ')}`);
    const after = await o.after?.();
    if (after) failures.push(`${name}: ${after}`);
  } catch (e) {
    failures.push(`${name}: ${(e as Error).message.split('\n')[0]}`);
  }
}
const count = async (page: Page, sel: string, what: string) => ((await page.locator(sel).count()) ? what : null);

try {
  // ------------------------------------------------------------------------------------------- graph
  {
    const page = await h.open('#/Darstellungen/Diagramme.md');
    await openFile(page, 'Cancel.viz', '<flow id="c">\n  A -> B\n  C\n</flow>\n');
    const node = (id: string) => page.locator(shownNode(id));
    await node('C').waitFor();
    await page.waitForTimeout(500);

    // Move an element: it goes back to its place
    const a = await box(page, node('A'));
    await cancelledDrag('graph move', page, {
      from: { x: a.x + a.width / 2, y: a.y + a.height / 2 }, to: { x: a.x + a.width / 2 + 160, y: a.y + a.height / 2 + 90 },
      cancelOn: node('A'),
      leftover: async () => (await count(page, '.ge .sd-dragging', 'an element still shows as dragged')) ?? (await count(page, '.ge .sd-guide', 'a guide is still shown')),
      after: async () => { const b = await box(page, node('A')); return Math.abs(b.x - a.x) > 2 || Math.abs(b.y - a.y) > 2 ? `A is not back in its place (${a.x},${a.y} → ${b.x},${b.y})` : null; },
    });

    // Connect: no line stays, the release on C adds no connection
    await node('A').hover();
    const handle = node('A').locator('.sd-connect-right');
    const hb = await box(page, handle), c = await box(page, node('C'));
    await cancelledDrag('graph connect', page, {
      from: { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 }, to: { x: c.x + c.width / 2, y: c.y + c.height / 2 },
      cancelOn: handle,
      leftover: async () => (await count(page, '.ge .sd-connect-line', 'the dashed line is still shown')) ?? (await count(page, '.ge .sd-drop', 'a target is still outlined')),
    });

    // Selection frame from the empty canvas below the drawing: no frame stays, the selection stays as it was
    await page.locator('.ge .canvas').click({ position: { x: 5, y: 5 } });
    // The click clears the selection when the drawing is drawn again: wait for it, or the check below compares with a stale one
    await page.locator('.ge .sd-node.sd-selected').first().waitFor({ state: 'detached' });
    const selection = () => page.locator('.ge .sd-node.sd-selected').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id).sort().join());
    const selBefore = await selection();
    const wrap = await box(page, page.locator('.ge .sd-graph:not([style*="visibility: hidden"])'));
    const cv = await box(page, page.locator('.ge .canvas'));
    const below = Math.min(wrap.y + wrap.height + 40, cv.y + cv.height - 10);
    await cancelledDrag('graph frame', page, {
      from: { x: wrap.x + 4, y: below }, to: { x: a.x + a.width / 2, y: a.y + a.height / 2 },
      cancelOn: page.locator('.ge .sd-graph:not([style*="visibility: hidden"])'),
      leftover: () => count(page, '.ge .sd-rubber', 'the frame is still shown'),
      after: async () => { const now = await selection(); return now !== selBefore ? `the release after the cancel changed the selection ("${selBefore}" → "${now}")` : null; },
    });
    await page.context().close();
  }

  // ------------------------------------------------------------------------------------------- grid views
  {
    const page = await h.open('#/Darstellungen/Planung.md');
    await openFile(page, 'Kanban.viz', '<kanban columns="todo, doing, done">\n  Plan [todo]\n  Tests [doing]\n</kanban>\n');
    const card = page.locator('.pe .pv .st', { hasText: 'Tests' });
    await card.waitFor();
    const cb = await box(page, card), done = await box(page, page.locator('.pe .pv .col[data-drop="done"]'));
    await cancelledDrag('kanban card', page, {
      from: { x: cb.x + cb.width / 2, y: cb.y + cb.height / 2 }, to: { x: done.x + done.width / 2, y: done.y + done.height / 2 },
      cancelOn: card,
      leftover: async () => (await count(page, '.pe .pv .st.moving', 'the card still shows as dragged')) ?? (await count(page, '.pe .pv .drop', 'a column is still outlined'))
        ?? ((await card.evaluate((e) => (e as HTMLElement).style.transform)) ? 'the card is still shifted' : null),
    });

    await openFile(page, 'Matrix.viz', '<matrix x="Effort" y="Value">\n  Upload: 3; 4\n</matrix>\n');
    const point = page.locator('.pe .pv g[data-line="1"]');
    await point.locator('circle').waitFor();
    const pb = await box(page, point.locator('circle'));
    await cancelledDrag('matrix point', page, {
      from: { x: pb.x + pb.width / 2, y: pb.y + pb.height / 2 }, to: { x: pb.x + 120, y: pb.y - 80 },
      cancelOn: point,
      leftover: async () => ((await point.getAttribute('transform')) ? 'the point is still shifted' : null),
    });
    await page.context().close();
  }

  // ------------------------------------------------------------------------------------------- sequence
  {
    const page = await h.open('#/Darstellungen/Sequenz.md');
    await openFile(page, 'Seq.viz', '<sequence>\n  Shop -> API: reserve\n  API -> DB: read\n  API --> Shop: ok\n</sequence>\n');
    const msg = (line: number) => page.locator(`.pe .pv sd-sequence g.msg[data-line="${line}"]`);
    await msg(3).waitFor();
    const m = await box(page, msg(3).locator('.m-line')), first = await box(page, msg(1).locator('.m-line'));
    await cancelledDrag('sequence message', page, {
      from: { x: m.x + m.width / 2, y: m.y + m.height / 2 }, to: { x: m.x + m.width / 2, y: first.y - 10 },
      cancelOn: msg(3),
      leftover: async () => ((await msg(3).getAttribute('transform')) ? 'the message is still shifted' : null),
    });
    await page.context().close();
  }

  assert.deepEqual(failures, [], `cancelled drags left traces:\n  ${failures.join('\n  ')}`);
  console.log('pluginDragCancel ok');
} finally {
  await h.close();
}
