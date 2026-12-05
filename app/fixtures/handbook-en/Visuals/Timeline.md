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
| `year="2026"` | year for dates without a year |
| `from="2026-01" to="2027-06"` | visible period |
| `today="off"` | hide the today line, or a fixed month like `2026-06` |

## With the mouse

**✎ Edit** opens the timeline editor: dragging a bar moves the period, dragging its ends changes start and end. Exactly that one line changes in the text.
