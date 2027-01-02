# Writing the pages

1. [The first paragraph](#the-first-paragraph)
2. [Deep dives](#deep-dives)
3. [The other kinds of pages](#the-other-kinds-of-pages)
4. [Sentences](#sentences)
5. [Code, names and numbers](#code-names-and-numbers)

## The first paragraph

It answers the question of the page. Someone who reads only this paragraph goes away with the right idea. No “This page describes …”, no history, no definition of what documentation is.

> ~~This page describes the upload mechanism of the app. Uploading is a crucial part of any photo app and consists of several components.~~
>
> A video goes to the server in blocks of 4 MB, and the server remembers which ones it has. If the connection breaks, the phone asks and sends only the rest, even after a restart. This page follows one video to the server and then breaks the connection in three places.

## Deep dives

A deep dive explains a mechanism so that the reader could have thought of it. This order works, because each step raises the question that the next one answers:

1. **The problem**, concretely: an input, a situation, a number. What is hard about it?
2. **The obvious solution and where it fails.** Show the failure with an example. This is what makes the real solution understandable, and it is missing in almost all docs. If the history shows an earlier attempt, use that one. Otherwise present it as a thought, not as history.
3. **The idea**, in one or two sentences that can be remembered, before any detail.
4. **The mechanism:** the steps, with the central visual and the few lines of code that carry the idea.
5. **A worked example:** real data through the mechanism, with the values in between. Produce it by running the code, not by thinking.
6. **Where it gets difficult:** the cases that shaped the code. What happens on error, at the same time, when empty, when huge, on abort? The tests name them.
7. **Limits:** what it does not do, and what that costs.
8. **In the code:** a short table of where to find what, which tests protect it, what to watch out for when changing it. State the invariants: what must always hold, and who relies on it.

Headings say what the section states, not which step of this list it is: “Starting again never finishes on a train”, not “Problem”. Someone who reads only the headings gets the argument.

This is the order of an argument, not a form to fill in. Leave out a step that has no substance here, join two that belong together, let the example carry the whole page if it can. Deep dives that all have the same eight sections, each ending in a punch line, read like a machine wrote them, and readers notice by the third page. Let the mechanism choose the form: a protocol is told along its messages, a parser along one input, a state along its exits. One thought per page: a page that explains two mechanisms is two pages.

## The other kinds of pages

**Start page.** What the software does, in two sentences. One picture of the whole with links into the docs. The ideas, one line each. The paths for different readers. How old and how mature the software is, in one sentence, and the version the docs describe: skeptical readers look for that first. Also say which parts these docs do not explain and where their code is, and whether changes from outside are welcome: someone who finds such a gap alone trusts the rest less. That the examples come from real runs belongs here, once, not on every page.

**Ideas.** The principles from which a reader can derive the rest. Per idea: the statement, what it means in the code (with one place to look at), what would happen without it, what it costs. An idea that costs nothing is a platitude (“clean separation of concerns”), leave it out. Where the code makes an exception, name it in the same paragraph; the reader who finds it alone will doubt the other ideas.

**Architecture.** Context first, then the parts that run, then the parts of the code. Say for every boundary what crosses it and what must not, and who enforces that (a lint rule, a test, only habit). Explain the arrow that is missing.

**Walkthrough.** One named case with real values: “You upload a video of 3 GB from a train”. Follow it through all parts as a numbered story, with a sequence diagram in steps next to it. Each step: what happens, where (file and function), and the one thing worth knowing there. Link to the deep dives instead of explaining everything.

**Guide.** For one change that people really make (the history shows which: look at what was added again and again). Before the first step, how to find out whether the thing exists already: people rebuild what they did not find. Steps with the exact files, after each step how to see that it worked, at the end the mistakes that tests or reviewers catch. Try the guide yourself on a copy outside the repo. A guide nobody has tried is a guess. People copy recipes without thinking, which makes them the most dangerous text in the docs: also try the case in which yours does damage, such as another configuration, old data, or somebody who means harm, and write down what you find.

**Limits.** First a complete table of the ways to lose data or get wrong results: what happens, why, and whether it is a gap or the price of a decision. Then what is known to be slow, incomplete, fragile or unsafe, with the cause and what would have to happen. Say which of them you saw happen and which you only read in the code. “Not measured” is a task, not a limit: generate ten, a hundred and a thousand times the usual amount of data and look. In a trial of this skill, this took minutes and found a size from which the program did not start at all. This page earns more trust than any other. State facts, without apology and without blaming anyone. A trap for people who call or configure the code wrongly belongs here. A hole that someone without rights could use in a correctly configured system does not: tell only the user.

**Reference.** Tables, complete and dry. Generated or linked where possible. In the glossary one sentence per term as the code uses it, with a link to the page that explains it.

## Sentences

- Write plainly: short sentences, active, present tense, one thought each. Many readers are not native speakers. Keep the precise technical term and explain it once.
- Name who does something: “The server counts the blocks”, not “the blocks are counted”.
- State facts that can be wrong. “Robust error handling” cannot be checked; “after three failed attempts the message goes to the dead letter queue” can.
- Say why in the same breath as what: “It keeps the original for 30 days, because users notice a bad conversion late.”
- Words like “always”, “never”, “only”, “every” and “nobody” are claims about all cases. Most wrong statements in the trials of this skill stood in such a sentence. Look for the exception before you write one.
- Contrast helps: what it does, and what one might expect instead.
- No announcements (“In the following section we will …”), no summaries that repeat the page, no praise for the code.
- Use the words developers use in this language. Read a sentence aloud: would a colleague say it like that? “Foreign data” is *untrusted input*, “repair a mistake” is *fix a bug*.
- Text carries the argument. Lists are for things that are parallel, tables for things that are compared. A page of bullet points is a draft.

| Instead of | Write |
|---|---|
| The module is responsible for handling the processing of images. | `makePreview` turns the photo by its EXIF data first and shrinks it afterwards, otherwise portrait photos would lie on their side. |
| The system uses a modern, flexible plugin architecture. | A filter is a file in `filters/` that exports one function. The app loads all of them at start, and a second one with the same name stops it with an error. |
| Albums are synchronized efficiently between devices. | Each device sends what it changed since the last number it got from the server. If two renamed the same album, the later number wins, and the other name is gone. |

## Code, names and numbers

- **Embed code instead of copying it:** `<code-file src="../src/upload.ts" lines="210-231" title="…"></code-file>`. It always shows the current state, and `dyadox drift` reports when it moves. Embed 5 to 25 lines that carry the idea. Say before it what to look for.
- Pseudocode and shortened code are fine if they explain better. Say that it is simplified.
- **Names in backticks exactly as in the code**, with the path at the first mention. Link the file if the reader should go there: `[upload.ts](../src/upload.ts)`.
- Avoid line numbers in the text, they shift. Name the function.
- **Numbers that matter** (timeouts, limits, sizes) with the constant they come from. Leave out numbers that only describe today's repo, such as lines of code or number of tests: they are wrong next week and help nobody.
- Show real output, shortened with `…` if needed.
- Long lists, full error tables and derivations go into `<details>`, never something everyone has to read.
