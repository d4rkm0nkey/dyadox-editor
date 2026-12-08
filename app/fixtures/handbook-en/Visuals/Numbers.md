# Numbers

## Bar chart

One line is one bar. Several values in one line are stacked. Write numbers the way your docs language does (`1,240` means one thousand two hundred forty in English docs; the German `1.240` is understood as well).

<bars title="Orders" series="Online, Store">
  January: 1,240, 310
  February: 1,105, 290
  March: 1,390, 335
  April: 1,512, 301
</bars>

As columns, e.g. for days:

<bars title="Tickets per day" form="columns" series="Automatic, Manual">
  Mon: 42, 12
  Tue: 38, 9
  Wed: 51, 14
  Thu: 47, 8
  Fri: 33, 6
</bars>

| Attribute | Effect |
|---|---|
| `series="A, B"` | names of the values (legend) |
| `form="columns"` | vertical columns |
| `form="line"`, `form="area"` | one line per series on the axes of the columns, filled below with `area`. For developments over many points in time, where columns get too narrow |
| `scale="share"` | Shares in percent. With one value per line, each bar is its share of the total, which is what you would otherwise use a pie chart for. With several values, every line goes to 100 %, and on the right is the share of the last series |

<bars title="Response time" form="line" series="p50, p95" unit="ms">
  Wk 1: 120, 340
  Wk 2: 118, 310
  Wk 3: 125, 390
  Wk 4: 122, 300
  Wk 5: 119, 280
  Wk 6: 130, 420
  Wk 7: 121, 290
  Wk 8: 117, 260
</bars>

Stacked values stand in their segment when it is wide enough. Columns have an axis with round values and carry their sum on top; when you hover over a column, a line shows its height on the axis and the tooltip the single values. With lines, a vertical line marks the point in time. What does not fit is shown there and in the table below. In the preview of the properties this table is open: you type names and values straight into the cells and add or remove rows with `+` and `−`.

The colors of the series come from the theme (`--doc-series-1` to `--doc-series-4`, the text in the segments from `--doc-series-ink`).

## Pipeline

Processing chains with steps in order and one measured value per step. Good for showing which step changes something how often.

<pipeline unit="% changed">
  Domestic: DE, 1,200 runs
    Normalize: 12
    Check street [external]: 64 – match against reference data
    Plausibility [ai, check]
  International: all other countries
    Normalize: 9
    Geocoding [external]: 31
</pipeline>

| Line | Meaning |
|---|---|
| `Chain: description` + indented steps | one chain |
| `Step: 42 – note` | value and note (on hover) |
| `[external]` `[ai]` `[check]` | calls an external service · AI model · only checks |
| `unit="…" max="100"` | unit and value for the full bar |
