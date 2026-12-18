# Blocks

Small parts from which overviews and status dashboards can be built.

## KPI

<columns>
  <kpi label="Response time" value="180" unit="ms" trend="-20" status="good" history="240, 220, 230, 205, 200, 180"></kpi>
  <kpi label="Error rate" value="2.1" unit="%" trend="+0.8" status="warning" note="Payment provider slow"></kpi>
  <kpi label="Open tickets" value="37" status="bad"></kpi>
</columns>

```html
<kpi label="Response time" value="180" unit="ms" trend="-20" status="good"></kpi>
```

`status` is `neutral`, `good`, `warning` or `bad`. `history="240, 220, 205, 180"` draws earlier values as a small line (sparkline).

## Card

<columns>
  <card title="Info" tone="info">Content may be **Markdown**.</card>
  <card title="Warning" tone="warning">Or <em>HTML</em>.</card>
  <card title="Danger" tone="danger">Tones: info, warning, danger, success.</card>
  <card title="Success" tone="success">Without `tone` it is neutral.</card>
</columns>

## Columns

Every element in `<columns>` is a column. `widths` sets the widths. On narrow screens the columns are stacked.
<columns widths="2fr 1fr">
  <card title="Wide">2fr</card>
  <card title="Narrow">1fr</card>
</columns>

Columns may also contain diagrams, and diagrams may sit in cards. Everything can be nested.

### Text next to a diagram

For plain text in a column there is `<column>`. Everything inside it is one column, including several paragraphs, headings, lists and diagrams. Without `<column>`, every paragraph would be a column of its own.

<columns widths="2fr 3fr" align="center">
<column>

**How a return works**

The customer registers the return in the portal. The warehouse checks the goods, then the customer gets the money back.

- Checked within two days
- Refunded on the same day

</column>
<column>

<flow direction="tb">
  Registered -> Received
  Received -> Checked
  Checked -> Refunded
</flow>

</column>
</columns>

```html
<columns widths="2fr 3fr" align="center">
<column>

**How a return works**

The customer registers the return in the portal. …

</column>
<column>

<flow direction="tb">
  Registered -> Received
  Received -> Checked
  Checked -> Refunded
</flow>

</column>
</columns>
```

Leave a blank line around the content of a `<column>`. Then GitLab and GitHub also show the text as Markdown, with the columns stacked. `align` aligns columns of different height: `top` (default), `center` or `bottom`. Once there is a `<column>`, Dyadox does not show text outside of it.

There is deliberately nothing beyond columns side by side. To arrange tiles freely, use a board, and for everything else there is [custom HTML](Custom-HTML.md).

## Board

On a board, tiles are positioned freely. Every element needs an `id`. The positions are not in the text but in `layout.json` in the page's folder. This keeps the text short.

This board is a file of its own in `Visuals/Blocks/overview.viz`:

![Status overview](Blocks/overview.viz)

<card title="Try it" tone="success">
Hover over the status overview, click <b>✎ Edit</b> and drag the tiles around. When an edge or centre comes close to that of another tile, it snaps there and a guide line shows the alignment. <kbd>Esc</kbd> brings you back. The new arrangement is then stored in <code>layout.json</code>. On a phone you drag a tile by its bar and resize it at the corner; new blocks come from <b>Add</b>.
</card>
