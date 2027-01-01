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
| Hook after every change | `dyadox check <file> --json --if-doc` after `Write`/`Edit` of `.md`, `.viz`, `.plugin.yaml`. Errors and warnings go back to Claude; files outside Dyadox docs are left alone. |
| `/dyadox:init` | Set up Dyadox in the repo (`dyadox init`). |
| `/dyadox:docs-from-code` | Write architecture and operations pages with diagrams from the code. |
| `/dyadox:update` | Bring the docs in line with code changes since the target branch. |
| `/dyadox:decision` | Create an architecture decision record (ADR) from the template and fill it with context from the conversation and the code. |
| `/dyadox:new-component` | Create a new diagram type by the rules and check it. |

The logic is in the command `dyadox`, the plugin contains only instructions, the hook and the commands. Other agents (Codex, Cursor, Copilot) use the same `AGENTS.md` and the same commands.
