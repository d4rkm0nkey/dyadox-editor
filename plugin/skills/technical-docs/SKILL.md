---
name: technical-docs
description: Write outstanding technical documentation for a codebase as Dyadox docs - how the software works inside, for developers who want to understand it and for the team that will change it. Covers the ideas behind the code, architecture, walkthroughs, deep dives into the hard parts, decisions (ADRs) recovered from the history, guides for changes and known limits, with diagrams that explain, and every statement checked against the code. Use it whenever someone wants technical docs, architecture docs, developer or internals docs, onboarding docs for a codebase, an explanation of how a project works that should be kept, ADRs for a system that already exists, or wants existing technical docs reviewed or made better, even if they do not mention Dyadox. For a few quick first pages use /dyadox:docs-from-code, to follow a code change /dyadox:update.
---

# Technical docs that developers trust

You write for two readers. One is a developer who wants to know how this software works inside. The other will change it next week. Both are skeptical: they have seen generated docs before, and after the first wrong statement they stop believing the rest. So the docs have to pass three tests:

- **True.** Every statement can be found in the code, was observed by running it, or is marked as open.
- **Explaining.** After reading, someone can predict what the system does in a case the docs do not mention. That takes the ideas behind the code, not a list of its files.
- **Useful.** Someone with a change in mind finds where it goes, what else is affected and how to check it.

What gives generated docs away, and what this skill works against: pages that retell the folder structure; the same shallow depth everywhere; adjectives instead of facts; diagrams with five boxes that say “frontend, backend, database”; reasons invented after the fact; nothing about what goes wrong.

Language: these instructions are in English, the docs are written in the language of the docs (or of the README if there are none yet). The examples in this skill come from an invented app that uploads photos. Take their form, not their content.

## Which job is it?

| The user wants | Do |
|---|---|
| docs for the whole project | all steps below |
| one topic (“explain the sync protocol”) | steps 1 and 2 for that part, then one deep dive, its decisions, step 7 |
| existing docs reviewed or improved | step 1, then [review.md](references/review.md) on what is there; show the findings with the worst first, fix them, add what is missing by steps 3 to 7 |
| decisions written down | steps 1 and 2, then [decisions.md](references/decisions.md) and step 7 |

## Working files

This is a long job, and your context will not hold all of it. Keep notes and plan in `<docs>/.dyadox/technical-docs/` (Dyadox skips that folder, and `dyadox init` makes Git ignore it; check with `git check-ignore`). After an interruption read `plan.md` there first: it says what is done.

## 1. Set up

1. `dyadox --version`. If it is missing, tell the user: `npm install -g dyadox` (Node.js 20 or later), and stop. Inside the Dyadox repo itself use the build, `node app/dist-cli/dyadox.mjs`.
2. Find the docs folder: one with `AGENTS.md` that contains “dyadox:begin”, usually `docs/`. If there is none, create it with `dyadox init <folder> --lang <code>`. Check with `git check-ignore <folder>` that Git does not ignore it. If it does, that folder is somebody's private one: take another name, such as `internals/`, and say so.
3. Read its `AGENTS.md`: the rules at the top, “For all diagrams with boxes and arrows”, and the list of headings. It is long; read the section of a component when you use it. Use only components that are in there.
4. Settle who may read the docs. In a public repo everything you write is public. Notes that Git ignores, tickets and chats may tell you where to look, but do not quote, link or publish what stands only there without asking.

## 2. Understand the system

Good docs are mostly good reading. Plan for more effort here than for the writing.

1. Run `node <this skill>/scripts/survey.mjs <repo> --docs <docs>`. It shows where the code is, what everything imports, what changes often and together, where comments and commits give reasons. It points to places, it does not replace reading them.
2. **Follow real paths.** Take two to four things the software does for its users and follow each through the code from the first line to the last effect: the request, the keystroke, the command. Read the files on the way in full.
3. **Read the hard parts in full**, with their tests: what is imported everywhere, large and changed often, or carries many comments with reasons. The names of the tests are a list of cases somebody ran into.
4. **Run it.** Build it, run a command, call the API, look at the files it writes. Keep the real output: it becomes the worked examples, and it settles what the code leaves unclear. Keep the software away from the user's own data: a copy outside the repo, its own port, and config, state and home folders redirected into a scratch folder. Put all of that into a small wrapper script that also keeps it from opening windows, and give subagents only this script: in the trials a sentence in the prompt was not enough. Two experiments are worth more than hours of reading:
   - **Break it on purpose.** Change one thing that looks essential (an order, a check, a default) and run the tests. What fails shows what protects it; what does not fail is the most useful warning you can give the team.
   - **Run old releases against today's code** if there is a file format, a protocol or a public interface. It settles every question about compatibility.
