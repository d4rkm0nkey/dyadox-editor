// One content edge (--sd-gutter, editors/livePreview.ts): text starts on it, and so does the surface of a block that has
// one (code block, card, table line, diagram); the properties label too. Edit and read mode, readable width at 1440px.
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
# Heading

A paragraph.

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
    await page.context().close();
  }
  console.log('gutter: ok');
} finally {
  await h.close();
}
