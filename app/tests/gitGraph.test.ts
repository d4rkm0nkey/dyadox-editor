// Git graph: shorthand → branches and commits with errors and warnings (plugins/gitGraph/model.ts), and the drawing in both
// directions without a browser (texts measured by their length).
import assert from 'node:assert/strict';
import { parseGitGraph } from '../src/plugins/gitGraph/model';
import { drawGitGraph } from '../src/plugins/gitGraph/gitGraph';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

setLocale('en');
setDocLang('en');

/** "kind branch:message [tags] <parents" per commit */
const show = (raw: string) => {
  const g = parseGitGraph(raw);
  return g.commits.map((c) => `${c.kind} ${g.branches[c.branch].name}:${c.message}${c.tags.length ? ` [${c.tags.join('|')}]` : ''} <${c.parents.join(',')}`);
};
const errors = (raw: string) => parseGitGraph(raw).errors.map((e) => `${e.line + 1} ${e.message}`);
const warnings = (raw: string) => parseGitGraph(raw).warnings.map((e) => `${e.line + 1} ${e.message}`);

const FLOW = `
  # a comment
  main: Initial commit [v1.0]
  main -> develop
  develop: feat: a -> b
  develop:
  // another one
  develop -> main: Release [v1.1, stable]
  main: Fix login
  main --> develop: Fix login
  main --> develop [x]`;

assert.deepEqual(show(FLOW), [
  'commit main:Initial commit [v1.0] <',
  'commit develop:feat: a -> b <0',
  'commit develop: <1',
  'merge main:Release [v1.1|stable] <0,2',
  'commit main:Fix login <3',
  'pick develop:Fix login <2',
  'pick develop:Fix login [x] <5',
], 'an arrow after the first colon belongs to the message, "a -> b" creates b or merges into it');
assert.deepEqual(errors(FLOW), []);
assert.deepEqual(warnings(FLOW), []);
{
  const g = parseGitGraph(FLOW);
  assert.deepEqual(g.branches.map((b) => [b.name, b.base]), [['main', null], ['develop', 0]]);
  assert.deepEqual(g.commits.filter((c) => c.kind === 'pick').map((c) => [c.from, c.picked]), [[0, 4], [0, 4]], 'without a message the last commit is taken');
}

// The first line creates a branch: the one it comes from gets a commit without a text
assert.deepEqual(show('main -> develop\ndevelop: A'), ['commit main: <', 'commit develop:A <0']);
// Tags behind the target and behind the message; names with slashes, dots and spaces
assert.deepEqual(show('main: A\nmain -> release/1.0\nrelease/1.0: B\nrelease/1.0 -> main [v1]\nmain -> my branch\nmy branch: C'),
  ['commit main:A <', 'commit release/1.0:B <0', 'merge main: [v1] <0,1', 'commit my branch:C <2']);

// Errors name the line and say what to write
assert.deepEqual(errors('main: A\ndevelop: B'), ['2 no branch "develop" yet. A line before creates it: "main -> develop"']);
assert.deepEqual(errors('main: A\nx -> main'), ['2 no branch "x" yet. A line before creates it: "main -> x"']);
assert.deepEqual(errors('main: A\nmain --> x'), ['2 no branch "x" yet. A line before creates it: "main -> x"']);
assert.deepEqual(errors('main: A\nmain -> main'), ['2 "main" cannot be merged into itself']);
assert.match(errors('main: A\nmain -> x: Start')[0], /^2 this line creates the branch "x"/);
assert.deepEqual(errors('main: A\nmain -> x\nx: B\nmain --> x: Nope'), ['4 no commit "Nope" on "main"']);
assert.match(errors('main: A\njust text')[0], /^2 "just text" is neither a commit/);
assert.match(errors('main: A\nmain ->')[0], /^2 /);
// Warnings: nothing wrong with the format, but hardly meant
assert.deepEqual(warnings('main: A\nmain -> x\nx -> main'), ['2 no commit on the branch "x"', '3 nothing to merge: "main" already contains everything from "x"']);
assert.deepEqual(warnings('main: A\nmain -> x\nx: B\nx -> main\nmain: C\nx -> main'), ['6 nothing to merge: "main" already contains everything from "x"']);

// German messages
setLocale('de');
assert.match(errors('main: A\ndevelop: B')[0], /Den Branch „develop“ gibt es noch nicht/); // i18n-ok
setLocale('en');

// Drawing: one dot per commit, its step, one lane per branch; nothing outside the picture
const measure = (s: string, size: number) => s.length * size * 0.55;
for (const dir of ['lr', 'tb'] as const) {
  const g = parseGitGraph(FLOW + '\n  main -> empty');
  const d = drawGitGraph(g, dir, 700, measure);
  const dots = [...d.svg.matchAll(/<circle class="dot" cx="([\d.]+)" cy="([\d.]+)"/g)].map((m) => ({ x: +m[1], y: +m[2] }));
  assert.equal(dots.length, g.commits.length, dir);
  assert.deepEqual([...d.svg.matchAll(/<g class="(?:commit|merge|pick)[^>]*data-step="(\d+)"/g)].map((m) => +m[1]), g.commits.map((_, i) => i + 1), `${dir}: one step per commit, in order`);
  const along = dots.map((p) => (dir === 'lr' ? p.x : p.y)), across = dots.map((p) => (dir === 'lr' ? p.y : p.x));
  assert.ok(along.every((v, i) => !i || v > along[i - 1]), `${dir}: later commits further along`);
  assert.equal(new Set(across).size, 2, `${dir}: one lane per branch`);
  for (const m of d.svg.matchAll(/ d="([^"]+)"/g)) {
    const n = m[1].match(/-?[\d.]+/g)!.map(Number);
    assert.ok(n.every((v, i) => Number.isFinite(v) && v >= 0 && v <= (i % 2 ? d.h : d.w)), `${dir}: ${m[1]} within ${d.w} × ${d.h}`);
  }
  for (const b of g.branches) assert.ok(d.svg.includes(`>${b.name}</text>`), `${dir}: ${b.name}`);
  // the message of a commit with < or & is text
  assert.ok(drawGitGraph(parseGitGraph('main: a <b> & c'), dir, 700, measure).svg.includes('a &lt;b&gt; &amp; c'));
}
{
  // A cherry-pick of an older commit leaves right after it, not after the last one on its branch
  const g = parseGitGraph('main: A\nmain -> x\nx: B\nmain: Fix\nmain: C\nmain: D\nmain --> x: Fix');
  const { svg } = drawGitGraph(g, 'lr', 900, measure);
  const fix = +/data-i="2"><circle class="dot" cx="([\d.]+)"/.exec(svg)![1], next = +/data-i="3"><circle class="dot" cx="([\d.]+)"/.exec(svg)![1];
  const turn = +/class="road pick[^>]* d="M[\d.]+ [\d.]+ L([\d.]+)/.exec(svg)![1];
  assert.ok(turn > fix && turn < next, `${fix} < ${turn} < ${next}`);
}
{
  // Six branches: the first color stays with the first branch
  const svg = drawGitGraph(parseGitGraph(['main: A', ...[1, 2, 3, 4, 5].flatMap((n) => [`main -> b${n}`, `b${n}: x`])].join('\n')), 'tb', 700, measure).svg;
  assert.deepEqual([...svg.matchAll(/<g class="commit (b\d)"/g)].map((m) => m[1]), ['b0', 'b1', 'b2', 'b3', 'b1', 'b2']);
}
console.log('gitGraph ok');
