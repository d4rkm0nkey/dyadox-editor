# Planning and rules

Visuals in rows and columns instead of boxes and arrows. As with all visuals, only the content is in the text. You edit in the source or via **Properties**. In the preview of the properties you drag cards of the story map and the Kanban board into another cell or column and points of the 2×2 matrix to a new place, which changes only the line of that entry.

## User story map

At the top the backbone: activities, below them their steps. Below that the stories, sliced by release. The kind in `[ ]` is the release, `releases="…"` sets order and names.

<story-map releases="mvp=First version, r2=Release 2">
  Find:
    Search
      Full-text search [mvp]
      Filter by size [r2]
    Browse
      Categories [mvp, done]
  Buy:
    Cart
      Add item [mvp]
    Pay
      Invoice [mvp]
      PayPal [r2, risk]: contract still open
</story-map>

| Syntax | Meaning |
|---|---|
| `Activity:` → `Step` → `Story` | three levels by indentation |
| `Story [mvp]` | release of the story; stories without a release end up in the last row |
| `[done]`, `[in-progress]`, `[risk]` | status ✓ ◐ ⚠, does not count as a release |
| `Story: text` | description below the story |

## Kanban

Tasks as cards in columns by status. Every line is a card, the kind in `[ ]` is its column. So a card moves by changing one word in its line. `columns="…"` sets order and names of the columns, so an empty column shows too.

<kanban columns="todo=To do, doing=Doing, done=Done">
  Plan the release [todo]
  Write tests [doing] @anna
  Fix login [doing, risk] @ben: waits for the API
  Set up CI [done] @anna
</kanban>

| Syntax | Meaning |
|---|---|
| `Task [doing]` | column of the card; without a status it is in the first column |
| `@anna` | assignee, several are fine |
| `[done]`, `[in-progress]`, `[risk]` | status ✓ ◐ ⚠ as in the story map, other kinds show as a label on the card |
| `Task: text` | description below the task |

## Customer journey

Phases without indentation, below them rows as `Row: content`. Name the rows however you like. Rows with “pain” or “problem” in their name get a red background, with “opportunity” or “idea” a green one. A row with only numbers becomes a curve with faces (scale 1 to 5 or your own).

<journey>
  Discover: Instagram, Google
    Doing: sees ads, compares prices
    Pain: too many similar items
    Mood: 3
  Order
    Doing: picks a size, pays
    Pain: unsure about the size
    Opportunity: size advisor
    Mood: 2
  Receive
    Doing: unpacks
    Mood: 4
  Return
    Doing: prints label
    Pain: no printer
    Opportunity: QR code instead of label
    Mood: 1
</journey>

## 2×2 matrix

Every entry has two values: `Name: x, y`. Axes and quadrants are set in the attributes, the quadrants in the order top left, top right, bottom left, bottom right. The first kind in `[ ]` sets the color.

<matrix x="Effort" y="Value" quadrants="Quick wins, Major projects, Fill-ins, Time sinks">
  Size advisor: 3, 8 – data is already available
  Photo upload: 6, 7
  QR code instead of label: 2, 6
  New design: 9, 4
  Newsletter survey: 2, 2
</matrix>

## Risk matrix

The same shorthand as the 2×2 matrix, drawn as a grid of 5 × 5 cells: likelihood to the right, impact upwards. The color of a cell follows the product of the two levels, up to 4 green, up to 9 yellow, above that red. So that the levels can be told apart without their color too, for example with a color vision deficiency, they get stronger upwards, medium cells are hatched, high ones cross-hatched, and a legend below the grid names them. Each risk gets a number in the order of the text, the cell shows the numbers (with more than six the first five and the count of the rest), and the list with values and note follows below.

With `max="5"` every whole number from 1 to 5 is a level, values in between are rounded. Without `max` the range is 0 to 10 as in the matrix, then every two points make a level. This keeps risk matrices in the older notation valid, `quadrants` is ignored.

<risk-matrix x="Likelihood" y="Impact" max="5">
  Parcel service API goes down: 3, 4 – no second provider
  Database full: 1, 5
  Certificate expires: 4, 2 – no reminder
  Old library: 4, 3
  Peak load on Black Friday: 4, 4 – no load test
  Phishing attack: 4, 2
</risk-matrix>

## Decision table

A table as in Markdown, easy to read in the raw text as well. Columns with `→` are results, all before them are conditions. In the preview of the properties you type straight into the cells and column names and add or remove rules and columns with `+` and `−`, and the text changes along. Dyadox checks the rules and reports below the table:

- **Contradictions:** two rules match the same case, but with a different result,
- **Duplicates:** two rules match the same case with the same result,
- **Gaps:** no rule matches a combination of the given values.

<decisions>
  | Customer type | Order value | → Shipping | → Discount |
  |---------------|-------------|------------|------------|
  | New           | < 50 €      | 4.95 €     | 0 %        |
  | New           | >= 50 €     | free       | 5 %        |
  | Regular       | -           | free       | 10 %       |
</decisions>

| Condition | Meaning |
|---|---|
| `-` | any |
| `< 50`, `>= 50`, `50..100` | numbers; a unit after them is allowed (`50 €`) |
| `DE, AT` | one of the values |
| `not DE` | everything except DE |

With `policy="first"` the first matching rule applies. Overlaps are then intended and not reported, gaps still are.

<card title="Try it" tone="success">
In the decision table, change <code>&gt;= 50 €</code> to <code>&gt; 50 €</code>. The gap at exactly 50 appears below the table right away.
</card>
