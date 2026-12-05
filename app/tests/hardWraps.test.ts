import assert from 'node:assert/strict';
import { hardWraps } from '../src/core/hardWraps';
import { t, setLocale } from '../src/core/i18n/index';

const lines = (t: string) => hardWraps(t).map((w) => w.line);

// Break in the middle of a sentence in paragraph, list item and quote
assert.deepEqual(hardWraps('Ein Satz, der\nweitergeht.'), [{ line: 1, column: 14 }]);
assert.deepEqual(lines('- Punkt, der\n  weitergeht.'), [1]);
assert.deepEqual(lines('> Zitat, das\n> weitergeht.'), [1]);
assert.deepEqual(lines('Mit <kbd>Strg</kbd>+<kbd>S</kbd>\n<kbd>Enter</kbd> geht es.'), [1]);

// Intended: sentence end, two spaces, backslash, <br>
assert.deepEqual(lines('Erster Satz.\nZweiter Satz.'), []);
assert.deepEqual(lines('Frage?\n**Antwort:** ja.'), []);
assert.deepEqual(lines('Zeile mit Umbruch  \nweiter'), []);
assert.deepEqual(lines('Zeile mit Umbruch\\\nweiter'), []);
assert.deepEqual(lines('Zeile<br>\nweiter'), []);

// Front matter and horizontal rules
assert.deepEqual(lines('---\norder: [a, b, c]\ntitel: lang und ohne Punkt\n---\n\nText.'), []);
assert.deepEqual(lines('Text.\n\n---\nweiter ohne Leerzeile'), []);

// New blocks do not start as a continuation
assert.deepEqual(lines('Text\n- Liste\n- noch eine'), []);
assert.deepEqual(lines('Text\n# Titel'), []);
assert.deepEqual(lines('Text\n| a | b |'), []);
assert.deepEqual(lines('Text\n![Bild](x.viz)'), []);
assert.deepEqual(lines('Text\n\nnächster Absatz'), []);

// Code, components and diagrams stay line by line
assert.deepEqual(lines('```\nein langer\nCodeblock\n```'), []);
assert.deepEqual(lines('<flow>\n  A -> B\n  B -> C\n</flow>'), []);
assert.deepEqual(lines('<columns>\n  <card title="x">\n  Text, der\n  weitergeht\n  </card>\n</columns>\nDanach ein\nUmbruch.'), [7]);

// English text: breaks in the middle of a sentence are found, sentence ends with English quotes are not reported
assert.deepEqual(hardWraps('A sentence that\ncontinues.'), [{ line: 1, column: 16 }]);
assert.deepEqual(lines('- An item that\n  continues.'), [1]);
assert.deepEqual(lines('> A quote that\n> continues.'), [1]);
assert.deepEqual(lines('First sentence.\nSecond sentence.'), []);
assert.deepEqual(lines('He said "stop."\nThen he left.'), []);
assert.deepEqual(lines("She said 'go.'\nThen she left."), []);
assert.deepEqual(lines('She said ‘go.’\nThen she left.'), []);
assert.deepEqual(lines('He wrote “done!”\nThen he left.'), []);
assert.deepEqual(lines('Is it "ready?"\nYes.'), []);
// A quote without sentence punctuation before it is still a break in the middle of a sentence
assert.deepEqual(lines('The so-called "fix"\nbroke it.'), [1]);
assert.deepEqual(lines("It's the user's\nchoice."), [1]);

// Message for `superdoc check` in both UI languages
setLocale('de');
assert.match(t('content.hardWrap'), /^Zeilenumbruch mitten im Satz/); // i18n-ok
setLocale('en');
assert.match(t('content.hardWrap'), /^Line break in the middle of a sentence/);

console.log('hardWraps: ok');
