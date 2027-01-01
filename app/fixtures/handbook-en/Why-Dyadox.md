# Why Dyadox

Good documentation rarely fails for lack of knowledge. It fails because nobody maintains it. The diagram lives in another tool, the page in a wiki far away from the code, and after three months neither is correct anymore. Dyadox turns this around: the docs live as text right next to the code, still look good, and can be maintained reliably by people **and** by an AI.

<columns>
  <kpi label="Source of truth" value="1" note="text files in a folder"></kpi>
  <kpi label="Formats to learn" value="1" note="Markdown with tags and HTML"></kpi>
  <kpi label="Built-in AI" value="0" status="good" note="you bring your own"></kpi>
</columns>

## The principles

<columns>
  <card title="Text is the source" tone="info">Every page and every diagram is text. The interface is just a second view of it. What you change with the mouse ends up as a small, readable change in the text.</card>
  <card title="Content, not presentation" tone="info">The page says **what** is true. **How** it looks is defined by diagram types and the theme. Nobody wastes time on arrows and colors.</card>
  <card title="Plain files" tone="info">Markdown in a folder, versioned with Git. You can stop using Dyadox at any time and keep readable files.</card>
</columns>

<columns>
  <card title="Consistent through reuse">A diagram type is described once and then looks the same everywhere. The docs feel all of a piece, even when many people write them.</card>
  <card title="No ceiling">If a block is not enough, you write HTML, CSS or your own diagram type. You never hit a limit.</card>
  <card title="Your data, your AI">Everything runs on your computer. You connect an AI yourself, and the docs only leave your computer if you want them to.</card>
</columns>

## For AI developers

When an agent like Claude Code, Codex or Cursor writes a large part of your code, the code grows faster than a person can keep the docs up to date. The obvious answer: the agent maintains the docs too, in the same merge request as the code. For that, the docs need a format an agent can handle safely. That is exactly what Dyadox is built for.

### Everything is text a model understands

An agent cannot change an image. It can barely change a drawing with coordinates. A Dyadox diagram, on the other hand, is a few lines of shorthand:

```html
<c4-context>
  Customer [person] -> Shop: sends goods back
  Shop -> Warehouse: reports return
  Shop -> Payment provider [external]: refunds amount
</c4-context>
```
<c4-context>
  Customer [person] -> Shop: sends goods back
  Shop -> Warehouse: reports return
  Shop -> Payment provider [external]: refunds amount
</c4-context>
Dyadox computes the layout itself. If a person later moves a box with the mouse, the position goes into a separate file (`layout.json`). The text of the diagram stays short, and the agent never has to guess pixels. The same holds for the AI as a **reader**: a diagram as text is much easier for a model to understand than any image.

### Feedback instead of guessing

An agent writes fast, but it does not see what it has done. `dyadox check` checks the whole documentation without a browser: links and anchors, known components and their attributes, the shorthand of the diagrams, and custom diagram types. Every finding names file, line and column:

```text
Returns.md:7:35  error  “status” of <kpi> is “super”. Possible: neutral, good, warning, bad
Returns.md:9:41  error  Link target Returns/Credit-note.md is missing

2 errors in 22 files
```

With `--json` the agent gets the same findings in machine-readable form. This creates a loop that needs no human:

<flow>
  Agent changes code [start] -> Agent updates docs
  Agent updates docs -> dyadox check
  dyadox check -> Agent updates docs: error with location
  dyadox check -> Human reviews in MR [end]: all clean
</flow>

### The agent knows what exists

`dyadox docs` writes a brief guide into `AGENTS.md`: the rules of the docs and all diagram types with attributes and an example. It is **generated** from the components and therefore never goes stale. If there is no `CLAUDE.md`, the command creates one with a reference to it. Your own text in the file is kept.

If the agent needs a diagram type that does not exist yet, it creates it itself: a description file in `components/`, without any program code (see [Customizing](Customizing.md)). From then on the type is available to everyone, with an editor and in the company theme.

### Check where you already check

The docs live in the repository. So they go through the same process as the code:

| Where | What |
|---|---|
| Merge request | the text diff is readable, including that of diagrams |
| Pipeline | `dyadox check --changed --format gitlab` shows findings right at the line in the MR; `sarif` and `junit` work too |
| Pipeline | `dyadox docs --check` fails if `AGENTS.md` no longer matches the components |
| Computer | Dyadox shows the agent's changes immediately while it writes |

### Your AI, your rules

Dyadox brings no AI of its own and sends nothing to third-party servers. In the [AI assistant](AI.md) you connect a local model or your provider. The AI gets targeted tools instead of the whole documentation and shows every change as a comparison first, if you want. The key lives outside the docs folder and never ends up in Git.

## Where Dyadox fits in

There are many good tools for documentation, and most teams use several of them. Dyadox does not want to replace everything. It fills a specific gap: **technical documentation that lives close to the code, looks good and can be maintained by an AI.**

| Kind of tool | What it is good at | Where Dyadox takes a different approach |
|---|---|---|
| Browser wikis | knowledge for the whole company, permissions, comments, quick sharing | Dyadox lives in the repository and changes in the same MR as the code. |
| Diagram languages in Markdown | diagrams as text, widely used | Dyadox mixes diagrams, key figures and custom HTML in one format, with one theme and with mouse editing. |
| Diagram drawing programs | complete freedom for every shape | In Dyadox every diagram is text that a person can change in review and an agent can change without help. |
| Note apps with a Markdown folder | personal knowledge, connections, many extensions | Dyadox is geared towards technical documentation in a team: architecture, processes, data models. |
| Documentation site generators | beautiful, fast sites from Markdown | Dyadox is an editor first: write, draw and check in one place. |

<card title="Together, not against each other" tone="success">
Because everything is plain files, you can also read and change the docs in your other tools, such as VS Code or Obsidian. The diagrams stand there as text, only Dyadox draws them.
</card>

## Is Dyadox right for you?

<columns>
  <card title="A good fit if …" tone="success">
  <ul>
    <li>your docs should live in the Git repository,</li>
    <li>agents write a large part of your code,</li>
    <li>you want to show architecture, processes and data models, not just describe them,</li>
    <li>all pages should look the same, no matter who writes them,</li>
    <li>you would rather type than click.</li>
  </ul>
  </card>
  <card title="Probably not if …">
  <ul>
    <li>you are looking for meeting notes or a team handbook – that is what a wiki is made for,</li>
    <li>several people should write in the same page at the same time,</li>
    <li>you want to draw freely, without text as the source.</li>
  </ul>
  </card>
</columns>

## Get started

The quickest way to convince yourself: read [Getting started](Getting-started.md), rebuild a diagram from the [Visuals](Visuals.md) and then let your own AI write a page (see [AI](AI.md)). How to start Dyadox in your own project is described under [Command](Command.md).
