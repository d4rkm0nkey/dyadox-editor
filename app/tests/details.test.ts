// Collapsible sections (<details>): transparent in the scanner (core/scan.ts readDetails), checks for
// `dyadox check` (core/detailsCheck.ts) and line breaks in the content (core/hardWraps.ts).
import assert from 'node:assert/strict';
import { segment, readDetails } from '../src/core/scan';
import { detailsProblems } from '../src/core/detailsCheck';
import { lineCol } from '../src/core/linkCheck';
import { hardWraps } from '../src/core/hardWraps';

const segs = (t: string) => segment(t, (n) => n === 'flow').map((s) => [s.kind, s.kind === 'html' ? s.details?.role ?? '' : '', t.slice(s.start, s.end)]);

// Head and </details> are HTML, the content Markdown, components inside stay components
assert.deepEqual(segs('Vorher\n\n<details>\n<summary>Mehr</summary>\n\nText **x**\n\n<flow>\nA -> B\n</flow>\n\n</details>\nDanach\n'), [
  ['md', '', 'Vorher\n\n'], ['html', 'open', '<details>\n<summary>Mehr</summary>\n'], ['md', '', '\nText **x**\n\n'],
  ['plugin', '', '<flow>\nA -> B\n</flow>\n'], ['md', '', '\n'], ['html', 'close', '</details>\n'], ['md', '', 'Danach\n'],
]);
// Nested, <summary> on the same line, open
assert.deepEqual(segs('<details open><summary>A</summary>\n\n<details>\n<summary>B</summary>\n\ninnen\n\n</details>\n\n</details>\n').map((s) => s[1]),
  ['open', '', 'open', '', 'close', '', 'close']);
// </details> in a code block does not count
assert.deepEqual(segs('<details>\n\n```html\n</details>\n```\n\n</details>\n'), [
  ['html', 'open', '<details>\n'], ['md', '', '\n```html\n</details>\n```\n\n'], ['html', 'close', '</details>\n'],
]);
// Everything on one line: ordinary HTML block
assert.deepEqual(segs('<details><summary>A</summary>kurz</details>\nx\n'), [['html', '', '<details><summary>A</summary>kurz</details>\n'], ['md', '', 'x\n']]);
// Still without </details> (while typing): head is HTML, the rest Markdown
assert.deepEqual(segs('<details>\n<summary>offen</summary>\n\nText\n').map((s) => s[0]), ['html', 'md']);

const dt = '<details open>\n  <summary> Log </summary>\n\nx\n</details>\n';
const d = readDetails(dt, 0)!;
assert.deepEqual([d.summary, d.open, d.headEnd, d.closeStart, d.closeEnd], ['Log', true, dt.indexOf('\n\nx') + 1, dt.indexOf('</details>'), dt.length]);
assert.equal(readDetails('<details>\n\nx\n', 0)!.closeStart, -1);
assert.equal(readDetails('<detailsx>\n', 0), null);

// check
const codes = (t: string) => detailsProblems(t).map((p) => `${lineCol(t, p.from).line}:${p.code}`);
assert.deepEqual(codes('<details>\n<summary>A</summary>\n\nText\n\n</details>\n'), []);
assert.deepEqual(codes('# T\n\n<details>\n<summary>A</summary>\nText\n</details>\n'), ['5:details-blank-line']);
assert.deepEqual(codes('<details>\n\nText\n\n</details>\n'), ['1:details-summary']);
assert.deepEqual(codes('<details>\n<summary>A</summary>\n\nText\n'), ['1:details-unclosed']);
assert.deepEqual(codes('<details>\n<summary>A</summary>\n</details>\n'), ['1:details-empty']);
assert.deepEqual(codes('```md\n<details>\n```\n'), []);

// Line breaks: the content is checked, head and end are not
assert.deepEqual(hardWraps('<details>\n<summary>Mehr</summary>\n\nEin Satz der\nweitergeht.\nOhne Punkt\n</details>\nDanach\n'), [{ line: 4, column: 13 }]);

console.log('details: ok');
