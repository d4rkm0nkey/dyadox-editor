import assert from 'node:assert/strict';
import { parseInfo, parseLineList, parseLineRange, showLineNumbers, startsCollapsed, diffKind, findFences, fenceBody } from '../src/core/codeInfo';

// Language and options
assert.deepEqual(parseInfo(''), { lang: '', diff: false, marks: [] });
assert.deepEqual(parseInfo('ts'), { lang: 'ts', diff: false, marks: [] });
assert.deepEqual(parseInfo('csharp title="Program.cs" {3-5,9} lines collapse'),
  { lang: 'csharp', diff: false, marks: [3, 4, 5, 9], title: 'Program.cs', lines: true, collapse: true });
assert.equal(parseInfo('bash collapse=false').collapse, false);
assert.equal(parseInfo('bash collapse=true').collapse, true);
assert.equal(parseInfo('bash lines=false').lines, false);
assert.equal(parseInfo('bash').lines, undefined);
assert.equal(parseInfo("ts title='Mein Programm.ts'").title, 'Mein Programm.ts');
assert.equal(parseInfo('title="Program.cs"').lang, '');
assert.equal(parseInfo('title="Program.cs"').title, 'Program.cs');
// {…} directly attached to the language (as in VitePress)
assert.deepEqual(parseInfo('ts{1,3}').marks, [1, 3]);
assert.equal(parseInfo('ts{1,3}').lang, 'ts');
// diff with and without language
assert.deepEqual(parseInfo('diff ts'), { lang: 'ts', diff: true, marks: [] });
assert.deepEqual(parseInfo('diff'), { lang: 'diff', diff: true, marks: [] });
assert.equal(parseInfo('diff lines').lang, 'diff');
assert.equal(parseInfo('diff lines').lines, true);
// Unknown options do no harm
assert.equal(parseInfo('ts foo=bar').lang, 'ts');

// Line lists and ranges
assert.deepEqual(parseLineList('3-5,9'), [3, 4, 5, 9]);
assert.deepEqual(parseLineList('9, 3-4, 4'), [3, 4, 9]);
assert.deepEqual(parseLineList('5-3'), [3, 4, 5]);
assert.deepEqual(parseLineList('x,0,2'), [2]);
assert.equal(parseLineList('1-99999999').length, 10001);
assert.deepEqual(parseLineRange('40-72'), { from: 40, to: 72 });
assert.deepEqual(parseLineRange('40'), { from: 40, to: 40 });
assert.deepEqual(parseLineRange('40-'), { from: 40, to: Infinity });
assert.deepEqual(parseLineRange('72-40'), { from: 40, to: 72 });
assert.equal(parseLineRange('abc'), null);
assert.equal(parseLineRange(undefined), null);

// Defaults: from 16 lines on numbers and collapsed
assert.equal(showLineNumbers(parseInfo('ts'), 15), false);
assert.equal(showLineNumbers(parseInfo('ts'), 16), true);
assert.equal(showLineNumbers(parseInfo('ts lines'), 3), true);
assert.equal(showLineNumbers(parseInfo('ts lines=false'), 40), false);
assert.equal(startsCollapsed(parseInfo('ts'), 15), false);
assert.equal(startsCollapsed(parseInfo('ts'), 16), true);
assert.equal(startsCollapsed(parseInfo('ts collapse=false'), 40), false);
assert.equal(startsCollapsed(parseInfo('ts collapse'), 12), true);
// too short to collapse, even if requested
assert.equal(startsCollapsed(parseInfo('ts collapse'), 5), false);

// diff lines
assert.equal(diffKind('+ neu'), 'add');
assert.equal(diffKind('-alt'), 'del');
assert.equal(diffKind('+++ b/datei'), null);
assert.equal(diffKind('--- a/datei'), null);
assert.equal(diffKind(' gleich'), null);

// Finding fenced code
{
  const t = 'Text\n```ts title="a.ts"\nconst a = 1;\nconst b = 2;\n```\nmehr\n';
  const [f, ...rest] = findFences(t);
  assert.equal(rest.length, 0);
  assert.equal(f.from, 5);
  assert.equal(t.slice(f.from, f.openEnd), '```ts title="a.ts"');
  assert.equal(f.info, 'ts title="a.ts"');
  assert.equal(f.lineStarts.length, 2);
  assert.equal(t.slice(f.closeFrom, f.to), '```');
  assert.equal(fenceBody(t, f), 'const a = 1;\nconst b = 2;');
}
{
  // ~~~ and longer fences; ``` inside the content does not close a ````-block
  const t = '````md\n```\ninnen\n```\n````\n~~~\nx\n~~~';
  const fs = findFences(t);
  assert.equal(fs.length, 2);
  assert.equal(fenceBody(t, fs[0]), '```\ninnen\n```');
  assert.equal(fenceBody(t, fs[1]), 'x');
}
{
  // not closed: up to the end; empty block
  const t = '```\n```\n```js\na\nb';
  const fs = findFences(t);
  assert.equal(fs.length, 2);
  assert.equal(fs[0].lineStarts.length, 0);
  assert.equal(fenceBody(t, fs[0]), '');
  assert.equal(fs[1].closeFrom, -1);
  assert.equal(fenceBody(t, fs[1]), 'a\nb');
}
{
  // Offset and inline code with ``` do not count as a fence
  const t = '```a`b\nkein Block';
  assert.equal(findFences(t).length, 0);
  const [f] = findFences('```\nx\n```', 100);
  assert.equal(f.from, 100);
  assert.equal(f.lineStarts[0], 104);
}

console.log('codeInfo: ok');
