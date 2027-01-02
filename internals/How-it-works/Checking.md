---
title: How a pipeline finds a broken diagram
covers:
  - app/server/check.ts
  - app/server/checkComponents.ts
  - app/server/render.ts
  - app/src/core/problems.ts
  - app/src/core/ready.ts
  - app/src/editors/problems.ts
---
# How a pipeline finds a broken diagram

`dyadox check` and the editor use the same parsers and rules, and `dyadox render` draws with the code of the editor in an invisible browser. So a diagram is not read by two programs with different ideas of what is correct. What the pipeline would report is already marked while you write. The two commands find broken pages. Pages that are correct but out of date are the job of [`dyadox drift`](Drift.md).

## A broken page looks fine from outside

If you rename a function, the compiler finds every place that used it. If you rename a page or mistype an arrow, nothing happens. The page still opens, only the diagram is wrong, and somebody notices months later. So a pipeline must be able to say: this page is broken. And an AI agent that writes a page needs the same answer after every step, because it does not see the page.

A checking tool of its own, with its own list of rules, would be right on the first day. Then the editor learns a new arrow, and the tool reports errors for correct pages. People who get wrong errors soon ignore the right ones.

## One set of rules, two ways to show it

The parsers, the scanner for the page and the code for links live in `app/src/core/` and `app/src/plugins/`. They use no browser functions, and a lint rule forbids them to import the interface. So they can be built into the command line as they are.

The same is true for the rules about tags and attributes, in [problems.ts](../../app/src/core/problems.ts). For each mistake they return which characters are wrong, what is wrong with them and, if it is clear what was meant, the change that repairs it. `check` turns the characters into a line and a column. The editor draws a wavy line under them and offers the change as a button.

For pictures this is not enough, because only a browser can measure and draw. There the same web app is started with `?render=`. It then loads only what draws a page, and no editor.

## One page with six mistakes

Each message names the place, and most of them know what you meant:

```text
Orders.md:6:15   Error    Link target Paymnet.md is missing – did you mean Payment.md?
Orders.md:13:7   Error    <flow> does not know the attribute “directon”. Possible: direction, layout,
                          look, legend – did you mean direction?
Orders.md:15:3   Error    <flow>: Key $db is not defined – add e.g. "db = Name"
Orders.md:19:1   Warning  "Order-Service" is written "Order service" in Orders.md:10. If it is the same
                          element, write it the same way everywhere – did you mean Order service?
Orders.md:23:8   Error    <flow>: Unknown arrow ->> – did you mean ->? Allowed are: ->, -->
Orders.md:28:4   Warning  Mermaid cannot read this block: Unclosed node label: the `[` has no closing `]`.
                          Add `]` to close it.
```

The same page in the editor, in the view *Text*:

![The same page in the editor: wavy lines under the wrong characters, and a window that offers to replace directon with direction](Checking/marks.png)

The messages about `$db` and `->>` come from `parseGraph`, the parser that draws the diagram. The fourth one is the most useful for large docs: a name means the same element everywhere, so a different spelling is probably a mistake. It needs all pages, so only `check` reports it, and the editor marks nothing in line 19.

