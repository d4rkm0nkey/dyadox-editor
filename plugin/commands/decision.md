---
description: Create an architecture decision record (ADR) from the template and fill it with context from the conversation and the code
argument-hint: "<topic of the decision>"
allowed-tools: Bash(dyadox:*), Bash(git log:*), Bash(git diff:*), Read, Write, Edit, Glob, Grep
---

Create a decision on the topic $ARGUMENTS in the Dyadox docs. Write in the language the docs are written in.

1. **Find the template:** the section “Templates” of `AGENTS.md` lists the templates by name (“Vorlagen” in German docs). For decisions it is usually `decision`, in German docs `entscheidung`. If there is none, create it with `dyadox init --templates decision` (German docs: `--templates entscheidung`) and tell the user.
2. **Read the existing decisions:** all pages in the target folder of the template (usually `Decisions/`). If there already is one on the same topic, do not create a second one. If the new one replaces an accepted decision, supersede that one with `--supersedes`. Never rewrite accepted decisions.
3. **Create:** `dyadox new <template> "<short title>" --json` (plus `--supersedes <path of the old page>` if it replaces one). The title names the decision, not the question: “Pulsar instead of Kafka”, not “Which broker?”. The output gives the path of the new page.
4. **Fill in:** context, options, decision and consequences from the conversation and the code. Be specific: which files, services, numbers. Options with pros and cons, including the rejected ones. Enter the affected code in `covers:` (glob patterns such as `src/Messaging/**`), so that `dyadox drift` reports when it changes. Leave the status as the template sets it (`proposed`, in German docs `vorgeschlagen`): the team accepts a decision, not the agent.
5. **Invent nothing:** write reasons that are neither in the conversation nor in the code into the page as an open question (e.g. “Open: why not X?”) and tell the user about them.
6. **Check:** `dyadox check <docs-folder>` without errors. If a `{{…}}` placeholder is left in the page, check reports it.
7. **Report:** path of the page, superseded page (if any), open questions.
