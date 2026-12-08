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

A click into the table shows its text in a monospace font with the columns lined up. If you changed something there, Dyadox lines up the vertical bars in the text too when you leave the table.

## Quote and code

> Content over presentation: the docs say *what* applies.

```yaml
# Code blocks get syntax highlighting
name: example
```

## HTML in the middle of the text

Where Markdown is not enough, you write HTML: <mark>highlighted</mark>, <kbd>keys</kbd> or <span style="color: var(--doc-primary)">colored text in the theme color</span>. More on this under [Custom HTML](Visuals/Custom-HTML.md).
