# Pages

## Every page is also a folder

On disk, a file and a folder with the same name sit next to each other:

```
Pages.md             ← this page
Pages/               ← its folder
  Example.md         ← a subpage
```

In the file tree both appear as **one** entry. It shows the title of the page: `title:` in the front matter, otherwise the heading at the top of the page. You see the file name when you point at the entry with the mouse, and when renaming. A page's folder holds its subpages, its visuals (`.viz`), images and saved positions (`layout.json`).

<flow>
  Create page [start] -> Create subpage: ⋯ → New subpage
  Create subpage -> Folder appears
  Folder appears -> Done [end]
</flow>

Try it out on the subpage [Example](Pages/Example.md).

## Create, rename, delete

| I want to … | How it works |
|---|---|
| create a page | **⋯** on the entry in the tree or right-click → *New subpage*. Shortcut: <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd> |
| create a page from a template, e.g. a decision with a running number | **⋯** → *New page from template …*, see [Decisions and templates](Decisions.md#templates) |
| see who links to a page | scroll to the end of the page (“Linked from”) or command palette → *Linked from …* |
| rename | **⋯** → *Rename* or <kbd>F2</kbd> in the tree. **All links to the page are updated.** |
| move | drag the entry in the tree onto another page, or <kbd>Ctrl</kbd>+<kbd>X</kbd> and <kbd>Ctrl</kbd>+<kbd>V</kbd> at the target, or <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>M</kbd>. Folder and links come along. |
| delete | **⋯** → *Delete* or <kbd>Del</kbd> in the tree; the dialog starts on “Cancel”, <kbd>Tab</kbd> leads to “Delete” |
| see the images and visuals of a page | press <kbd>.</kbd> in the tree: shows and hides the elements of the pages |

## Links

A link to another page is a normal Markdown link with the path to the file:

```markdown
More on this under [Visuals](Visuals.md).
```

As everywhere in Markdown, paths start **from the file the link is in**. From `Pages/Example.md`, `../Pages.md` points to this page. When renaming and moving, Dyadox updates all affected links itself.

### Linking to a heading

On long pages a link to the right section is more helpful than one to the whole page. For that you append `#` and the anchor of the heading:

```markdown
How links work is explained under [Links](Pages.md#links).
Further down on this page: [The start page](#the-start-page).
```

The anchor is made from the heading as in GitLab: everything lowercase, punctuation is dropped, spaces become `-`, umlauts and other letters stay. “Size & Weight” becomes `size-weight`. If the same heading appears twice on a page, the second anchor gets `-1` at the end.

You don't have to build the anchor yourself:

- **Copy:** Move the mouse over a heading and click the link icon after it. Or put the cursor into the section and choose **Copy link to section** in the command palette (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>). If you paste the link into another page with <kbd>Ctrl</kbd>+<kbd>V</kbd>, Dyadox adjusts the path to match.
- **Type:** After `](Page.md#` or `](#`, Dyadox suggests the headings of the target page.

<card title="Try it" tone="success">
Click the <b>#</b> next to “The start page” below, go to another page and paste the link with <kbd>Ctrl</kbd>+<kbd>V</kbd>. <kbd>Ctrl</kbd>+click on it jumps exactly to that section.
</card>

If you rename a heading, Dyadox offers to change all links to the old anchor as well. If an anchor points nowhere, the link is marked as broken, and <kbd>Ctrl</kbd>+<kbd>.</kbd> suggests the matching heading.

## The start page

`README.md` in the docs folder is the start page. It does not appear in the tree, but you can reach it via **Start** in the breadcrumbs or with the keys <kbd>G</kbd> <kbd>H</kbd> (one after the other).
