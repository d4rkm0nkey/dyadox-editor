---
title: Dyadox internals
order: [Ideas, Architecture, Walkthroughs, How-it-works, Decisions, Guides, Limits, Reference]
---
# How Dyadox works inside

Dyadox is an editor for technical docs in which you can draw with the mouse, and yet everything is a plain text file. These pages explain how that works: for developers who are curious, and for everyone who changes the code. (Pull requests from outside are [not accepted](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/CONTRIBUTING.md), but the license allows your own version, and issues are welcome.) Dyadox is young: the first version in this repo is from December 2026, and these pages describe version 0.3.0 of 2 January 2027.

**Read them in Dyadox:** `npx dyadox internals` in the root of the repo, with version 0.3.0 or later. Then the diagrams are drawn by the code that they explain. GitHub draws three of the four diagrams on the page [Architecture](Architecture.md). Of most others it shows only the text.

## The whole thing in one example

On the left is what the file contains. On the right is the same text, drawn by the code that these docs explain:

<columns>
<card title="In the file">

```text
<flow direction="tb">
  Cart -> Payment: order
  Payment [decision] -> Shipping: paid
  Payment -> Cart: failed
</flow>
```

</card>
<card title="On the page">
<flow direction="tb">
  Cart -> Payment: order
  Payment [decision] -> Shipping: paid
  Payment -> Cart: failed
</flow>
</card>
</columns>

Nothing else is stored for this picture. If you rename *Payment* with the mouse, a function changes the word in these three lines, and the picture is drawn again from the new text. If you change the text in Vim, the picture follows in the same way. Git sees a change that a person can read.

This sounds easy, and most of these pages are about the places where it is not. What if somebody changes the file while you drag a box? Where is the cursor if the characters around it are invisible? How does a pipeline without a screen know what the diagram looks like?

## Where to start

| You want to | Read | Time |
|---|---|---|
| know what is special about it | [Seven ideas behind the code](Ideas.md) | 5 minutes |
| follow one part completely | [How a click becomes one changed line](How-it-works/Editing-diagrams.md) | 10 minutes |
| work on the code | [Architecture](Architecture.md), then [run it from source](Guides/First-change.md) | 30 minutes |
| know why something is the way it is | [Decisions](Decisions.md) | 3 minutes each |
| use the editor in your own web app | [Embed the editor](Guides/Embed-the-editor.md) | 15 minutes |
| judge whether you can rely on it | [Known limits](Limits.md) | 5 minutes |

## All chapters

- [Ideas](Ideas.md): seven ideas that explain most of the code, each with the damage it prevents
- [Architecture](Architecture.md): the parts, who may talk to whom, and who checks that
- [Walkthroughs](Walkthroughs.md): one action followed through all parts
- [How it works](How-it-works.md): twelve parts that the code alone does not explain
- [Decisions](Decisions.md): what was chosen, what was not, and what it costs
- [Guides](Guides.md): changes that come up again and again, and how to embed the editor
- [Limits](Limits.md): what it cannot do, and where you can lose text
- [Reference](Reference.md): words, folders, files and commands

## How far you can trust these pages

Requests, positions, times and error messages come from real runs, and the statements were compared with the code in January 2027. Where a reason was not written down anywhere, the page says so instead of guessing.

Two commands help to keep it that way. `dyadox check internals` finds broken links and diagrams. `dyadox drift internals` reports pages whose code has changed, because most pages name the files they describe in `covers:`. Neither of them notices a sentence that has become wrong. Run both before you open a pull request.

**Not explained here:** the search, the table editor, `dyadox build`, `dyadox diff` and `dyadox mcp`. For these, [Reference](Reference.md#where-to-find-what-these-pages-do-not-explain) says where the code is.
