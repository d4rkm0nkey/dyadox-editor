# Customizing

You don't like a diagram, or you are missing a visual? Then change it. No diagram type is hard-wired: every type you see in this handbook is a file in your docs folder. You can change or delete any of them, or add new ones.

Two places define how the whole documentation looks. Both are plain files in the docs folder and appear in the tree under “Diagram types”, not among the pages.

| File | Content |
|---|---|
| `theme.css` | colors, fonts, spacing as CSS variables |
| `components/**/*.plugin.yaml` | your own diagram types and customized built-in types; subfolders such as `components/architecture/` are categories |

## The theme

This handbook has its own `theme.css`. It only contains the values that differ from the default:

```css
:root {
  --doc-primary: #0f766e;   /* main color: links, highlights */
  --doc-system: #1e5aa8;    /* your own systems in diagrams */
  --doc-radius: 10px;       /* corners */
}
```

Dyadox computes the grays from three inputs: `--doc-hue` (base tone as an OKLCH hue, default 270), `--doc-primary` (accent) and `--doc-contrast` (0 normal, 1 high; automatically 1 when the system asks for more contrast). Surfaces, lines and `--doc-muted` are mixes of `--doc-bg` and `--doc-text`, people get the color of `--doc-primary`. If you set one of these values yourself, your value applies.

Important variables: `--doc-primary`, `--doc-system`, `--doc-person`, `--doc-external`, `--doc-success`, `--doc-warning`, `--doc-danger`, `--doc-bg`, `--doc-surface`, `--doc-text`, `--doc-muted`, `--doc-border`, `--doc-font`, `--doc-font-mono`, `--doc-radius`, `--doc-radius-s`, `--doc-node-radius`, `--doc-series-1` … `--doc-series-4`, `--doc-series-ink` (text of the values in bars, black).

For filled areas with text on them (participants in the sequence diagram, story map headers, end nodes) every role has a pair: `--doc-<role>-fill` is the area, `--doc-<role>-ink` the text on it. Roles: `primary`, `person`, `system`, `external`, `success`, `warning`, `danger`, `dark`. Without own values the area is the role's color (`--doc-person-fill` = `--doc-person`) and the text is `--doc-on-primary`: white in the light design, almost black in the dark one, where the colors are light. If a color stays dark in the dark design, set the text there yourself, e.g. `--doc-system-ink: #fff;`. Every pair needs at least 4.5 : 1, light and dark; `dyadox render` reports a weak pair with the names of the variables and the color scheme. Custom HTML uses the pairs the same way: `background: var(--doc-primary-fill); color: var(--doc-primary-ink);`.

<card title="Try it" tone="success">
Open <code>theme.css</code> in the docs folder with a text editor and set <code>--doc-primary</code> to <code>#c2410c</code>. Dyadox picks up the color immediately, without reloading.
</card>

## Changing an existing type

This is how you open the file of a type:

- In the picker (**＋ Diagram**), select the type and click **✎ Customize type**, or
- in the tree under “Diagram types”, click the file, e.g. `processes/flow.plugin.yaml` for `<flow>`.

The **workshop** opens with a live preview. Every change immediately affects all pages that use the type. If the file contains an error, the workshop shows the line, and until it is fixed the last working version applies.

### Where is the type used?

In the tree, next to each diagram type, you see how often it occurs in the docs. A faint 0 means: not used anywhere. At the very bottom of the workshop, **Usages in the documentation** lists all places (file, line, heading), ten per page. A click on “N usages” at the top jumps there. If you expand a place, it redraws live with every change to the description. With **Show all** (with several pages: **Show this page**) you can see before saving whether anything breaks. If the type check reports a problem at a place, it shows a red warning sign. **Open** jumps to the place in the page.

Otherwise the **preview** shows the example from `template`. With the selection next to it you can take a place from the docs instead, for example a large real diagram. Code blocks and inline code like `<flow>` in a guide do not count as usage.

Typical changes to the flow `<flow>`:

```yaml
tags:
  start: { label: Start, color: success, shape: pill }
  decision: { label: Decision, color: system, shape: hexagon } # different color
  external: { label: Third-party system, color: external }     # new kind [external]
arrows:
  "->": { label: Transition }
  "-->": { label: optional / later, dashed: true }
  "..>": { label: Data handover, dashed: true }                # new arrow
```

After that you can write `Parcel service [external]` and `A ..> B` in every flow. Autocompletion and the cheat sheet know the new kinds and arrows immediately.

