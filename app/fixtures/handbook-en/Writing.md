# Writing

## Markdown, but without the clutter of symbols

You write perfectly normal Markdown. You only see the characters (`**`, `#`, `- [ ]`) in the line where the cursor is. Everywhere else you see the result: **bold**, *italic*, ~~strikethrough~~, `code` and [links](Getting-started.md).

## Formatting

Three ways lead to the same goal:

1. **Toolbar** at the top of the editor.
2. **Select text**: a small menu appears right at the text.
3. **Keyboard shortcuts**:

| Shortcut | Effect |
|---|---|
| <kbd>Ctrl</kbd>+<kbd>B</kbd> / <kbd>I</kbd> | bold / italic |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>X</kbd> | strikethrough |
| <kbd>Ctrl</kbd>+<kbd>E</kbd> | code (as a block for several lines) |
| <kbd>Ctrl</kbd>+<kbd>1</kbd> … <kbd>3</kbd>, <kbd>Ctrl</kbd>+<kbd>0</kbd> | heading 1–3, normal text |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>8</kbd> / <kbd>7</kbd> / <kbd>9</kbd> | bullet list / numbered / tasks |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>K</kbd> | insert link |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>G</kbd> | insert table (G as in grid) |
| <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>D</kbd> | insert diagram |

## The slash menu

Type a slash `/` at the **start of a line**. A list appears with everything you can insert: headings, lists, tables, code blocks and all diagram types. Typing on filters:

- `/tab` → table
- `/c4` → C4 diagram
- `/time` → timeline

<card title="Try it" tone="success">
Go to the empty line below this card, type <code>/kpi</code> and press <kbd>Enter</kbd>.
</card>



## Tasks

- [x] Task lists are normal Markdown lists
- [ ] A click on the box checks it off
- [ ] This is saved immediately as well

## Tables

| Column | Column | Column |
|---|---|---|
| Tables | are | drawn |
| and stay | readable | in the text |

Click into a cell and just type. <kbd>Tab</kbd> and <kbd>Shift</kbd>+<kbd>Tab</kbd> move to the next or previous cell, <kbd>Enter</kbd> goes one row down; in the last cell or row this adds a new row. <kbd>Esc</kbd> takes you back to the text. With the keyboard you get in like this: arrow keys up to the table, then <kbd>Tab</kbd>. Bold, links and code are written in the cell as Markdown.

When you move the mouse over the table, small handles appear at the left of the row and above the column. They open a menu to insert, move and delete rows and columns; in a cell <kbd>Shift</kbd>+<kbd>F10</kbd> opens the same menu. Every step can be undone with <kbd>Ctrl</kbd>+<kbd>Z</kbd>.

The button with the angle brackets at the bottom right shows the text of the table. There the columns stand one below the other in a monospace font; if you changed something, Dyadox lines up the vertical bars in the text too when you leave the table.

## Quote and code

> Content over presentation: the docs say *what* applies.

```yaml
# Code blocks get syntax highlighting
name: example
```

## HTML in the middle of the text

Where Markdown is not enough, you write HTML: <mark>highlighted</mark>, <kbd>keys</kbd> or <span style="color: var(--doc-primary)">colored text in the theme color</span>. More on this under [Custom HTML](Visuals/Custom-HTML.md).