To find a diagram, the rules must not confuse it with a code example. They overwrite code blocks with spaces before they search (`maskCode`). The text keeps its length, so every position stays right. Blocks with the language `mermaid` are the exception: for them the parser of Mermaid is asked ([how](Mermaid.md#a-mistake-is-a-warning-for-one-command-and-an-error-for-the-other)).

## Why nothing turns red in the middle of a word

While you write `Shop -> Payment`, the text is wrong most of the time. `Shop -` is no connection yet, and `<flo` is an unknown tag. An editor that marks each of these states is right and still a nuisance. So [editors/problems.ts](../../app/src/editors/problems.ts) decides not only what is wrong, but also when you see it:

- The text is checked 0.3 seconds after your last key, not with each one.
- Something new on the line in which you are typing waits until you have paused for a second, or until the cursor leaves the line.
- A mark that is already there stays and moves with the text. But it loses its button as soon as you change the marked characters, because the repair was made for the old ones.

A diagram that is drawn in the page shows no marks, because its text is hidden. `F8` goes to the next mistake and opens the text there.

## When is a page finished?

`dyadox render` has to take a picture at the right moment, and the browser has no event for “everything is drawn”. ELK answers from a worker, images load, and a finished diagram can start the next drawing.

So each component reports itself: `beginRender` when it starts, `endRender` when it is done. The shared element does that for every diagram type. `whenRendered` in [ready.ts](../../app/src/core/ready.ts) waits until nobody is busy and every image is there. Then it waits a moment and looks again, because some drawings start only after a timer. Only two quiet looks in a row mean “finished”. After 20 seconds it gives up and names the component that is missing.

The finished page can also be measured. Overlapping boxes, clipped text and weak contrast are found by looking at what the browser really painted, not at what the layout planned.

## When does a pipeline turn red?

Only for what is certainly broken. Everything that needs a look by a person is printed, and the exit code stays 0:

| Command | Exit code 1 | Exit code 0, but printed |
|---|---|---|
| `dyadox check` | errors: a broken link, an unknown arrow, a missing type | warnings, for example two spellings of one name, a typo in a kind such as `[desicion]`, or a block that Mermaid cannot read |
| `dyadox render` | a diagram with an error or not finished after 20 seconds, a missing picture, no browser found | overlaps, clipped text, weak contrast, scripts that did not run because [nobody allowed them](Login.md#docs-from-strangers) |

`check` can write reports for GitLab, GitHub (SARIF) and JUnit with `--format`. In a large repo, `dyadox check --changed` reports only the pages that the branch touches: the changed ones, and those that contain the name of a changed file. If a diagram type has changed, it reports all pages.

## Limits

- **`check` does not see the picture.** A diagram that is correct but unreadable passes. Use `render`.
- **The editor marks less than `check` reports.** Two spellings of one name, line breaks in the middle of a sentence and rules about several pages, such as two decisions with one number, are found only by `check`. So run it before you open a pull request, even if nothing is red.
- **A typo in a kind is a guess.** Every word in brackets is allowed, because unknown ones are free tags. Only a word that is almost a kind is reported, so `[desicion]` is and `[choice]` is not.
- **`render` measures diagrams and embedded `.viz` files, not what is around them.** Pale text in HTML that stands directly in a page is not found.
- **Without an installed Chromium browser there are no pictures**, see [decision 6](../Decisions/0006-no-runtime-dependencies-pictures-come-from-an-installed-browser.md).

## In the code

| What | Where |
|---|---|
| All rules in one order | `runCheck` in [check.ts](../../app/server/check.ts), called by `checkDocs` in [checkMermaid.ts](../../app/server/checkMermaid.ts) |
| Rules about tags, attributes, front matter and Mermaid | [problems.ts](../../app/src/core/problems.ts) in `core/` |
| Loading the types, and names across pages | [checkComponents.ts](../../app/server/checkComponents.ts) |
| Marks, the bar, `F8` and the button in the editor | [problems.ts](../../app/src/editors/problems.ts) in `editors/`. Broken links have marks of their own: [brokenLinks.ts](../../app/src/editors/brokenLinks.ts) |
| Links, “did you mean” | [linkCheck.ts](../../app/src/core/linkCheck.ts) |
| Starting and steering the browser | [render.ts](../../app/server/render.ts), [cdp.ts](../../app/server/cdp.ts) |
| The page in the invisible browser | [renderMode.ts](../../app/src/renderMode.ts) |

What must always hold when you change this code:

- A rule that needs only the text of one page belongs in the parser of the shorthand (`app/src/plugins/`) or in `app/src/core/`, without browser and without Node. Then both can use it. How to add one: [Add a rule to `dyadox check`](../Guides/New-check.md).
- A component that draws later returns a promise from `render()`. Otherwise nobody knows that it is still busy, and `render` takes the picture too early.
- Every finding of `check` has a line and a column. Agents and pipelines need them to find the place. A rule in `core/` returns positions in the text instead, and the caller converts them. `render` names the number of the diagram for what it measures, such as an overlap. For an error in the shorthand it gives only the line inside the diagram, so use `check` to find the place.
