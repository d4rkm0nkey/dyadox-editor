# Editing

The text is always the source. The interface is a second view of it and writes only **minimal changes** back into the text: if you move a box, no line in the diagram changes, only its position in `layout.json`.

To practice:

<c4-context direction="lr">
  User [person] -> App: uses
  App -> Database: stores
  App --> Mail service [external]: sends mails
</c4-context>

## Two ways into a diagram

Move the mouse over a visual:

- **✎ Edit** opens the matching editor: graph editor for diagrams, board editor, timeline editor or properties editor for KPIs and cards.
- **</> Source** shows the text of the block with a preview next to it. You can work with the mouse in this preview too.

In the editor the cursor starts in the source below the canvas, so you can start typing right away. <kbd>Ctrl</kbd>+<kbd>J</kbd> switches between source and canvas, into the source at the line of the selected element. A small box shows where the jump goes. This works in every editor: where there is a preview instead of a canvas (columns, sequence, kanban, custom HTML …), <kbd>Ctrl</kbd>+<kbd>J</kbd> jumps between preview and source. If a block has no text between its tags (a metric, for example), it jumps between preview and properties.

<kbd>Esc</kbd> or the breadcrumbs at the top take you back one level, from the source just as from the canvas.

## Mistakes are marked while you write

Dyadox reads along: a typo in a diagram, an unknown component or a wrong value gets a wavy line, red for errors and yellow for warnings, and the line number takes the same color. It waits until you pause, so nothing turns red in the middle of a word.

```html
<flow>
  Order => Check [desicion]
</flow>
```

Here `=>` is marked, because there is no such arrow, and `[desicion]`, because it is almost `[decision]`. Point at a marked place and a small window says what is wrong. If it is clear what you meant, a button puts it right, here **Replace with ->**.

In the **Text** view and in the source of a diagram, the bar at the bottom shows the mistake at the cursor, otherwise the next one, and how many there are. While you edit the page with its visuals drawn, the bar appears as soon as the cursor is on a marked line. <kbd>F8</kbd> goes to the next mistake, <kbd>Shift</kbd>+<kbd>F8</kbd> to the previous one, <kbd>Ctrl</kbd>+<kbd>.</kbd> puts the one at the cursor right. Nothing is marked in the **Read** view.

The rules are those of [`dyadox check`](Command.md). What needs all pages, such as an element spelled differently on another page, only the command reports.

## What can I do with the mouse?

| I want to … | How it works |
|---|---|
| add an element | **＋ Element** or double-click on an empty spot. Inside a group it ends up in the group. If an element is selected, the new one is connected to it right away. |
| rename | double-click the element, or select it and press <kbd>Enter</kbd> |
| connect | point at an element, then drag one of the **blue dots** at its edge onto another one. Released on an empty spot, it adds a new connected element there. A dialog then asks for the label. By keyboard: <kbd>C</kbd> |
| move a connection's end | click the connection and drag one of the round grips at its ends onto another element. Choose the kind of arrow in the side panel. |
| label a connection | double-click the line or its label |
| move | drag. The position is remembered, a small pin at the top right of the box shows it. Lines route around other boxes. |
| release a position | **Unpin position** in the side panel or <kbd>P</kbd> for the selection; <kbd>Shift</kbd>+<kbd>P</kbd> releases all |
| select several | <kbd>Shift</kbd>/<kbd>Ctrl</kbd> + click, drag a frame on an empty area (also below the diagram) or <kbd>Ctrl</kbd>+<kbd>A</kbd> |
| copy, paste, duplicate | <kbd>Ctrl</kbd>+<kbd>C</kbd>, <kbd>Ctrl</kbd>+<kbd>V</kbd>, <kbd>Ctrl</kbd>+<kbd>D</kbd>. The shorthand of the selected elements and the connections between them is copied, so it also fits into another diagram or a text. Copies get a key of their own and stand offset next to the original. |
| align, distribute | with several elements selected, the buttons in the side panel or the command palette: left, centre, right, top, bottom; distribute evenly horizontally (<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>H</kbd>) or vertically (<kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>). While dragging, an element snaps to the edges and centres of its neighbours, a guide line shows it. |
| delete | <kbd>Del</kbd> |
| move precisely | arrow keys, with <kbd>Shift</kbd> for bigger steps |
| put custom HTML into an element | **＋ HTML content** in the graph editor, see [Custom HTML](Visuals/Custom-HTML.md) |

## KPIs and cards

**✎ Edit** on a KPI opens a form with all fields. Fields with fixed values (e.g. `status`) appear as a selection.

<kpi label="Change me" value="42" status="neutral" note="✎ Edit → set the rating to “good”"></kpi>

## Where positions are stored

Positions are stored in a `layout.json` in the folder of the file the diagram belongs to: for a diagram directly in the text (like the one above) in `Page/layout.json`, for a visual `Page/name.viz` in `Page/name/layout.json`. The key is the diagram's `id`; the first time you move something, Dyadox sets it itself (`id="flow-1"`), otherwise the text does not change. If you rename or move the page, the positions go with it. Only custom HTML in an element needs a file of its own: then Dyadox asks **Move to its own file?**, and the positions move along.

If a `.viz` file holds exactly one diagram, **✎ Edit** opens its editor right away, even with a legend or CSS next to it. A bar at the top then offers **Edit the whole file**: it leads to the HTML editor for the whole file. There **✎ Edit …** on a diagram opens its own editor again.

<card title="Try it" tone="success">
Drag a box in the diagram above somewhere else. The diagram stays in the text and gets an `id`; the position is stored in `Editing/layout.json`.
</card>
