// One content edge (--sd-gutter, editors/livePreview.ts): text starts on it, and so does the surface of a block that has
// one (code block, card, table line, diagram); the properties label too. Edit and read mode, readable width at 1440px.
// Text mode keeps that edge at the readable and the full width, its line numbers stand in the margin left of it; so does
// read mode with its outline of the sections, which stands in the margin right of the column.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`gutter: skipped (${skip})`);
  process.exit(0);
}

const doc = `---
status: offen
---
Intro, where the cursor starts: the line of the cursor shows its Markdown, so the heading must not be it.

# Heading

A paragraph.

> A quote.

\`\`\`js
const a = 1;
\`\`\`

<card title="Card">Card text.</card>

| Name | Value |
|---|---|
| A | 1 |

<flow>
A -> B
</flow>
`;

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  fs.writeFileSync(path.join(h.root, 'Edge.md'), doc);
  for (const mode of ['edit', 'read'] as const) {
    const page = await h.open('#/Edge.md', { mode });
    await page.setViewportSize({ width: 1440, height: 1200 });
    await page.waitForTimeout(800);
    // Left of the first glyph of a text, or of the first element matching a selector; also inside shadow roots
    // (no named functions in here: tsx would wrap them in a helper the page does not know)
    const edges = await page.evaluate(({ texts, boxes }) => {
      const all: Node[] = [];
      const queue: Node[] = [document.querySelector('main .cm-content')!];
      while (queue.length) {
        const n = queue.shift()!;
        all.push(n);
        if (n instanceof Element && n.shadowRoot) queue.push(n.shadowRoot);
        queue.push(...n.childNodes);
      }
      return Object.fromEntries([
        ...Object.entries(texts).map(([what, s]) => {
          const r = document.createRange();
          r.selectNodeContents(all.find((n) => n.nodeType === 3 && n.textContent!.includes(s))!);
          return [what, r.getClientRects()[0].left];
        }),
        ...Object.entries(boxes).map(([what, sel]) => [what, (all.find((n) => n instanceof Element && n.matches(sel)) as Element).getBoundingClientRect().left]),
      ]) as Record<string, number>;
    }, {
      texts: { paragraph: 'A paragraph', heading: 'Heading', properties: 'Metadaten' },
      boxes: { code: '.cm-lp-codeblock', card: '.card', table: 'table', diagram: '.sd-graph' },
    });
    for (const [what, x] of Object.entries(edges)) assert.ok(Math.abs(x - edges.paragraph) <= 1, `${mode}: ${what} on the text edge (${x} at ${edges.paragraph})`);
    // The quote bar (::before) stands on the text edge, its text 14-16 px to the right of it
    const quote = await page.evaluate(() => {
      const line = document.querySelector('main .cm-lp-quote')!;
      const r = document.createRange();
      r.selectNodeContents([...line.childNodes].find((n) => n.textContent!.includes('A quote'))!);
      return { bar: line.getBoundingClientRect().left + parseFloat(getComputedStyle(line, '::before').left), text: r.getClientRects()[0].left };
    });
    assert.ok(Math.abs(quote.bar - edges.paragraph) <= 1, `${mode}: quote bar on the text edge (${quote.bar} at ${edges.paragraph})`);
    assert.ok(quote.text - quote.bar >= 14 && quote.text - quote.bar <= 16, `${mode}: quote text 14-16 px right of the bar (${quote.text - quote.bar})`);
    await page.context().close();
  }
  for (const width of ['readable', 'full']) {
    fs.writeFileSync(path.join(h.root, 'Modes.md'), `---\nwidth: ${width}\n---\n\nA paragraph.\n\n## One\n\n## Two\n\n## Three\n`);
    const page = await h.open('#/Modes.md');
    await page.setViewportSize({ width: 1440, height: 1200 });
    const left: Record<string, number> = {};
    for (const [mode, button] of [['edit', 'Bearbeiten'], ['read', 'Lesen'], ['text', /^Text/]] as const) {
      await page.getByRole('group', { name: 'Ansicht' }).getByRole('button', { name: button, exact: mode !== 'text' }).click();
      await page.waitForTimeout(500);
      if (mode === 'read') assert.equal(await page.locator('main nav.outline').isVisible(), width === 'readable', `${width}: outline when reading`);
      left[mode] = await page.evaluate(() => {
        const r = document.createRange();
        r.selectNodeContents([...document.querySelectorAll('main .cm-line')].find((l) => l.textContent === 'A paragraph.')!);
        return r.getClientRects()[0].left;
      });
    }
    assert.ok(await page.locator('main .cm-lineNumbers').count(), `${width}: line numbers in text mode`);
    for (const mode of ['read', 'text']) assert.ok(Math.abs(left[mode] - left.edit) <= 1, `${width}: ${mode} on the text edge of edit (${left[mode]} at ${left.edit})`);
    await page.context().close();
  }
  // Only hidden keys (`width:`, blank line after the header as the width menu writes it): no properties line, the heading
  // stands where it does without a header. A visible key next to it: the line counts only that one.
  const heads: Record<string, string> = { 'Plain.md': '', 'Width.md': '---\nwidth: wide\n---\n\n', 'Mixed.md': '---\nstatus: offen\nwidth: wide\n---\n' };
  const top: Record<string, { y: number; props: string | null; status: string | null }> = {};
  for (const [f, head] of Object.entries(heads)) {
    fs.writeFileSync(path.join(h.root, f), `${head}# Heading\n\nA paragraph.\n`);
    const page = await h.open(`#/${f}`);
    await page.setViewportSize({ width: 1440, height: 1200 });
    await page.waitForTimeout(300);
    top[f] = await page.evaluate(() => ({
      // The cursor starts on the heading, which then shows its "#"
      y: [...document.querySelectorAll('main .cm-line')].find((l) => l.textContent!.replace(/^# /, '') === 'Heading')!.getBoundingClientRect().top,
      props: document.querySelector('main .cm-lp-props')?.textContent ?? null,
      status: document.querySelector('main .cm-lp-props-status')?.shadowRoot?.textContent ?? null,
    }));
    await page.context().close();
  }
  assert.equal(top['Width.md'].props, null, 'no properties line with only hidden keys');
  assert.ok(Math.abs(top['Width.md'].y - top['Plain.md'].y) <= 1, `heading as without a header (${top['Width.md'].y} vs ${top['Plain.md'].y})`);
  assert.equal(top['Mixed.md'].props, 'Metadaten1 Eintrag');
  assert.equal(top['Mixed.md'].status, 'offen', 'collapsed, the status stays visible');
  console.log('gutter: ok');
} finally {
  await h.close();
}
