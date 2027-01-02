# Checking the docs

Docs are finished when strangers cannot find a mistake in them, not when the last page is written. The order below saves work: first what a machine finds, then what may change the structure, then the facts in their final wording.

Plan two rounds. The second one covers every page with new or rewritten text, and it is not a formality.

**Effort.** In a small repo one checker takes three to five pages, and one round of the reader test is enough. In a larger one give each checker one to three pages. Tell every subagent where it may write scratch files, that it changes nothing in the repo, and that it runs the software only through the wrapper script from step 2 of the skill (own port, own home, config and state folders, no windows).

## 1. Mechanical

```text
dyadox check <docs>                            links, components, shorthand, line breaks: no errors, no warnings
node <this skill>/scripts/verify.mjs <docs>    names, files, options and commits that do not exist; pasted code; filler; code without a page
dyadox drift <docs>                            references to code that has moved
```

Every finding of `verify.mjs` needs an answer. `missing-name` and `missing-file` are often inventions or outdated names: look at the code, do not just delete the backticks. Names that are not meant to be in this code (the standard library, another project, example values) go into a comment at the end of the page: `<!-- verify: ignore name, other -->`.

It only knows whether a name exists, not whether the sentence around it is true: a real method of the wrong class passes. That is what the fact check is for.

Do not run `dyadox drift --fix` on the branch on which you write the pages. It takes the line numbers of a new embed for old ones and can make right numbers wrong.

The list of code without a page is no target of 100 %. Go through the largest files in it: is there a page that should be responsible (add `covers:`), is something important missing (write it), or is it straightforward (then it belongs in the map of the repo and under “Left out” in the plan)?

## 2. Look at it

Render every page in light, and those with own HTML in dark as well (`dyadox render <page>`, several at the same time), and look at the images. Is it a page one wants to read? An image that is under about 100 pixels high is a failed capture, not a short page: render it again. Long gray stretches, a visual far from its text, three tables in a row, an image as tall as two screens: change it. If a browser is available, open the docs once as a reader (`dyadox <docs>`, or the site from `dyadox build <docs>`) and walk the paths of the start page.

## 3. The skeptic

One fresh reader with the eyes of those you want to convince. This comes before the fact check, because it can lead to pages being cut, merged or rewritten. Give it fresh images of the pages.

> You are an experienced developer and have read many bad docs. Read `<docs>` from the start page as if you had found this project today. The rendered pages are in `<images>`. You have no patience. Report: where you would have stopped reading and why; sentences that say nothing; things that are explained more than once; explanations you did not understand at first reading; diagrams that show nothing the text does not; places that sound like a machine, a translation or advertising; things you were curious about that are missing. Then the three weakest pages, each with what it would take. At the end: would you trust these docs, and would you show them to others as an example? Be honest, not polite.

Take it seriously, but do not follow blindly: you know the plan, the skeptic does not. When you add something because of it, look for something to cut.

## 4. Fact check

By fresh subagents that have not written the pages. Without subagents do it yourself, page by page, with the code open and not from memory.

> You check pages of technical docs against the code. Pages: `<paths>`. Repo: `<root>`.
>
> Go through every statement that can be wrong: what something does, when, in which order, under which condition, numbers, names, who calls whom, every arrow and label in the diagrams, every reason. Look for each one in the code, and try to refute it: search for the case in which it does not hold. Run the code where reading is not enough. Run every command, example and recipe, and for a recipe also the case in which it does damage: another configuration, old data, somebody who means harm.
>
> Report only statements that are wrong, inaccurate, or without evidence, each with: the sentence, what the code really does with file and line, a corrected sentence. Words like “always”, “never”, “only”, “every” and “all” deserve special distrust. For reasons: is the source given, and does it really say that? At the end: how many statements you checked.

Before you send the checkers, go through `verify.mjs <docs> --claims` yourself. It lists the sentences with “always”, “never”, “only”, “nobody” and the like, where most mistakes are.

A wrong sentence seldom stands alone: the start page, the ideas and a limit often repeat it. Search all pages for the same claim and correct it everywhere. Then have the corrected text checked again by someone who did not write it, and so every page that was written after the first round. Keep a copy of the docs before you correct them: with the `diff` the second checker sees only what is new.

A recipe that was only read is not checked. In a trial of this skill, all guides had been run except one section; that section was the one that did not work, in five places.

## 5. Reader test

This finds what is missing, which no fact check can. It takes two agents that do not know about each other.

**The one who asks** knows the code, not the docs:

> Read the code of `<root>`, not the folder `<docs>`. Write 15 questions that developers would really ask about this system, with the correct answer and where it stands in the code: 5 of someone who wants to understand how it works and why it is built this way, 5 of someone with a concrete change in mind (“I want to add …, what do I have to touch?”), 5 about what happens in difficult cases (errors, simultaneity, limits, security). No questions that a look at a file name answers.

**The one who reads** has only the docs:

> Answer these questions using only the folder `<docs>`. Do not open any other file of the repo. For each: the answer, the page where you found it, how many pages you had to open, and how sure you are. Say “not in the docs” instead of guessing.

Compare the answers with the correct ones.

- **Wrong:** a page misleads. Most urgent.
- **Not in the docs:** a gap. Close it if people will really have the question. Not every gap is worth a longer page.
- **Found late:** a matter of navigation, a link or a better heading.

Good docs answer at least 12 of 15. Below that, improve them and repeat with *new* questions: the old ones only measure whether you read the list.

## Done when

- [ ] `dyadox check` and `verify.mjs` are clean, or every remaining finding has a reason.
- [ ] The first paragraph of every page answers its question.
- [ ] Every deep dive shows why the obvious solution is not enough, an example with real data, and what happens in the difficult cases.
- [ ] Nothing is explained in full on two pages, and no page that sums up promises more than the deep dive below it.
- [ ] No page promises a protection that you know a way around, and no page shows that way.
- [ ] Every visual has a sentence that says what it shows, and you have looked at every one.
- [ ] Every reason in a decision has a source or is marked as not recorded.
- [ ] Every guide and recipe was tried, also with the case in which it does damage.
- [ ] Every statement was checked in its final wording by someone who did not write it.
- [ ] The reader test reached 12 of 15, and no answer was wrong.
- [ ] Nothing in the docs comes only from private notes, and no link leads to a file Git ignores.
- [ ] Every page that describes code has `covers:` or embedded code, as narrow as possible.
- [ ] The start page leads to every other page in at most three clicks.
