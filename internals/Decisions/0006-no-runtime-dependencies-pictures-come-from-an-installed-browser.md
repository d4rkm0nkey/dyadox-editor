---
status: proposed
date: 2026-12-05
recovered: 2027-01-01
covers:
  - app/package.json
  - app/server/cdp.ts
  - app/server/browser.ts
---
# 6. No runtime dependencies, pictures come from an installed browser

## Context and problem

`dyadox` runs on developers' machines and in pipelines. There it has to check docs, draw pictures of pages and build a website. Drawing needs a browser, because the diagrams are HTML and SVG that only a browser can measure. The usual packages for this bring a browser of a few hundred megabytes along.

## Options

1. **Puppeteer or Playwright** as a dependency. The comment in `cdp.ts` names both as not needed, without a reason. The tests do use `playwright-core`.
2. **Use the browser that is installed**, with a small client of our own.

You may also ask about: **a second renderer for Node** without a browser. It would draw differently from the editor.

## Decision

Chosen: option 2. [browser.ts](../../app/server/browser.ts) finds an installed Chrome, Edge, Chromium or Brave (on Windows only Chrome and Edge), or a Chromium that Playwright has downloaded earlier. [cdp.ts](../../app/server/cdp.ts) starts it and talks to it over a pipe, “so `dyadox render` needs neither WebSocket nor Playwright or Puppeteer”. All packages are bundled when the command line is built, so the published package lists no `dependencies`.

The same rule explains the MCP server without the official SDK: “the protocol part needed here […] is small, and the package stays free of runtime dependencies” ([mcp.ts](../../app/server/mcp.ts)).

## Consequences

- Good, because `npx dyadox` downloads one package, and no version of anything can conflict with it.
- Good, because pictures, comparison, website and editor use the same drawing code. See [How a pipeline finds a broken diagram](../How-it-works/Checking.md).
- Bad, because without a Chromium browser there are no pictures and no website. `dyadox check` works without one.
- Bad, because small versions of known things have to be maintained here: a DevTools client, the MCP protocol, a text diff, a three-way merge.
- Bad, because bundled packages bring their licenses along, and those must be shipped too.
- Bad, because every large library makes the one package larger. With [Mermaid](0013-draw-mermaid-with-mermaid-itself.md) it has about 10 MB.

## When to reconsider

If Chrome removes the pipe, or if the DevTools client grows far beyond its few methods.

## More information

In effect since the first commit (`1f1b80d`, 2026-12-05). Not recorded: the reason behind “no dependencies” itself, for example size, safety or speed.
