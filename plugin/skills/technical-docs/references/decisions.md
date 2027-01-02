# Recovering decisions

A system that exists is full of decisions nobody wrote down. Recovered with care, they are the part of the docs the team values most. Invented, they do damage: someone keeps a bad solution because of a reason that never existed.

## What deserves a page

A decision belongs here if all three hold:

- There was a real alternative that a competent developer might have chosen.
- It is expensive to reverse, or it shapes many places in the code.
- A newcomer asks “why on earth …?” or is about to “fix” it.

Not: the choice of a linter, a framework everybody uses, anything whose reason is “that is how one does it”. Six good ones are better than twenty.

## Where to find them

1. The survey: “Commits that may hold a decision” and “Comments that give a reason”. Read the full commit with `git show`.
2. Issues, pull requests and merge requests. The discussion often holds the reason that the commit leaves out; the number is in the commit or the changelog. Use the tool of the platform (`gh`, `glab`) or the public page. Cite them by number with a link. Without access, list the numbers as open questions.
3. What was reverted, withdrawn or deprecated, from the changelog and commits such as “switch back to”. Nothing explains a decision better than the alternative that failed in production.
4. Removed and replaced things: `git log --diff-filter=D --summary`, and `git log -S'<name>' --oneline -- <path>` for when something came and went. A replaced solution is an option that was really tried.
5. What is missing: no database, no framework for X, no server where one would expect it. Check whether something says why.
6. Rules the code enforces: lint rules, tests of the architecture, comments with “must not”.
7. Existing ADRs, README, changelog, contributing guide. Private notes only as a hint where to look (see step 1 of the skill).
8. The people. Collect the questions and ask them together, each with what you found out already: “The cleanup waits 30 days before it deletes an original (sweep.ts says so), but not why. Was it about support cases, or about the law?”

## Evidence

Every reason in a decision carries its source. Three cases, and the page shows which one it is:

| Source | How to write it |
|---|---|
| **Documented:** commit, comment, changelog, a person said so | state it, with the source: “because phones lost the connection before large videos were through (commit `3fa91c2`)” |
| **Visible in the code:** the consequence can be seen, the motive cannot | state the effect, not the motive: “This means the server does not need to know the format”. Not: “The team wanted …” |
| **Unknown** | “Not recorded: why X was not used.” Put it under “Open” |

The same for the options. List as an option only what was really considered or tried. If readers will ask about an obvious alternative that left no trace, put it below the options under “You may also ask about”, with its effect on this system, and explain once on the overview page that these are alternatives without a source. Between the numbered options it would look as if someone had weighed it, and a note “not recorded” on every second option makes the whole page doubtful. Before you call an alternative unmentioned, search the history too, including files that were deleted.

## Writing them

Create each page with `dyadox new decision "<Title>"` (the template is listed in `AGENTS.md`), one after the other so that the numbers are right, in the order in which the decisions were made.

- **The title is the decision:** “The server counts the blocks, not the phone”, not “Upload protocol”.
- **Date:** the day the decision took effect in the history. The template fills in today, replace it.
- **Status:** leave it `proposed` as the template sets it. The code already works this way, but nobody from the team has confirmed the record. Add `recovered: <today>` to the front matter and explain both on the overview page: “Recovered from code and history. *Proposed* means: in effect, not yet confirmed by someone who was there.” When someone on the team confirms a record, set it to `accepted`.
- **Deciders:** the template fills in the Git user. Replace it by the people who are known to have decided, not simply the author of the commit, or remove the line.
- **covers:** the files in which the decision can be seen, as narrow as possible. Then a change there raises the question whether the decision still holds.
- **Context** as it was at that time: what hurt, with a concrete example.
- **Consequences** honestly in both directions. A decision without disadvantages was none. Say which page or test shows the effect.
- **When to reconsider:** the condition under which the decision should be reopened, if one follows from the reasons.
- Link the deep dives to the decisions and back. A small before/after helps if the decision replaced something: a graph with `variant:`.

If the person who decided tells you the reason, write it down in their sense, set `status: accepted`, and drop the “not recorded” for it.

Decisions that were later replaced are worth a page as well (`status: superseded`), if their failure explains today's solution. Create the newer one with `--supersedes`.

The overview page `Decisions.md` introduces them in a few sentences, grouped by what they are about if there are many, and lists them with `<page-list from="Decisions" columns="number, title, status, date" sort="number"></page-list>`.
