// Tables on a page: words stay whole (CodeMirror's line wrapping breaks anywhere, which squeezed a short column to a few
// letters), a token wider than the page scrolls inside the table, and tables and diagrams have the same place and size when
// editing and when reading, with and without the outline of the sections beside them (editors/MarkdownEditor.vue).
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`tableWidth: skipped (${skip})`);
  process.exit(0);
}

const long = 'A long sentence that fills the second column, so that the first one gets as little room as it can take. '.repeat(3);
const table = `| Mode | What for |\n|---|---|\n| **Reading** | ${long}|\n| **Editing** | ${long}|\n`;
const blocks = `${table}
<page-list from="Pages" columns="title, text"/>

<flow>
A[First step] -> B[Second step] -> C[Third step] -> D[Fourth step] -> E[Fifth step]
</flow>

<card title="Card">

${table}
</card>
`;
const PAGES: Record<string, string> = {
  'Sections.md': `Intro\n\n## One\n\n${blocks}\n## Two\n\nText\n\n## Three\n\nText\n`,
  'Plain.md': `Intro\n\n${blocks}`,
};
const token = 'x'.repeat(300);

const h = await startHarness(dist, path.resolve('fixtures/handbook-en'));
try {
  fs.mkdirSync(path.join(h.root, 'Pages'), { recursive: true });
  for (const [name, text] of Object.entries(PAGES)) fs.writeFileSync(path.join(h.root, name), text);
  fs.writeFileSync(path.join(h.root, 'Token.md'), `Intro\n\n| Name | Value |\n|---|---|\n| Key | ${token} |\n`);

  /** Place and size of the drawn blocks, and the words in table cells that break across lines. */
  const measure = async (name: string, mode: 'edit' | 'read', width: number) => {
    const page = await h.open(`#/${name}`, { mode, locale: 'en' });
    await page.setViewportSize({ width, height: 2400 });
    await page.waitForTimeout(800);
    // (no named functions in here: tsx would wrap them in a helper the page does not know)
    const r = await page.evaluate(() => {
      const content = document.querySelector('main .cm-content')!;
      const cells: Element[] = [];
      const queue: (Element | ShadowRoot)[] = [content];
      while (queue.length) {
        for (const e of queue.shift()!.querySelectorAll('*')) {
          if (e.matches('td, th')) cells.push(e);
          if (e.shadowRoot) queue.push(e.shadowRoot);
        }
      }
      const broken: string[] = [];
      for (const cell of cells) {
        const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
          for (const word of node.data.matchAll(/\p{L}+/gu)) {
            const range = document.createRange();
            range.setStart(node, word.index);
            range.setEnd(node, word.index + word[0].length);
            if (new Set([...range.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top))).size > 1) broken.push(word[0]);
          }
        }
      }
      const boxes = [...content.querySelectorAll('.cm-lp-tablewrap > div, .cm-lp-body > *')].map((e) => {
        const b = e.getBoundingClientRect();
        return [b.left, b.top, b.width, b.height].map(Math.round).join(' ');
      });
      const wrap = content.querySelector('.cm-lp-tablewrap')!;
      return { cells: cells.length, broken, boxes, scrolls: wrap.scrollWidth > wrap.clientWidth, page: content.scrollWidth <= content.clientWidth };
    });
    await page.context().close();
    return r;
  };

  for (const name of Object.keys(PAGES)) {
    for (const width of [1560, 1000]) {
      const [edit, read] = await Promise.all([measure(name, 'edit', width), measure(name, 'read', width)]);
      assert.ok(edit.cells > 8 && edit.boxes.length >= 4, `${name} ${width}: blocks are drawn (${edit.cells} cells, ${edit.boxes.length} blocks)`);
      assert.deepEqual([edit.broken, read.broken], [[], []], `${name} ${width}: words in tables stay whole`);
      assert.deepEqual(read.boxes, edit.boxes, `${name} ${width}: same place and size when reading and editing`);
    }
  }

  const wide = await measure('Token.md', 'edit', 1000);
  assert.ok(wide.scrolls && wide.page, 'a token wider than the page scrolls inside the table, not the page');
} finally {
  await h.close();
}
console.log('tableWidth: ok');
