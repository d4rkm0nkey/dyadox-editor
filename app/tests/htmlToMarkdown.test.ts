// HTML to Markdown (core/htmlToMarkdown.ts) on trees of core/htmlTree.ts: what Word, Google Docs, Confluence and
// browsers put on the clipboard becomes the Markdown one would have written; text never turns into syntax by accident.
import assert from 'node:assert/strict';
import { htmlToMarkdown } from '../src/core/htmlToMarkdown';
import { parseHtml } from '../src/core/htmlTree';

const md = (html: string) => htmlToMarkdown(parseHtml(html)).markdown;
const inline = (html: string) => htmlToMarkdown(parseHtml(html)).inline;

// The parser
assert.equal(md('<p>a &amp; b &lt;c&gt; &#228;&#x2014;&nbsp;x</p>'), 'a & b \\<c> ä— x');
assert.equal(md('<p>eins<p>zwei'), 'eins\n\nzwei', 'an open <p> ends at the next');
assert.equal(md('<ul><li>a<li>b</ul>'), '- a\n- b', 'an open <li> ends at the next');
assert.equal(md('<style>p{color:red}</style><p>x</p><script>alert(1)</script>'), 'x', 'no style or script text');
assert.equal(md('<html><head><title>T</title></head><body><!--StartFragment--><p>x</p><!--EndFragment--></body></html>'), 'x');

// Inline
assert.equal(md('<p>Die <b>Retoure</b> wird <i>schnell</i> <s>nie</s> mit <code>a`b</code> erstattet.</p>'),
  'Die **Retoure** wird *schnell* ~~nie~~ mit ``a`b`` erstattet.');
assert.equal(md('<p><b>fett </b>danach</p>'), '**fett** danach', 'spaces at the edge go outside the marks');
assert.equal(md('<p><b>a</b><b>b</b></p>'), '**ab**', 'adjacent bold merges');
assert.equal(md('<p><b>a<strong>b</strong></b></p>'), '**ab**', 'no nested bold');
assert.equal(md('<p><b> </b>x</p>'), 'x', 'empty formatting is dropped');
assert.equal(md('<p><a href="Seite.md">Seite</a> und <a href="https://x.de/a b">x</a> und <a href="javascript:alert(1)">y</a></p>'),
  '[Seite](Seite.md) und [x](<https://x.de/a b>) und y');
assert.equal(md('<p><a href="https://x.de"><b>fett</b></a></p>'), '[**fett**](https://x.de)');
assert.equal(md('<p>Zeile<br>neue Zeile</p>'), 'Zeile<br>neue Zeile');
assert.equal(md('<p><img src="https://x.de/a.png" alt="Logo"> <img src="data:image/png;base64,AAA" alt="eingebettet"></p>'),
  '![Logo](https://x.de/a.png) eingebettet', 'pictures in the clipboard keep only their description');
assert.equal(md('<p><u>unterstrichen</u> <span style="color:red">rot</span></p>'), 'unterstrichen rot');

// Text stays text
assert.equal(md('<p>2 * 3 = 6, [a] _b_ snake_case &lt;div&gt; ~~x~~</p>'), '2 \\* 3 = 6, \\[a\\] \\_b\\_ snake_case \\<div> \\~\\~x\\~\\~');
assert.equal(md('<p># kein Titel</p><p>- kein Punkt</p><p>1. keine Nummer</p><p>&gt; kein Zitat</p>'),
  '\\# kein Titel\n\n\\- kein Punkt\n\n1\\. keine Nummer\n\n\\> kein Zitat');

// Blocks
assert.equal(md('<h1>Titel</h1><h2><b>Ablauf</b></h2><p>Text</p><hr><blockquote><p>Zitat</p><p>zwei</p></blockquote>'),
  '# Titel\n\n## Ablauf\n\nText\n\n---\n\n> Zitat\n>\n> zwei');
