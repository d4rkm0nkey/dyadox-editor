# Timeline

In Dyadox, roadmaps are a perfectly normal page with a `<timeline>`. No separate tool, no separate database.

<timeline year="2026" today="2026-12">
  ◆ Kickoff: Feb
  ◆ Go-live: Oct
  == Team Shop ==
  New checkout [done]: Jan–Apr
    Payment methods merged
    Guest checkout
  Search [in-progress]: May–Dec
  == Team Warehouse ==
  New scanners [planned]: Q3
  Move to hall 2 [risk]: Jun–Nov
    Building authority has not approved yet
  New checkout -> Search
</timeline>

Hover over a bar: the indented lines appear as a tooltip.

## Syntax

| Line | Meaning |
|---|---|
| `== Area ==` | new band, e.g. team or topic |
| `Initiative: Jan–Mar` | bar; also `01-03`, `Q2` or `2026-11 .. 2027-02` |
| `Initiative [in-progress]: Q2` | status: `planned`, `in-progress`, `done`, `risk` |
| indented line | detail in the tooltip |
| `◆ Milestone: Jun` | milestone (also `* Name: Jun`); before the first area it applies to all |
| `New checkout -> Search` | dependency, also as a chain `A -> B -> C` |
| `year="2026"` | year for dates without a year |
| `from="2026-01" to="2027-06"` | visible period |
| `today="off"` | hide the today line, or a fixed month like `2026-06` |
| `scale="quarter"` | division of the axis: `day`, `week`, `month`, `quarter` or `year`; without it, it follows the width, but never finer than months |

A dependency is drawn as a line from the end of one bar to the start of the other. If the second one starts before the first one ends, the line turns red and `dyadox check` shows a warning.

## Gantt chart

For a sprint, a release or a move, use `<gantt>`. The syntax is the same, but every task has a row of its own, and the axis shows days or weeks instead of a whole year.

<gantt year="2027" today="2027-03-16">
  == Checkout ==
  Design [done]: 1 Mar – 5 Mar
  Build [in-progress]: 8 Mar – 19 Mar
    Payment first, then vouchers
  Test [planned]: 22 Mar – 26 Mar
  ◆ Release: 29 Mar

  == Operations ==
  Monitoring [risk]: 10 Mar – 19 Mar
  Load test [planned]: 22 Mar – 24 Mar

  Design -> Build -> Test -> Release
  Monitoring -> Load test
</gantt>

- The last day belongs to the bar: `1 Mar – 5 Mar` is five days. `2027-03-01 .. 2027-03-05` and a single day work too.
- The axis starts with the week of the first task and ends with the week of the last one. `from` and `to` change that.
- As long as days fit the width, it shows days with shaded weekends, otherwise weeks, months or quarters. `scale` sets it.
- The areas (`== Checkout ==`) are optional.

## With the mouse

**✎ Edit** opens the timeline editor: dragging a bar moves the period, dragging its ends changes start and end. Dragging over a period on empty space adds a bar there, a double-click in the row "All" adds a milestone. Renaming a bar renames it in the dependencies too. Exactly that one line changes in the text. On a phone a tap selects, and you drag bars and their ends with your finger. One finger on empty space scrolls the timeline there, a double tap adds a bar. The properties come up from below, ✕ closes them.

On an axis with months everything snaps to months, with <kbd>Shift</kbd> to days. On an axis with days or weeks, so in most Gantt charts, it always snaps to days. With the keyboard, <kbd>Alt</kbd>+<kbd>←</kbd> <kbd>→</kbd> moves the selected bar, and <kbd>+</kbd> and <kbd>-</kbd> change its end.
