# Keyboard

Every action in Dyadox is a command. You reach every command by keyboard; the mouse is never needed. After a mouse click, Dyadox briefly shows at the bottom which shortcut would have done the same.

<card title="On the Mac" tone="info">
This handbook writes the shortcuts for Windows and Linux. On the Mac: <kbd>Ctrl</kbd> → <kbd>⌘</kbd>, <kbd>Alt</kbd> → <kbd>⌥</kbd>, <kbd>Shift</kbd> → <kbd>⇧</kbd>. The shortcut overview in the app (<kbd>?</kbd>) always shows them to match your computer.
</card>

## The three most important shortcuts

<columns>
  <card title="Ctrl + K" tone="info">**Search.** Find pages and visuals. With `>` at the start: commands. With `#` or `@`: headings of the page. Also <kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>P</kbd>.</card>
  <card title="Ctrl + Shift + P" tone="info">**Command palette.** All commands with their shortcuts, settings included. Also <kbd>F1</kbd>.</card>
  <card title="?" tone="info">**Shortcut overview.** Everything that works right now. In the text: <kbd>Ctrl</kbd>+<kbd>/</kbd> (German keyboard: <kbd>Ctrl</kbd>+<kbd>#</kbd>).</card>
</columns>

## Moving around

| Shortcut | Effect |
|---|---|
| <kbd>Ctrl</kbd>+<kbd>;</kbd> | **Jump mode**: letters appear on everything clickable. Typing = clicking. (German keyboard: <kbd>Ctrl</kbd>+<kbd>ö</kbd>) |
| <kbd>F6</kbd> / <kbd>Shift</kbd>+<kbd>F6</kbd> | next / previous region: tree → breadcrumbs → editor → panel |
| <kbd>G</kbd> <kbd>H</kbd> | start page |
| <kbd>G</kbd> <kbd>P</kbd> | parent page |
| <kbd>G</kbd> <kbd>T</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> | to the file tree |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> | hide and show the file tree (button on the left of the header bar). Drag its right edge to change its width, or focus the edge and use <kbd>←</kbd> <kbd>→</kbd>. |
| <kbd>G</kbd> <kbd>E</kbd> | to the editor |
| <kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>→</kbd> | back / forward in the history |
| <kbd>Ctrl</kbd>+<kbd>Enter</kbd> | open what is under the cursor: link, visual, diagram |
| <kbd>F8</kbd> / <kbd>Shift</kbd>+<kbd>F8</kbd> | next / previous [marked mistake](Editing.md#mistakes-are-marked-while-you-write) |
| <kbd>Ctrl</kbd>+<kbd>.</kbd> | put the mistake or the broken link at the cursor right |
| <kbd>Esc</kbd> | back one level |
| <kbd>↓</kbd> <kbd>↑</kbd> / <kbd>J</kbd> <kbd>K</kbd> | in the **Read** view: scroll the page. <kbd>Esc</kbd> there goes to the page in the file tree. |

Two letters like <kbd>G</kbd> <kbd>H</kbd> are pressed one after the other, not at the same time. They work when the cursor is not in the text.

## Searching

| Shortcut | Effect |
|---|---|
| <kbd>Ctrl</kbd>+<kbd>F</kbd> | **find in the page.** The bar counts all hits of the page and can replace. Selected text becomes the search term. In read mode it only finds. |
| <kbd>Enter</kbd> / <kbd>Shift</kbd>+<kbd>Enter</kbd> | next / previous hit |
| <kbd>Esc</kbd> | close the bar, back to the text |
| <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd> | search and replace in all pages. “Search in all pages” in the bar takes the search term and the options along. |

## In the file tree

| Shortcut | Effect |
|---|---|
| <kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd> | move, expand and collapse |
| <kbd>Enter</kbd> / <kbd>Space</kbd> | open and go to the editor / open and stay in the tree |
| <kbd>Shift</kbd>+<kbd>Enter</kbd> | show and hide the subpages without opening the page |
| <kbd>F2</kbd>, <kbd>Del</kbd> | rename, delete |
| <kbd>Ctrl</kbd>+<kbd>X</kbd>, <kbd>Ctrl</kbd>+<kbd>V</kbd> | move |
| <kbd>.</kbd> | show/hide images and visuals of the pages |
| <kbd>Shift</kbd>+<kbd>F10</kbd> | action menu |

## Vim mode

For Vim fans: command palette → “Shortcut preset: Vim”. Then:

- In the text a Neovim-like Vim mode. `y` and `p` use the system clipboard. <kbd>Ctrl</kbd>+<kbd>C</kbd> and <kbd>Ctrl</kbd>+<kbd>V</kbd> keep working as usual. Block selection with <kbd>Ctrl</kbd>+<kbd>Q</kbd> or <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>V</kbd>.
- In the tree <kbd>H</kbd> <kbd>J</kbd> <kbd>K</kbd> <kbd>L</kbd>, <kbd>G</kbd> <kbd>G</kbd> and <kbd>Shift</kbd>+<kbd>G</kbd>.
- In normal mode <kbd>Ctrl</kbd>+<kbd>F</kbd> scrolls a page down as in Vim; you search with `/`. In insert mode <kbd>Ctrl</kbd>+<kbd>F</kbd> opens the search bar.

You toggle only the Vim mode in the text with “Vim mode in text on/off”.

## Showing the keys

For recordings and presentations: command palette → “Show pressed keys on/off”. Every key then appears in large type at the bottom, a shortcut together with its command. What you type into a password field is not shown.

## Your own shortcuts

Your own keyboard shortcuts live in `~/.config/dyadox/keybindings.json`. Dyadox detects the keyboard layout (German or US) by itself; in the command palette you can set it under “Keyboard layout”.
