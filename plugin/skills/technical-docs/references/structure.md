# Which pages, and how deep

## Start from questions

Pages exist because someone asks something. Collect the questions first, then the pages follow:

| The reader asks | Kind of page | Form |
|---|---|---|
| What is this, and how do I get into it? | **Start page** `README.md` | one picture, the ideas in one sentence each, paths for different readers |
| How do I have to think about it? | **Ideas** | three to six principles, each with what would go wrong without it |
| Which parts are there, who may talk to whom? | **Architecture** | C4 context and container, boundaries and the rules that hold them |
| What happens when I …? | **Walkthrough** | one concrete case followed from start to end |
| How does this part really work? | **Deep dive** | problem, idea, mechanism, worked example, edge cases |
| Why is it like this and not otherwise? | **Decision** (ADR) | context, options, decision, consequences, with sources |
| How do I add, change or embed …? | **Guide** | steps with files, a check after each, typical mistakes |
| What can it not do, where can I lose something? | **Limits** | every known way to lose data, then other limits, debts and risks with their cause |
| What was that called, where is it? | **Reference** | glossary, map of the repo, configuration, formats, protocols |

Leave out a kind that has no content here. An empty “Security” chapter convinces nobody.

Two lists show what is still missing. **Every way in which the software runs** (command line, server, desktop app, library in another product) needs a page or a section that says what is different there. **Every main way to extend or use it** needs a guide: look at what was added again and again, and at what the public interface is for.

## Size

The number of pages follows from the number of things that are hard to understand, not from the number of folders.

| Repo | Pages, roughly |
|---|---|
| small library or service (to 5,000 lines) | 6 to 9 pages without subfolders: start page, architecture with the ideas, 1 to 2 deep dives, a page on changing it, limits, 2 to 4 decisions |
| product of one team (5,000 to 80,000 lines) | start page, ideas, architecture, 2 to 3 walkthroughs, 5 to 9 deep dives, 6 to 12 decisions, 2 to 4 guides, limits, glossary |
| larger, or several services | the above for the whole in brief, and below it one tree per service or domain |

Twelve excellent pages are worth more than forty average ones, and the team has to maintain all of them.

**Length of a page:** a deep dive about 700 to 1,300 words, a walkthrough or guide 400 to 900, a decision 200 to 500, the start page under 300. If a page gets longer, it usually explains two things, or something that is explained elsewhere already.

## One page owns each explanation

The ideas, the architecture and a deep dive all touch the same mechanism. Without a rule the reader gets the same story three times, and skeptical readers stop at the second. So note in the plan which page *owns* an explanation. All others state the result in one sentence and link:

- The **start page** names the idea. It does not argue for it.
- **Ideas** gives the reason and the cost, and one place where it shows.
- The **deep dive** owns the mechanism and the example.
- The **decision** owns the alternatives and the history.
- A **known gap** has two homes: the deep dive says why, a row in the limits says what happens. Everywhere else a link. Otherwise five pages become wrong on the day somebody closes it. Give the limits page `covers:` as well, it goes stale first.

## Choose the deep dives

Uniform depth is the mark of generated docs. Spend it where it pays. A part deserves a deep dive if at least two of these hold:

- It surprised you, or you had to read it twice.
- A mistake there is expensive: lost data, broken files, a security hole, a broken public interface.
- It changes often, or many other parts depend on it.
- It solves a problem that others solve differently. Developers from outside come for exactly these pages.
- The code alone does not show why it works, such as an invariant, a protocol or an order that must be kept.

Everything else gets one line in the map of the repo. Say so openly: “straightforward, read the code”.

Name a deep dive after the question or the mechanism (“How a drag becomes a text edit”), not after the folder (“The graph module”).

## Folders and order

For a product. A small library puts the same kinds of pages side by side at the top, only the decisions get a folder.

```text
README.md                 start page
Ideas.md
Architecture.md           Architecture/ holds its larger diagrams as .viz
Walkthroughs.md           short overview; one subpage per case
How-it-works.md           overview of the deep dives in reading order
How-it-works/…
Decisions.md              <page-list> of all decisions, with an introduction
Decisions/0001-….md
Guides.md
Guides/…
Limits.md
Reference.md              glossary, map of the repo, configuration
```

- Set `order:` in the front matter of every page with subpages, and of `README.md` for the top level. The alphabet is no reading order.
- Overview pages (`How-it-works.md`) say in one sentence per subpage which question it answers, and in which order to read them. They are not empty shells.
- Names of files in the language of the docs, all in the same style. `dyadox new` writes them in lower case with hyphens; rename the new page if the others look different.
- If good docs exist already, keep their structure and add what is missing. Link to a README, a format description or a contributing guide that is right instead of repeating it.

## Paths through the docs

The start page offers two or three ways in, by intent, each with three to five links in order: “I want to understand how it works”, “I want to change something”, “I am deciding whether to use or trust it”. A reader with fifteen minutes should get the picture, the ideas and one deep dive.

## The plan

One entry per page in `plan.md`:

```text
[ ] How-it-works/Uploading.md
    Question:   What happens to a 3 GB video if the train enters a tunnel, and why does it not start again?
    Takeaway:   The server counts the blocks, not the phone. So a phone that has forgotten everything can still go on.
    Visuals:    states of an upload (states) · connection lost at block 212 (sequence, steps) · one video in blocks (own HTML)
    Example:    "connection lost at block 212", run for real, output in notes/upload.md
    Code:       src/upload.ts, src/blocks.ts
    Owns:       states of an upload, the block protocol (Ideas and Architecture only link here)
    Hard part:  the last block arrived, its answer did not
    Decisions:  the server counts instead of the phone
```

If you cannot fill in “Takeaway” with a statement someone could disagree with, the page has no point yet.

Below the pages:

- **Vocabulary:** one term per concept with its meaning, and the exact name of every element that appears in diagrams. Dyadox treats equal names as the same element across all pages and warns about different spellings.
- **Left out:** parts without a page, each with the reason.
- **Open questions** for people.