<card title="Broke something?" tone="info">
If you delete the file, the type disappears from the docs. You get it back with <b>+ Diagram type</b> → <b>Use an example</b>. There you find all bundled types that are currently not in the docs, in their original state.
</card>

## A custom block

The folder `components/` contains `status.plugin.yaml`. It defines the tag `<status>` from HTML and CSS, without any program code:

<status state="done">Read the handbook</status>
<status state="in-progress">First page of my own</status>
<status state="open">Build my own diagram type</status>

## A custom diagram type

Diagram types with boxes and arrows are also just description files. They define which kinds (`[tag]`) exist, how they look and which arrows are allowed. A new type automatically gets the graph editor, autocompletion, cheat sheet and picker.

Here's how:

1. At the bottom of the tree, **+ Diagram type** (or **New type …** in the picker).
2. Choose **Diagram** (boxes and arrows) or **Building block** (attributes and HTML like `<status>`) and give it a name.
3. The **workshop** opens with a commented template and a live preview.
4. The **Field help** in the workshop explains every field.

A small example:

```yaml
name: network
title: Network plan
icon: network
description: Computers and connections
direction: lr
node: { color: surface, shape: box }
tags:
  server: { label: Server, color: system }
  firewall: { label: Firewall, color: danger }
arrows:
  "->": { label: Connection }
  "-->": { label: VPN, dashed: true }
template: |
  Internet [firewall] -> Web [server]: 443
  Web --> Backup [server]
```

For `icon`, use the name of an app icon such as `network`, `chart` or `workflow`, or one of the diagram icons such as `flow`, `erd` or `swimlane`. The **Field help** lists them all. Emojis work too, but do not match the other icons visually.

`shape` chooses the shape of a kind: `box` (default), `pill` and `circle`, plus `hexagon` for decisions, `cylinder` for databases and storage, `queue` for queues, `person` and `document`. The color from `color` fills these shapes too. A group can carry a kind too (`Production [environment]:`): its `kind` then shows as a mark next to the group's title, as in the [deployment](Visuals/Diagrams.md#deployment).

Fields that change the arrangement: `layout` chooses between `layered` (layers, default), `tree` (compact tree), `radial` (branches right and left of the center, like the [mindmap](Visuals/Diagrams.md#mindmap)) and `list` (indented list, like the [file tree](Visuals/Diagrams.md#file-tree)). With `outline: true` the indentation makes the tree, without arrows, as in the [tree](Visuals/Diagrams.md#tree). With `lanes: true` the top-level groups become lanes, as in the [swimlane](Visuals/Diagrams.md#swimlane). With `numbered:` a number at the start of an arrow label becomes a step in a circle, and the editor suggests the next number when connecting, as in the [domain story](Visuals/Domain.md#domain-storytelling). With `transitions: true` an arrow label is a transition `event [condition] / action`, and each part gets its own type, as in the [state machine](Visuals/Diagrams.md#state-machine). A kind with `rank: first` always stands at the start of the flow, one with `rank: last` at the end, like start and end in the [flow](Visuals/Diagrams.md#flow). In a tree a kind with `rank: side` stands beside the line below its predecessor, like the staff position in the [org chart](Visuals/Diagrams.md#org-chart).

## A variant with its own name

Some visuals have built-in behavior that cannot be described: timeline, sequence diagram, matrix, board, columns and a few more. From them you derive a variant with `extends`. The behavior stays the same; title, example and look are yours.

For example a matrix for priorities under a name of its own, as `components/planning/priority-matrix.plugin.yaml`:

```yaml
extends: matrix          # the behavior of the 2×2 matrix
name: priority-matrix    # new tag <priority-matrix>; without name, <matrix> itself is customized
title: Priorities
icon: ⭐
description: Initiatives by effort and value
css: |
  .q0 { fill: color-mix(in srgb, var(--doc-success) 14%, var(--doc-bg)); }
template: |
  <priority-matrix x="Effort" y="Value" quadrants="Quick wins, Big projects, Fill-ins, Time sinks">
    Size advisor: 3, 8
  </priority-matrix>
```

Only `extends`, `name`, `title`, `icon`, `description`, `useWhen`, `css` and `template` are allowed here. Your own CSS is appended after the built-in CSS and overrides it. Which classes exist is listed as a comment at the end of the file that **✎ Customize type** opens.
