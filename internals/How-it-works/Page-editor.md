---
title: How the page editor hides Markdown
covers:
  - app/src/editors/livePreview.ts
  - app/src/editors/visual.ts
  - app/src/editors/hiddenSyntax.ts
---
# How the page editor hides Markdown

The page editor is a text editor in which some characters are not drawn. The file always contains plain Markdown, and there is no second form of it that it would have to be converted into and back. In the normal mode you see the Markdown of the line you are in. In the visual mode you do not see it, and the cursor has to walk around what is hidden.

## People want to write, not to see `**`

Somebody who writes docs wants to see the page, not its source. But the file has to stay Markdown, because it is read in Git, by agents and in other editors. So what you see and what is stored are two different things, and every key you press must be translated.

## A document model changes what nobody touched

Most editors of this kind have a model of their own: a tree of paragraphs, lists and bold words. Opening converts Markdown into the tree, saving converts it back. The way back has to choose: `*` or `-` for a list, one empty line or two, this table format or that one. So you correct one word, and the pull request shows twenty changed lines.

Dyadox hides instead of converting. The editor is [CodeMirror](https://codemirror.net), a code editor, with the Markdown text in it. A list of **decorations** tells it which characters to skip, which to draw bold and where to show a diagram in place of its source. If a decoration is wrong, something looks odd, but the text in the file is still right.

## One list for the eye and the cursor

[hiddenSyntax.ts](../../app/src/editors/hiddenSyntax.ts) goes through the syntax tree of the visible lines and returns what must not be seen. For `A **bold** word` the answer is two places:

```json
[{ "from": 2, "to": 4, "kind": "hide" }, { "from": 8, "to": 10, "kind": "hide" }]
```

Two parts of the editor use this list. The drawing leaves the characters out. In the visual mode, the cursor also jumps over them. If each had its own idea of what is hidden, the cursor would sometimes stand still although you pressed a key, because it is moving through characters you cannot see.

## Where is the end of a bold word?

On the screen, the end of the word *bold* is one place. In the file it is two: before the `**` and behind it. If you type there, should the new letter be bold? Dyadox decides it by where you come from. If you walk through the word to its end, the next letter is bold. If you come from the space behind it, the next letter is not bold. Compare the two blue points:

![The cursor stops at different places, depending on the direction](Page-editor/cursor.viz)

No state is needed for this. The cursor stands at position 8 or 10, and the next letter goes there, like in any text editor.

## Every key means something else

In the visual mode, the keys do what you expect from what you see. `|` is the cursor:

| You see | Key | In the file before | In the file after |
|---|---|---|---|
| The middle of a bold word | Enter | `A **bo\|ld** word` | `A **bo**` and, as a new paragraph, `**\|ld** word` |
| The start of the second part | Backspace | `A **bo**`, `\|**ld** word` | `A **bo\|ld** word` |
| One bold letter | Backspace | `A **b\|** word` | `A \| word` |
| The start of a heading | Backspace | `# \|Title` | `\|Title` |
| The middle of a link | Enter | `See [the pa\|ge](a.md) now` | `See [the page](a.md)`, then `\| now` |

The first two rows belong together: Enter closes the bold text and opens it again, and Backspace recognizes that and removes both. The third row avoids an empty `****`, which would suddenly be visible. In the last row, half a link would be useless, so the new paragraph begins after it.

## Diagrams are one large character

A diagram in the page is drawn in place of its source. For CodeMirror it is a widget, and a widget is like one large character. If the cursor stands at its edge, the block is selected. If you go inside (→), its source is shown and you can change it. In the visual mode this happens only if you choose “Edit as text”.

The drawing stays when you type elsewhere. After each change the editor makes new widgets for the whole page, and CodeMirror keeps the old drawing if the new widget has the same source. So a drawing can be older than the text above it, and a position that it remembered would be wrong. It asks for its position when you click.

A diagram also needs a moment to be drawn. Until then CodeMirror knows only the height of an empty box, and a click further down would hit the wrong line. So the editor observes the size of each widget and lets CodeMirror measure again when it changes.

## Clicks, heights and other people

**The page is open but nobody has clicked.** The cursor stands at the very start, and by the rules a code block at the top of the page would show its source. So blocks wait until you use the cursor for the first time ([engaged.ts](../../app/src/editors/engaged.ts)).

**Arrow up and down jump too far.** CodeMirror calculates with the height of lines. A diagram outside the window has only an estimated height, and the cursor landed many lines away. So its answer is used only if it is the next line, or the same one if a long line is wrapped. Otherwise the editor goes exactly one line further and stops at blocks.

**Something else moves the cursor**: a click, a search, or the change of another person. The rules must hold there too. So in the visual mode they are not only in the arrow keys but also in a filter that checks every change of the cursor, and moves it out of a place where it must not stand (`guard` in [visual.ts](../../app/src/editors/visual.ts)).

**You come back from a diagram.** The page editor is built anew, and the heights of the drawings are unknown again. So the editor remembers how far your line was from the top of the window, not the scroll position, and corrects this while the diagrams above grow ([viewMemory.ts](../../app/src/editors/viewMemory.ts)).

**You type right at the edge of a diagram.** A letter directly behind `</flow>` would break the block. In the visual mode it starts a new paragraph instead.

**Two people, two modes.** One sees Markdown, the other does not. Both make changes to the same text, so nothing has to be translated between them. If the cursor of one is at a place that is hidden for the other, it is shown at the next visible one.

## Limits

- The rules for keys apply to a cursor, not to a selection. Select a bold word with a double click, press Backspace, and `****` stays in the file and becomes visible.
- Two things are changed that you did not type. When you edit the source of a table and leave it, its columns are lined up. And in the local app, a file with Windows line endings gets Unix ones with your first change, so Git shows every line as changed.
- Formatting inside the text of a link is not hidden: `[**b** x](a.md)` shows its stars. Nothing is lost, it only looks odd.
- To measure a block again on a short page, the editor calls an internal function of CodeMirror (`setMustMeasure`). An update of CodeMirror can break that.

## In the code

| What | Where |
|---|---|
| What is hidden, what a line begins with | `hiddenSyntax`, `linePrefix` in [hiddenSyntax.ts](../../app/src/editors/hiddenSyntax.ts) |
| Drawing text and blocks | `inlinePlugin`, `blockField` in [livePreview.ts](../../app/src/editors/livePreview.ts) |
| Cursor and keys | `stepRight`, `enterAt`, `backspaceAt`, `settle` in [visual.ts](../../app/src/editors/visual.ts) |
| Tests | [visual.test.ts](../../app/tests/visual.test.ts) without a browser, [visualBrowser.test.ts](../../app/tests/visualBrowser.test.ts) with one |

What must always hold when you change this code:

- New syntax that is hidden goes into `hiddenSyntax`, never directly into the drawing.
- The functions for keys take a state and a position and return a change. So a test needs no browser.
- The blocks must be known before anything is drawn, because they change the height of the page. CodeMirror refuses them from a plugin with an error. So they live in a state field, and only the formatting inside lines may depend on what is visible.

Why no editor with a model: [decision 11](../Decisions/0011-the-visual-mode-is-the-same-editor-with-the-markdown-hidden.md).
