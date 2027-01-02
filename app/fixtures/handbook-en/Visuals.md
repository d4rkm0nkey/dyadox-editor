# Visuals

A visual is a tag like `<flow>` or `<kpi>` right in the middle of the page. Between the tags you write a short description, and Dyadox draws the picture from it.

<flow>
  I write text [start] -> Dyadox draws
  Dyadox draws -> I move things with the mouse: optional
  I move things with the mouse -> Text stays the source [end]
  Dyadox draws -> Text stays the source
</flow>

## Inserting

- **＋ Diagram** in the toolbar (or <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>D</kbd>) shows all types with a description, a preview and a cheat sheet.
- There you choose **Insert** (the visual goes straight into the page) or **As separate file** (it ends up as a `.viz` file in the page's folder, see below).
- Or simply type `<` or `/` and pick from the suggestions.

## All types

| Type | Tag | What for | Page |
|---|---|---|---|
| C4 context | `<c4-context>` | a system and its surroundings | [Diagrams](Visuals/Diagrams.md) |
| C4 container | `<c4-container>` | services, databases and topics of a system | [Diagrams](Visuals/Diagrams.md) |
| C4 component | `<c4-component>` | structure of a single service | [Diagrams](Visuals/Diagrams.md) |
| Deployment | `<deployment>` | what runs where: environments, clusters, servers | [Diagrams](Visuals/Diagrams.md) |
| System design | `<system-design>` | the big picture: clients, gateway, services, caches, queues | [Diagrams](Visuals/Diagrams.md) |
| Messaging | `<messaging>` | events, topics, who publishes and who subscribes | [Diagrams](Visuals/Diagrams.md) |
| Context map | `<context-map>` | bounded contexts and their relationships | [Diagrams](Visuals/Diagrams.md) |
| Class diagram | `<classes>` | data model | [Diagrams](Visuals/Diagrams.md) |
| ER diagram | `<erd>` | tables, columns and cardinalities | [Diagrams](Visuals/Diagrams.md) |
| State machine | `<states>` | status models with conditions and actions | [Diagrams](Visuals/Diagrams.md) |
| Domain story | `<domain-story>` | who does what with what, as numbered sentences (Domain Storytelling) | [Exploring the domain](Visuals/Domain.md) |
| Event storming | `<eventstorming>` | events, commands and policies of a domain | [Exploring the domain](Visuals/Domain.md) |
| Swimlane | `<swimlane>` | a flow across roles, teams or systems, one lane per participant | [Diagrams](Visuals/Diagrams.md) |
| Impact map | `<impact-map>` | goal → actor → impact → deliverable | [Diagrams](Visuals/Diagrams.md) |
| Mindmap | `<mindmap>` | a topic in the center, thoughts around it | [Diagrams](Visuals/Diagrams.md) |
| Org chart | `<org-chart>` | who reports to whom, open positions | [Diagrams](Visuals/Diagrams.md) |
| Tree | `<tree>` | an outline from indented text | [Diagrams](Visuals/Diagrams.md) |
| File tree | `<file-tree>` | folders and files of a project | [Diagrams](Visuals/Diagrams.md) |
| User story map | `<story-map>` | stories by step and release | [Planning and rules](Visuals/Planning.md) |
| Kanban | `<kanban>` | tasks by status, with assignees | [Planning and rules](Visuals/Planning.md) |
| Customer journey | `<journey>` | phases, pain points, mood curve | [Planning and rules](Visuals/Planning.md) |
| 2×2 matrix | `<matrix>` | value and effort, four quadrants | [Planning and rules](Visuals/Planning.md) |
| Risk matrix | `<risk-matrix>` | likelihood and impact | [Planning and rules](Visuals/Planning.md) |
| Decision table | `<decisions>` | rules, checked for gaps and contradictions | [Planning and rules](Visuals/Planning.md) |
| Flow | `<flow>` | processes and states | [Diagrams](Visuals/Diagrams.md) |
| Sequence diagram | `<sequence>` | who calls whom in which order | [Sequence](Visuals/Sequence.md) |
| Git graph | `<git-graph>` | branches, commits, merges and releases | [Diagrams](Visuals/Diagrams.md#git-graph) |
| Timeline | `<timeline>` | roadmaps and milestones | [Timeline](Visuals/Timeline.md) |
| Gantt chart | `<gantt>` | tasks over days and weeks, with dependencies | [Timeline](Visuals/Timeline.md#gantt-chart) |
| Bar chart | `<bars>` | compare amounts, show developments | [Numbers](Visuals/Numbers.md) |
| Pipeline | `<pipeline>` | processing chains with measurements | [Numbers](Visuals/Numbers.md) |
| Key figure | `<kpi>` | one important number | [Blocks](Visuals/Blocks.md) |
| Card | `<card>` | notes, warnings | [Blocks](Visuals/Blocks.md) |
| Columns | `<columns>` | things side by side | [Blocks](Visuals/Blocks.md) |
| Board | `<board>` | freely positioned tiles | [Blocks](Visuals/Blocks.md) |
| Page list | `<page-list>` | pages of a folder with status, date …, keeps itself up to date | [Decisions](Decisions.md#page-list) |
| custom HTML | `<div>`, `<style>`, `<script>` | everything else | [Custom HTML](Visuals/Custom-HTML.md) |

On top of that come the types a documentation brings along itself, in this handbook for example `<status>`.

<card title="Don't like a type?" tone="info">
All types in this table are files in your docs folder, none of them is built in. You can change colors, kinds and arrows, derive variants and create your own types: in the picker dialog with <b>✎ Customize type</b> or <b>New type …</b>. How that works is described under <a href="Customizing.md">Customizing</a>.
</card>

## The shared shorthand

All diagrams with boxes and arrows understand the same notation:

| Notation | Meaning |
|---|---|
| `A -> B` | connection |
| `A -> B: Text` | connection with a label |
| `A --> B` | asynchronous or optional (dashed) |
| `Name [tag]` | kind of element, e.g. `[person]`, `[external]`, `[db]` |
| `Name: Text` | description |
| `Group:` + indented lines | group, e.g. a system boundary |
| `k1 = Name [tag]` and `$k1` | tell apart two elements with the same name |
| `# Text` | comment |

Suggestions help while typing: after `<` the types, inside the tag the attributes, in the diagram the names that already exist, arrows, and kinds in `[…]`. <kbd>Ctrl</kbd>+<kbd>Space</kbd> opens them at any time.

## In the text or as a separate file

Small visuals sit right in the text. Large ones, or those with a lot of custom HTML, you move into a `.viz` file in the page's folder and embed it like an image:

```markdown
![Overview](Visuals/Blocks/overview.viz)
```

That way the text of the page stays short. Other tools do not draw the file: on GitHub you see its title as a link to the file. You will find an example on [Blocks](Visuals/Blocks.md).

## Mermaid

If people also read a page on GitHub or GitLab, write the diagram as a Mermaid block. GitHub, GitLab and Dyadox all draw it, here in the colors of your theme:

```mermaid
flowchart LR
  write[Write a page] --> push[Push]
  push --> github[GitHub draws it]
  push --> dyadox[Dyadox draws it]
```

You find the Mermaid types at the end of the list under **＋ Insert** or after `/`. You change a Mermaid diagram as text, the drawing follows while you type, and the place Mermaid cannot read is marked. For some types the button **Convert to …** makes a Dyadox diagram out of it. That one can do more: you move and connect elements with the mouse, play it step by step, and `dyadox check` also looks at what is in it.

## Viewing and exporting

Select a visual (click it or put the cursor in front of it) and

- <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Enter</kbd> opens it in **full screen** (<kbd>0</kbd> fits it, <kbd>1</kbd> shows the original size),
- <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> **exports** it as SVG, PNG or JPG,
- <kbd>Space</kbd> **plays** a sequence, a flow, a git graph or a domain story step by step: every press shows the next step, after the last one everything again. <kbd>Shift</kbd>+<kbd>Space</kbd> goes back. The same in full screen.

In the editor for diagrams with boxes and arrows you zoom with <kbd>Ctrl</kbd>+mouse wheel or two fingers on the trackpad (<kbd>0</kbd> fits, <kbd>1</kbd> original size) and pan the canvas by dragging with <kbd>Space</kbd> held or with the middle mouse button. Each diagram keeps its zoom until you close the tab. If the diagram is larger than the canvas, a small overview map at the bottom right shows where you are; clicking or dragging in it moves the view.

On a phone or tablet your fingers do the same: tap selects, dragging moves an element, from the blue dot you drag a connection, and a double tap on an empty spot adds an element. One finger on an empty area scrolls, two fingers zoom. On narrow screens the properties of the selected element come up from below, ✕ closes them. The source starts collapsed there.
