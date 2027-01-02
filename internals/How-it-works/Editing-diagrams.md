---
title: How a click becomes one changed line
covers:
  - app/src/plugins/graph/edit.ts
  - app/src/plugins/graph/model.ts
---
# How a click becomes one changed line

Every action that changes the content of a diagram is a function that takes the text of the diagram and returns a new text. It changes only the lines it has to and leaves everything else as it was, including comments and empty lines. The diagram editor has no data of its own: after each change the text is read again and the picture is drawn again.

## A saved model would rewrite your file

A diagram editor is easier to build with a model: boxes and lines as objects, the mouse changes the objects, and saving prints them as text. But this ruins the file. The program decides how the text looks, so the first saved drag sorts the lines its own way, drops your comment and turns one change into thirty changed lines. In a pull request nobody can see what happened, and two people who change different boxes get a conflict.

So no function of the diagram editor prints a whole diagram. This is [decision 1](../Decisions/0001-text-is-the-only-source-visual-tools-write-edits.md).

## The model only says where something stands

The model is made for one drawing and is never printed. It has two uses, the two arrows that leave it: to draw, and to find the line that has to change.

<flow direction="lr">
  Text -> Model: read
  Model -> Picture: draw
  Picture -> Edit: your click
  Model -> Edit: line numbers
  Edit -> Text: a few changed lines
</flow>

`parseGraph` in [model.ts](../../app/src/plugins/graph/model.ts) goes through the lines once. For every connection, and for every box with a line of its own, it remembers the line. This is what it makes of `Cart -> Payment: order` in the example below (shortened):

```json
{ "from": "Cart", "to": "Payment", "arrow": "->", "label": "order", "line": 2,
  "fromText": "Cart", "toText": "Payment" }
```

`line` leads back to the text, and `fromText` keeps the spelling, for example `Cart [start]`, so that an edit can write it again exactly like that.

## Three clicks, three small changes

The diagram is a comment and two connections. In the first action you drag a connection, choose the dashed arrow and type *returned*. All three results come from the functions `addEdge`, `renameNode` and `setNode`. The comment survives all of them, because no function ever touches it.

![The same diagram text after three different actions](Editing-diagrams/one-line.viz)

In the third one, *Payment* has no line of its own, it exists only because the connections name it. A kind such as `[decision]` needs a place, so the function adds a line before the first connection of the diagram. It does not write the kind into one of the connections, “so that only the declaration counts” ([edit.ts](../../app/src/plugins/graph/edit.ts)).

## Boxes without a line, copies and groups

**A box exists because somebody mentions it.** This makes the text short, but deleting has a side effect. If you delete *Payment* in the example, both connections go, and with them *Cart* and *Shipping*, which stood nowhere else. Only the comment is left. The editor does what the text says; undo brings everything back.

**Two boxes with the same name.** The name is the identity of a box: every *Payment* in the text is the same box. If you copy a box and paste it next to the original, this would only mention the original again. So the copy gets a key: `payment = Payment`, and its connections say `$payment -> …`. You still see the same name twice. A new box that you create with the mouse in a preview also gets a key if its name contains anything unusual, for example an arrow or an apostrophe.

**Groups are indentation.** If you drag a box into another lane of a swimlane, its line moves to the end of this lane and is indented below its heading. If the box has no line of its own, it gets one. The connections stay where they are, because they do not decide about the group once the box has its own line. In other diagrams dragging changes only the position and not the group.

**The text says things in its own words.** A German diagram may say `[ende]` and an English one `[end]`, and both mean the same. The model stores one form for the program and the written form for the edit. So the editor writes `[ende]` if the diagram already says so somewhere, or if the docs are German.

**Positions are not in the text.** When you rename a box in the editor, its entry in `layout.json` is renamed in the same undo step. When you drag a box (outside a swimlane), the text does not change at all, except once: the first drag gives the diagram an `id`, so that its positions are found again if another diagram is added above it. See [How a diagram gets its layout](Layout.md).

## Limits

- **Variants are not edited along.** The editor changes the base of a diagram. If you rename a box that a `variant:` block mentions, the block keeps the old name.
- **Renaming in the text loses the position.** Only the editor knows that the new name is the old box.
- **Renaming does not check for syntax.** If you rename *Payment* to `A -> B` in the editor, the second connection becomes `A -> B -> Shipping: paid`. This is now read as a connection from *A* to a box called *B -> Shipping*. Use a key for such a name.
- **Every word is a box.** There is no syntax error for a line that is no connection: it becomes a box with the line as its name. An error is only something that looks like a wrong arrow (`A ==> B`), a line without a name, or a mistake with a key. `A->B` without spaces is a box called “A->B”.
- **In live editing the whole content of the diagram is sent** instead of the changed line, see [Live editing](Live-editing.md#limits).

## In the code

| What | Where |
|---|---|
| From text to model | `parseGraph` in [model.ts](../../app/src/plugins/graph/model.ts) |
| One function per action | `addEdge`, `setNode`, `renameNode`, `deleteNode`, `moveToGroup`, `pasteLines` in [edit.ts](../../app/src/plugins/graph/edit.ts) |
| Who calls them | [GraphEditor.vue](../../app/src/editors/GraphEditor.vue) and `previewInteraction` in [plugins.ts](../../app/src/plugins/graph/plugins.ts) |
| Writing the result into the file | `setRaw` in [usePluginEntry.ts](../../app/src/editors/usePluginEntry.ts), in a preview `editRaw` in [render.ts](../../app/src/core/render.ts) |
| Tests with text before and after | [graph.test.ts](../../app/tests/graph.test.ts) |

What must always hold when you change this code:

- Lines that are not meant stay the same, character by character. Only a line that is written again gets the usual spacing.
- Several lines are changed from the last to the first. Otherwise the line numbers of the model are wrong after the first change.
- An edit function knows neither the page nor the store. Text in, text out, so that a test needs only two texts and the arrows of the type.

Timelines, sequences and Kanban boards follow the same pattern with their own shorthand, for example `updateItem` in [timeline/model.ts](../../app/src/plugins/timeline/model.ts). If you add an action, follow the order parse, look up the line, replace the line.
