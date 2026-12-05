# Planning and rules

Visuals in rows and columns instead of boxes and arrows. As with all visuals, only the content is in the text. You edit in the source or via **Properties**.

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

The same visual with different axes and colors. It shows how a built-in behavior becomes a type of your own: a file with `extends: matrix` and `name: risk-matrix` (see [Customizing](../Customizing.md)).

<risk-matrix x="Likelihood" y="Impact" quadrants="monitor, act now, accept, prevent">
  Parcel service API goes down: 6, 8 – no second provider
  Database full: 2, 9
  Certificate expires: 8, 3 – no reminder
  Old library: 7, 6
</risk-matrix>

## Decision table

A table as in Markdown, easy to read in the raw text as well. Columns with `→` are results, all before them are conditions. Dyadox checks the rules and reports below the table:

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