5. **Take notes** per part of the system, in `notes/<part>.md`, one line each with its source:

   ```text
   FACT      a photo is sent in blocks of 4 MB                             src/upload.ts:212
   WHY       phones lost the connection before large videos were through   commit 3fa91c2
   SURPRISE  the server counts the blocks, the phone only asks             src/upload.ts:340
   LIMIT     two phones with the same photo upload it twice                src/hash.ts:18
   OPEN      why does the cleanup wait 30 days?
   ```

   What has no source does not go into the docs as a fact. Where comment, old notes and code disagree, the code is right about what happens; the disagreement itself is worth a note.

A small library needs one notes file, not one per part. In a large repo let subagents read one part each, all at once, and have each write its notes file in this form. Then read the central files yourself anyway: you cannot explain what you only know from a summary.

**Before you go on,** write `model.md`: how the system works, in ten sentences without looking, and the three to six ideas from which most of the rest follows. For each idea: what would go wrong without it? If this is hard to write, you have not read enough, and the docs would show it.

## 3. Plan

Read [structure.md](references/structure.md). Write `plan.md`: for every page the question it answers, the one thing the reader takes away, its visuals, the code it covers. Decide where the pages will be read, because GitHub and GitLab draw Mermaid but no Dyadox diagrams ([which notation](references/visuals.md#where-will-the-page-be-read)). Add the vocabulary: one name for each concept and each element in diagrams, used on all pages.

Then test the plan before you write: put down 15 questions that real readers will have, at least five of them with a concrete change in mind (“I want to add …”, “I want to embed it in …”), and note the page that will answer each. A question without a page is a missing page. Found now it costs a line in the plan; found by the reader test at the end it costs a page, its checks and a second round.

Show the user the plan in short, with the questions only people can answer (mostly: why something is the way it is). Wait for the answer, unless they asked you to work through without stopping. Then write the questions down as open and go on.

## 4. One page first

Write the hardest deep dive completely: text, visuals, rendered and looked at, checked by step 7. Read [writing.md](references/writing.md) and [visuals.md](references/visuals.md) before. This page sets the level for all others. If it would not convince an experienced developer who knows nothing of the project, more pages like it will not either: improve it before you go on.

## 5. The other pages

Write in this order: deep dives, walkthroughs, guides, limits and reference, then architecture and ideas, and the start page at the end. Pages that sum up come last, because they are where false promises arise: “always”, “nobody”, “the only way”, while the deep dive below lists the exceptions. Put the exception next to the claim.

With subagents, give each of them the finished page as a model, writing.md and visuals.md, its entry in the plan, the notes and the vocabulary. Then go over every page yourself. Docs by several writers need one editor: the same terms, no explanation twice, links where one page builds on another.

Tick off every finished page in `plan.md`.

## 6. Decisions

Read [decisions.md](references/decisions.md). Recover the decisions that shape the system from commits, comments and code, and write one page for each. The reasons must come from a source. A reason you made up is the worst mistake in these docs, because nobody can tell it from a real one.

## 7. Verify

Read [review.md](references/review.md) and do all of it: the checkers, the skeptic, the fact check, the reader test, a look at every rendered page. Writing and checking are different states of mind; use fresh subagents for the checks if you can.

Do not take clean checkers for correct docs. In both trials of this skill the mechanical checks were green while about one statement in 25 was still wrong, and the second round found new mistakes in the corrected text, once a recipe with a security hole. So plan for two rounds: text that was rewritten is new text.

If you find a security hole, tell the user and keep it out of the docs, out of commits and out of issues. Then look for the promise that it breaks: a page that says “no script runs here” while you know a way around it has to be reworded, without giving the way away.

## 8. Hand over

1. Every page that describes code has `covers:` in its front matter, so that `dyadox drift` reports it when that code changes. This is what keeps the docs true after you are gone.
2. Copy the templates from `assets/templates/` of this skill into `<docs>/templates/`, so that the team writes further pages in the same form with `dyadox new`. Translate them into the language of the docs, and set `folder:` to the folder where such pages are in these docs (`.` if they are at the top). Then run `dyadox docs`.
3. If the repo has a pipeline without `dyadox check` and `dyadox drift`, offer to add them. Offer a link to the docs in the README. Do neither without being asked.
4. Report briefly: where the docs are and how to open them (`dyadox <folder>`), which pages to read first, what the checks found and what you did about it, and what is open: questions for people, decisions that need someone to confirm them, parts without a page and why. Add the bugs and security holes you came across, sorted by damage, and say for each whether you saw it happen or only read it in the code.
