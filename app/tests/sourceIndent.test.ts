import assert from 'node:assert/strict';
import { dedentSource, reindentSource } from '../src/editors/sourceIndent';

const round = (raw: string) => { const v = dedentSource(raw); return reindentSource(v.text, v); };

// the usual case: content two spaces under the tag, closing tag at the start of the line
const raw = '\n  Kundin [person]: kauft\n\n  Lumora:\n    Web-Shop\n  Kundin -> Web-Shop\n';
const v = dedentSource(raw);
assert.equal(v.indent, '  ');
assert.equal(v.text, 'Kundin [person]: kauft\n\nLumora:\n  Web-Shop\nKundin -> Web-Shop', 'shown relative to the tag, without the empty first and last line');
assert.equal(v.offset, 1, 'line 0 of the editor is line 1 of the raw text');
assert.equal(round(raw), raw, 'unchanged text is written back unchanged');

// an edit gets the frame and the indentation back, also a new line at the end
assert.equal(reindentSource('Kundin [person]: kauft\nNeu -> Kundin', v), '\n  Kundin [person]: kauft\n  Neu -> Kundin\n');

// Enter inside a group: the new line holds only whitespace, its column stays while typing
const typed = reindentSource('Lumora:\n  ', v);
assert.equal(typed, '\n  Lumora:\n    \n');
assert.equal(dedentSource(typed).text, 'Lumora:\n  ', 'shown again with the cursor column');

// the closing tag is indented (component inside an indented block): its indentation stays
const nested = '\n    A -> B\n    C\n  ';
const n = dedentSource(nested);
assert.equal(n.text, 'A -> B\nC');
assert.equal(n.tail, '  ');
assert.equal(round(nested), nested);
assert.equal(reindentSource('A -> B\nC\nD', n), '\n    A -> B\n    C\n    D\n  ');

// content on the line of the tag stays as it is and is not dedented
assert.equal(dedentSource('A -> B').text, 'A -> B');
assert.equal(dedentSource('A -> B').offset, 0);
assert.equal(round('A -> B'), 'A -> B');
const sameLine = dedentSource('A -> B\n  C\n');
assert.equal(sameLine.text, 'A -> B\nC');
assert.equal(round('A -> B\n  C\n'), 'A -> B\n  C\n');

// no common indentation: nothing to take away
assert.equal(dedentSource('\nA\n  B\n').text, 'A\n  B');

// tabs and spaces only match as far as they agree
assert.equal(dedentSource('\n\tA\n  B\n').indent, '');
assert.equal(dedentSource('\n\tA\n\t\tB\n').text, 'A\n\tB');

// empty component: nothing shown, nothing added
const empty = dedentSource('\n', '  ');
assert.equal(empty.text, '');
assert.equal(reindentSource('', empty), '\n');
assert.equal(reindentSource('A', empty), '\n  A\n', 'the fallback keeps what is typed indented');
assert.equal(round(''), '');

console.log('sourceIndent: ok');
