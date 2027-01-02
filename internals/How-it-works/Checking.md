---
title: How a pipeline finds a broken diagram
covers:
  - app/server/check.ts
  - app/server/checkComponents.ts
  - app/server/render.ts
  - app/src/core/ready.ts
---
# How a pipeline finds a broken diagram

`dyadox check` contains the parsers of the editor, and `dyadox render` draws with the code of the editor in an invisible browser. So a diagram is not read by two programs with different ideas of what is correct. The two commands find broken pages. Pages that are correct but out of date are the job of [`dyadox drift`](Drift.md).

## A broken page looks fine from outside

If you rename a function, the compiler finds every place that used it. If you rename a page or mistype an arrow, nothing happens. The page still opens, only the diagram is wrong, and somebody notices months later. So a pipeline must be able to say: this page is broken. And an AI agent that writes a page needs the same answer after every step, because it does not see the page.

A checking tool of its own, with its own list of rules, would be right on the first day. Then the editor learns a new arrow, and the tool reports errors for correct pages. People who get wrong errors soon ignore the right ones.

## The same code in three places

The parsers, the scanner for the page and the code for links live in `app/src/core/` and `app/src/plugins/`. They use no browser functions, and a lint rule forbids them to import the interface. So they can be built into the command line as they are. For pictures this is not enough, because only a browser can measure and draw. There the same web app is started with `?render=`. It then loads only what draws a page, and no editor.

## One page with four mistakes

Each message names the place, and most of them know what you meant:

```text
Orders.md:6:15   Error    Link target Paymnet.md is missing – did you mean Payment.md?
Orders.md:13:7   Error    <flow> does not know the attribute “directon”. Possible: direction, layout,
                          look, legend – did you mean direction?
Orders.md:15:1   Error    <flow>: Key $db is not defined – add e.g. "db = Name"
Orders.md:19:1   Warning  "Order-Service" is written "Order service" in Orders.md:14. If it is the same
                          element, write it the same way everywhere – did you mean Order service?
```

The third message comes from `parseGraph`, the parser that draws the diagram in the editor. The check only adds where the diagram starts in the page. The last one is the most useful for large docs: a name means the same element everywhere, so a different spelling is probably a mistake.

To find a diagram, the check must not confuse it with a code example. It overwrites code blocks with spaces before it searches (`maskCode`). The text keeps its length, so every position stays right. Blocks with the language `mermaid` are the exception: for them `check` asks the parser of Mermaid ([how](Mermaid.md#a-mistake-is-a-warning-for-one-command-and-an-error-for-the-other)).

## When is a page finished?

`dyadox render` has to take a picture at the right moment, and the browser has no event for “everything is drawn”. ELK answers from a worker, images load, and a finished diagram can start the next drawing.

So each component reports itself: `beginRender` when it starts, `endRender` when it is done. The shared element does that for every diagram type. `whenRendered` in [ready.ts](../../app/src/core/ready.ts) waits until nobody is busy and every image is there. Then it waits a moment and looks again, because some drawings start only after a timer. Only two quiet looks in a row mean “finished”. After 20 seconds it gives up and names the component that is missing.

The finished page can also be measured. Overlapping boxes, clipped text and weak contrast are found by looking at what the browser really painted, not at what the layout planned.

## When does a pipeline turn red?

Only for what is certainly broken. Everything that needs a look by a person is printed, and the exit code stays 0:

| Command | Exit code 1 | Exit code 0, but printed |
|---|---|---|
| `dyadox check` | errors: a broken link, an unknown arrow, a missing type | warnings, for example two spellings of one name, or a block that Mermaid cannot read |
| `dyadox render` | a diagram with an error or not finished after 20 seconds, a missing picture, no browser found | overlaps, clipped text, weak contrast, scripts that did not run because [nobody allowed them](Login.md#docs-from-strangers) |

`check` can write reports for GitLab, GitHub (SARIF) and JUnit with `--format`. In a large repo, `dyadox check --changed` reports only the pages that the branch touches: the changed ones, and those that contain the name of a changed file. If a diagram type has changed, it reports all pages.

## Limits

- **`check` does not see the picture.** A diagram that is correct but unreadable passes. Use `render`.
- **The parsers are shared, but not every rule.** `check` reads only the base of a diagram: an error in a `variant:` block is shown in the editor but not reported. The other way round, only `check` complains about an unknown attribute.
- **`render` measures diagrams and embedded `.viz` files, not what is around them.** Pale text in HTML that stands directly in a page is not found.
- **Without an installed Chromium browser there are no pictures**, see [decision 6](../Decisions/0006-no-runtime-dependencies-pictures-come-from-an-installed-browser.md).

## In the code

| What | Where |
|---|---|
| All rules in one order | `runCheck` in [check.ts](../../app/server/check.ts), called by `checkDocs` in [checkMermaid.ts](../../app/server/checkMermaid.ts) |
| Diagrams and tags | [checkComponents.ts](../../app/server/checkComponents.ts) |
| Links, “did you mean” | [linkCheck.ts](../../app/src/core/linkCheck.ts) |
| Starting and steering the browser | [render.ts](../../app/server/render.ts), [cdp.ts](../../app/server/cdp.ts) |
| The page in the invisible browser | [renderMode.ts](../../app/src/renderMode.ts) |

What must always hold when you change this code:

- A rule that the editor should show as well belongs in the parser of the shorthand (`app/src/plugins/`) or in `app/src/core/`, without browser and without Node. How to add one: [Add a rule to `dyadox check`](../Guides/New-check.md).
- A component that draws later returns a promise from `render()`. Otherwise nobody knows that it is still busy, and `render` takes the picture too early.
- Every finding of `check` has a line and a column. Agents and pipelines need them to find the place. `render` names the number of the diagram for what it measures, such as an overlap. For an error in the shorthand it gives only the line inside the diagram, so use `check` to find the place.
