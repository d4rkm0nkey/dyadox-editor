---
title: Seven ideas behind the code
---
# Seven ideas behind the code

Most of the code of Dyadox follows from seven ideas. If you know them, you can often guess how a part works before you open it. Each one is here with the damage it prevents and with its exceptions. How it works is behind the links.

Two words come up again and again. The **store** is the part of the editor that holds one text for each file. **Live editing** means that several people type in the same page at once. That works only where the editor is part of another web app, not with the local `dyadox docs/`.

## 1. The text is the only truth

Every view reads the text, and what it makes of the text is thrown away afterwards. A second file with the drawing would contradict the text as soon as one of the two is changed in Vim.

*Exception:* the position of a box that you placed by hand is in [a small file next to the page](Decisions/0002-dragged-positions-live-in-a-file-next-to-the-page.md), and so are the places of all things on a board. Without it a diagram is complete, only laid out differently.

[How a text becomes a page that knows its place](How-it-works/Text-to-page.md) · [Decision 1](Decisions/0001-text-is-the-only-source-visual-tools-write-edits.md)

## 2. Tools write the smallest change

You connect two boxes with the mouse and name the connection, and one line is added. The comment, the empty line and the spaces stay as they are, and a reviewer sees what you meant:

<columns>
<column>

```diff
 <flow direction="tb">
   # open, see the meeting in May
 
   Order   -> Check: new
   Shipping: sends the parcel
+  Check -> Shipping: paid
 </flow>
```

</column>
<column>
<flow direction="tb">
  # open, see the meeting in May

  Order   -> Check: new
  Shipping: sends the parcel
  Check -> Shipping: paid
</flow>
</column>
</columns>

*Exceptions:* the editor for your own HTML writes a `.viz` file again as a whole. After you edit the source of a table, its columns are lined up, so several lines change. And in [live editing](How-it-works/Live-editing.md#limits) the diagram editor sends the whole content of its tag.

[How a click becomes one changed line](How-it-works/Editing-diagrams.md)

## 3. Positions move with the text

An open diagram editor knows that its text goes from character 31 to 117. When a word is typed further up, the store moves this range before it tells anybody about the new text. Otherwise the diagram editor would write into the middle of another sentence.

*Exception:* if another program replaces the whole file, there is no change to follow, and the range becomes invalid.

[How a text becomes a page that knows its place](How-it-works/Text-to-page.md) · [One undo for all files](How-it-works/Undo.md)

## 4. Checking and showing use the same parsers

`dyadox check` reads a diagram with the function that reads it in the editor, and the editor marks what `check` would report. With two programs, a pipeline would sooner or later call a page correct that the editor shows with an error.

*Exception:* rules about more than one page exist only in `check`, for example that one name is spelled in two ways. [The editor does not mark that](How-it-works/Checking.md#limits).

[How a pipeline finds a broken diagram](How-it-works/Checking.md)

## 5. No text is replaced without a question

Git, an agent or another editor can change a file while you write. So before each save, the editor checks whether the file is still what your change began with. If not, you are asked. In the first version of Dyadox the last one to save won.

*Exceptions:* attachments are stored without this comparison. Another program can write in the milliseconds between the comparison and the save. A live server can refuse your change, which is then taken back with a message. [Undoing a new page](How-it-works/Undo.md#limits) deletes it, whoever has written in it since. And the command line, `dyadox mcp` included, writes directly.

[How a keystroke reaches the disk](How-it-works/Saving.md) · [Decision 12](Decisions/0012-one-unsaved-state-per-file.md)

## 6. The docs bring their own diagram types

A kind of diagram is a YAML file in the docs. You can change it or write a new one without waiting for a release, and an update of Dyadox leaves your file alone.

*Exception:* the code that draws it does change with an update, so a diagram keeps its meaning but not every pixel.

[How a YAML file becomes a diagram type](How-it-works/Diagram-types.md) · [Decision 3](Decisions/0003-diagram-types-are-files-of-the-docs.md)

## 7. A folder has to be trusted first

HTML in a page can contain a script, and a cloned repo can contain such a page. Dyadox blocks the scripts in pages until you allow them for this folder. Your answer is stored on your computer, because otherwise a repo could trust itself.

`dyadox render`, `build` and `diff` follow the same answer, and name the pages whose scripts did not run.

*Exception:* with `--allow-scripts` these commands run all scripts, for pipelines that only see your own docs. And trust is only one layer of protection, see [the limits](How-it-works/Login.md#limits).

[Why a server on your own computer asks who you are](How-it-works/Login.md) · [Decision 7](Decisions/0007-scripts-in-docs-run-only-in-a-trusted-folder.md)
