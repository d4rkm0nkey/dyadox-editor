---
title: How it works
order: [Text-to-page, Editing-diagrams, Layout, Page-editor, Saving, Undo, Live-editing, Diagram-types, Mermaid, Checking, Drift, Login, Desktop-app]
---
# How it works

These pages explain the parts that you would not understand from the code alone. Each one starts with a problem, shows why the obvious solution fails, and then follows one real example through the code. At the end of each page are its limits, and a table that says where the code is. You can read them in any order. If you have no preference, begin with the first two, because the others build on them.

## From text to picture and back

1. [How a text becomes a page that knows its place](How-it-works/Text-to-page.md): how does a drawing know which characters it came from?
2. [How a click becomes one changed line](How-it-works/Editing-diagrams.md): how can you draw with the mouse without spoiling the file?
3. [How a diagram gets its layout](How-it-works/Layout.md): how can a diagram lay itself out and still respect the box you moved?
4. [How the page editor hides Markdown](How-it-works/Page-editor.md): where is the cursor when the characters around it are invisible?

## Several writers, one file

5. [How a keystroke reaches the disk](How-it-works/Saving.md): what happens when Git, an agent or a second window changes the file while you type?
6. [One undo for all files](How-it-works/Undo.md): what does Ctrl+Z take back if an action changed twenty files, or if somebody else typed in between?
7. [How two people type in the same line](How-it-works/Live-editing.md): how do two browsers end up with the same text?

## Around the editor

8. [How a YAML file becomes a diagram type](How-it-works/Diagram-types.md): why is `<flow>` not part of the program, and how do updates reach you?
9. [How a Mermaid block gets the colors of your docs](How-it-works/Mermaid.md): how can GitHub and Dyadox draw the same block, each in its own look?
10. [How a pipeline finds a broken diagram](How-it-works/Checking.md): how do `check` and `render` see a mistake that looks fine from outside?
11. [How Dyadox finds pages that may be out of date](How-it-works/Drift.md): which pages may be wrong since the last change?
12. [Why a server on your own computer asks who you are](How-it-works/Login.md): what could a website do to a local server, and what can a page do to you?
13. [How the desktop app saves without a server](How-it-works/Desktop-app.md): what is different if the same editor talks to Rust?
