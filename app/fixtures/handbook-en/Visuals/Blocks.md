# Blocks

Small parts from which overviews and status dashboards can be built.

## KPI

<columns>
  <kpi label="Response time" value="180" unit="ms" trend="-20" status="good"></kpi>
  <kpi label="Error rate" value="2.1" unit="%" trend="+0.8" status="warning" note="Payment provider slow"></kpi>
  <kpi label="Open tickets" value="37" status="bad"></kpi>
</columns>

```html
<kpi label="Response time" value="180" unit="ms" trend="-20" status="good"></kpi>
```

`status` is `neutral`, `good`, `warning` or `bad`.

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

## Board

On a board, tiles are positioned freely. Every element needs an `id`. The positions are not in the text but in `layout.json` in the page's folder. This keeps the text short.

This board is a file of its own in `Visuals/Blocks/overview.viz`:

![Status overview](Blocks/overview.viz)

<card title="Try it" tone="success">
Hover over the status overview, click <b>✎ Edit</b> and drag the tiles around. <kbd>Esc</kbd> brings you back. The new arrangement is then stored in <code>layout.json</code>.
</card>
