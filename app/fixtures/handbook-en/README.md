---
order: [Why-Dyadox, AI, Command, Customizing, Decisions, Editing, Getting-started, Keyboard, Pages, Visuals, Writing]
---

# Dyadox handbook

Welcome! This handbook is itself a Dyadox documentation. Everything described here you can try out right on the page. Feel free to change anything: it is your own copy.

<columns>
  <kpi label="Visual types" value="13" note="diagrams, timeline, key figures …"></kpi>
  <kpi label="File format" value="1" note="Markdown with tags and HTML"></kpi>
  <kpi label="Mouse-free" value="100" unit="%" status="good" note="every action also by keyboard"></kpi>
</columns>

## What is Dyadox?

Dyadox is a Markdown editor whose pages can embed diagrams, key figures and your own HTML. The page holds only the **content**. How something **looks** is defined by reusable diagram types and a shared theme.

<card title="The most important rule" tone="info">
Everything lives as **plain text files** in a folder. You can version the docs with Git and read them in VS Code, Obsidian or GitLab. Dyadox is just a more convenient view on them.
</card>

## The way through the handbook

| Page | What you learn there … |
|---|---|
| [Why Dyadox](Why-Dyadox.md) | the idea behind it, what Dyadox brings to AI developers and where it fits in |
| [Getting started](Getting-started.md) | the interface in 5 minutes: read, write, save |
| [Pages](Pages.md) | create, move and link pages; why every page is also a folder |
| [Writing](Writing.md) | Markdown, toolbar, slash menu, tables, tasks |
| [Visuals](Visuals.md) | all diagram types and the shared shorthand |
| [Editing](Editing.md) | edit diagrams with the mouse: move, connect, rename |
| [Decisions](Decisions.md) | architecture decisions (ADRs), page templates, overviews that maintain themselves, and backlinks |
| [Customizing](Customizing.md) | your own diagram types and the company theme |
| [Keyboard](Keyboard.md) | search, command palette, jump mode, Vim mode |
| [AI](AI.md) | connect your own AI that searches and writes in the docs |
| [Command](Command.md) | the `dyadox` command, settings, export |

<card title="On the Mac" tone="info">
This handbook writes the shortcuts for Windows and Linux. On the Mac: <kbd>Ctrl</kbd> → <kbd>⌘</kbd>, <kbd>Alt</kbd> → <kbd>⌥</kbd>, <kbd>Shift</kbd> → <kbd>⇧</kbd>. The shortcut overview in the app (<kbd>?</kbd>) always shows them to match your computer.
</card>

## Three things to try

- [ ] Click into this text and add a sentence. It is saved automatically.
- [ ] Move the mouse over the key figures above and click **✎ Edit**.
- [ ] Press <kbd>Ctrl</kbd>+<kbd>K</kbd> and type “time”. This is how you find every page and every visual.

> Broke something? No problem: `dyadox handbook ~/Handbook-New` creates a fresh copy.