assert.equal(md('<pre><code class="language-js">const a = 1;\n\nb()</code></pre>'), '```js\nconst a = 1;\n\nb()\n```');
assert.equal(md('<pre class="syntaxhighlighter-pre" data-syntaxhighlighter-params="brush: java; gutter: false">int a;</pre>'), '```java\nint a;\n```', 'Confluence code macro');
assert.equal(md('<ol start="3"><li>drei</li><li>vier<ul><li>innen</li></ul></li></ol>'), '3. drei\n4. vier\n   - innen');
assert.equal(md('<ul><li><p>Absatz</p></li><li><p>zwei</p></li></ul>'), '- Absatz\n- zwei', 'Google Docs: paragraphs in items');
assert.equal(md('<ul><li><input type="checkbox" checked> erledigt</li><li><input type="checkbox"> offen</li></ul>'), '- [x] erledigt\n- [ ] offen');

// Tables
assert.equal(md('<table><thead><tr><th>Name</th><th>Ort</th></tr></thead><tbody><tr><td><p>Anna</p><p>B.</p></td><td>Köln | Bonn</td></tr><tr><td colspan="2">beide</td></tr></tbody></table>'),
  '| Name | Ort |\n|---|---|\n| Anna<br>B. | Köln \\| Bonn |\n| beide | |');
assert.equal(md('<table><tr><td>a</td></tr><tr><td>b</td><td>c</td></tr></table>'), '| a | |\n|---|---|\n| b | c |', 'rows filled to the widest');

// Word: list paragraphs, its bullets hidden in mso-list:Ignore spans, headings bold, &nbsp; paragraphs
const word = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{margin:0}</style></head><body lang=DE>
<!--StartFragment--><h1><b><span style='font-size:16pt'>Kulanz bei Retouren<o:p></o:p></span></b></h1>
<p class=MsoNormal>Die <b>Retoure</b> wird erstattet.<o:p></o:p></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<p class=MsoListParagraphCxSpFirst style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol;mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span><![endif]>Erster Schritt<o:p></o:p></p>
<p class=MsoListParagraphCxSpMiddle style='mso-list:l0 level2 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>o<span>&nbsp; </span></span><![endif]>Unterpunkt<o:p></o:p></p>
<p class=MsoListParagraphCxSpLast style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>·<span>&nbsp; </span></span><![endif]>Zweiter Schritt<o:p></o:p></p>
<p class=MsoListParagraphCxSpFirst style='mso-list:l1 level1 lfo2'><![if !supportLists]><span style='mso-list:Ignore'>1.<span>&nbsp; </span></span><![endif]>Eins<o:p></o:p></p>
<p class=MsoListParagraphCxSpLast style='mso-list:l1 level1 lfo2'><![if !supportLists]><span style='mso-list:Ignore'>2.<span>&nbsp; </span></span><![endif]>Zwei<o:p></o:p></p>
<!--EndFragment--></body></html>`;
assert.equal(md(word), '# Kulanz bei Retouren\n\nDie **Retoure** wird erstattet.\n\n- Erster Schritt\n  - Unterpunkt\n- Zweiter Schritt\n\n1. Eins\n2. Zwei');

// Google Docs: everything in <b style="font-weight:normal">, formatting by style
const gdocs = '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:400">Die </span><span style="font-weight:700">Retoure</span><span style="font-weight:400;font-style:italic"> kommt</span></p><ul><li dir="ltr"><p dir="ltr"><span>Punkt</span></p></li></ul></b>';
assert.equal(md(gdocs), 'Die **Retoure** *kommt*\n\n- Punkt');

// One paragraph goes into the line at the cursor
assert.equal(inline('<span>nur <b>Text</b></span>'), true);
assert.equal(inline('<p>ein Absatz</p>'), true);
assert.equal(inline('<p>a</p><p>b</p>'), false);
assert.equal(inline('<h2>Titel</h2>'), false);

console.log('htmlToMarkdown: ok');
