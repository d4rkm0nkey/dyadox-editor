# Dyadox plugin for Claude Code

With it, Claude writes Dyadox docs correctly without help: it knows the format and the components, every change is checked at once, and mistakes go straight back to Claude. Claude writes in the language of your docs.

## Install

```text
/plugin marketplace add d4rkm0nkey/dyadox-editor
/plugin install dyadox@dyadox
```

It needs the command `dyadox` (Node.js 20 or later): `npm install -g dyadox` or the package `dyadox-x.y.z.tgz`.

## Contents

| Part | Purpose |
|---|---|
| Skill `dyadox` | Format, way of working and rules. Loads as soon as Claude works in Dyadox docs. |
| Skill `technical-docs` (`/dyadox:technical-docs`) | Write technical docs for a whole codebase: ideas, architecture, walkthroughs, deep dives, decisions recovered from the history, guides and limits, with diagrams. Checks every statement against the code before it reports. Also for a single topic or to improve existing docs. |
| Hook after every change | `dyadox check <file> --json --if-doc` after `Write`/`Edit` of `.md`, `.viz`, `.plugin.yaml`. Errors and warnings go back to Claude; files outside Dyadox docs are left alone. |
| `/dyadox:init` | Set up Dyadox in the repo (`dyadox init`). |
| `/dyadox:docs-from-code` | Write a few first architecture and operations pages with diagrams from the code. For complete docs use `/dyadox:technical-docs`. |
| `/dyadox:update` | Bring the docs in line with code changes since the target branch. |
| `/dyadox:decision` | Create an architecture decision record (ADR) from the template and fill it with context from the conversation and the code. |
| `/dyadox:new-component` | Create a new diagram type by the rules and check it. |

The logic is in the command `dyadox`, the plugin contains only instructions, the hook, the commands and two small scripts of `technical-docs`. Other agents (Codex, Cursor, Copilot) use the same `AGENTS.md` and the same commands; the folder `skills/technical-docs/` is plain Markdown and Node.js, so they can follow it as well.
