# Exploring the domain

Before anyone cuts services or designs tables, it has to be clear how the business actually works. Two workshop methods have proven themselves for this: **Event Storming** and **Domain Storytelling**. Both come from Domain-Driven Design and are done together with domain experts, on a wall or a whiteboard. Dyadox is the place where the result is recorded afterwards and kept up to date.

Both examples below tell the same case from a public library: a reader reserves a book that is on loan, gets notified as soon as it is back, and picks it up. That way you see what each method shows and what it doesn't.

## Which method when?

| | Domain Storytelling | Event Storming |
|---|---|---|
| Question | Who does what with what, and to whom do they pass it on? | What happens in the business, and what triggers it? |
| View | one **concrete case**, told the way the domain experts experience it | the **whole flow** of a domain with all its events |
| Reading | numbered sentences: "2 reader returns book at the loan desk" | a timeline of events, commands and policies |
| Good for | getting started with domain experts, understanding the current state, clarifying terms | finding boundaries between areas, deriving events for the technical side |
| Typical next step | Event Storming for the flows behind it | [Context map](Diagrams.md#context-map) and [story map](Planning.md) |

The order often fits: first a few domain stories to learn the language of the domain experts, then an Event Storming across the whole flow.

## Domain Storytelling

A domain story is a sequence of sentences. Every sentence has the form **actor → activity → work object → to another actor**. The number at the start of the activity is the order of the sentences and appears as a circle.

<domain-story>
  Reader [person] -> Reservation [document]: 1 creates
  Reservation -> Catalog [system]: in the
  Borrower [person] -> Book [thing]: 2 returns
  Book -> Loan desk [group]: at the
  book2 = Book [thing]
  Loan desk -> $book2: 3 puts aside
  Catalog -> Notification [message]: 4 sends
  Notification -> Reader: to
  Reader -> Library card [document]: 5 shows
  Library card -> Loan desk: at the
  Loan desk -> Loan [info]: 6 records
  Loan -> Catalog: in the
  How long is a book kept? [note] --> Loan desk
</domain-story>

**Actors** act: `[person]`, `[group]` (a team or a department), `[system]`.

**Work objects** are passed on or worked on: `[document]`, `[message]`, `[call]`, `[conversation]`, `[info]`, `[thing]`.

**Notes** (`[note]`) are remarks on the story, for example open questions. They are attached to an element with `-->`.

This is how you write the sentences:

- `Borrower -> Book: 2 returns` is the activity with the number of the sentence. The number comes first in the label, followed by the verb.
- `Book -> Loan desk: at the` continues the same sentence and gets no number of its own.
- A work object appears anew in every sentence, even if it is the same book. Otherwise the arrows run in circles and the story is no longer readable. A second element with the same name gets a key: `book2 = Book [thing]`, after that it is called `$book2`.
- Actors, on the other hand, appear only once in the picture, even if they act several times.
- You combine areas or companies into a group: a line with a colon, with the elements indented below it (see [shared shorthand](../Visuals.md#the-shared-shorthand)).

### Clicking it together with the mouse

Domain stories are best created in conversation. That is why everything also works without typing the shorthand:

1. Insert a *Domain Story* with **＋ Diagram**, then open the graph editor with **✎ Edit**. You can delete the sample story or use it as a starting point.
2. **＋ Element** or a double click on an empty spot creates an element. On the right, in the element's panel, you pick its kind with a click, for example *Person* or *Document*.
3. Drag a **blue dot** at the edge of an actor onto the work object. Dyadox writes the **next free number** into the label and the cursor sits behind it. You only type the verb, such as "sends".
4. Drag on from the work object to the next actor. Here Dyadox suggests no number, because the sentence continues. You type the preposition, such as "to the".
5. If an element is selected, **＋ Element** creates the new one already connected, also with a number.

How elements are moved, renamed and deleted is described under [Editing](../Editing.md).

<card title="Changing numbers" tone="info">
The number is simply the start of the label. If you insert a sentence in the middle, you change the following numbers by hand, in the text or by double-clicking the line. The order of the lines in the text does not matter.
</card>

## Event Storming

In Event Storming the team sticks notes onto a long wall: first all **events** ("Book reserved"), then what triggers them. Every kind has its own color and shape.

<eventstorming>
  Reader [actor] -> Reserve book [command]
  Reserve book -> Reservation [aggregate]
  Reservation -> Book reserved [event]
  Book reserved -> Notify on return [policy]
  Notify on return -> Announce pickup [command]
  Announce pickup -> Mail delivery [system]
  Mail delivery -> Reader notified [event]
  Reader --> Availability [readmodel]
  How long is a book kept? [hotspot]
</eventstorming>

| Kind | Sticky note in the workshop | Meaning |
|---|---|---|
| `[event]` | orange | something has happened, phrased in the past tense |
| `[command]` | blue | someone wants to do something |
| `[actor]` | yellow, small | who issues the command |
| `[aggregate]` | yellow, large | what checks the command and holds the state |
| `[policy]` | purple | "Whenever … then …": a rule between an event and the next command |
| `[readmodel]` | green | what someone sees before deciding; connected with `-->` |
| `[system]` | pink | an external system |
| `[hotspot]` | red | open question, point of dispute, risk |

<card title="To be honest" tone="info">
Event Storming lives from the workshop: many people, many sticky notes, a lot of chaos. You don't recreate that on screen. In Dyadox you record the <b>result</b> once the flow has settled, and keep it up to date when the process changes.
</card>

## Customizing the look

Both types are files in the `components/` folder of the docs: in this handbook under `components/processes/`, and in your own docs in the same place when you take them over via **+ Diagram type → Examples**. You can change colors, symbols and kinds there, see [Customizing](../Customizing.md). In any diagram type, this line turns on the numbered arrows:

```yaml
numbered:
  continue: [document, message]   # from these kinds the sentence continues without a new number
```

With `numbered: true` every new arrow gets the next number.

## Telling it step by step

Below a domain story with two or more sentences there is **Step by step**. It plays the story sentence by sentence: only the current sentence with its actors and work objects stands out, the rest is dimmed. Go on and back with ‹ and ›, with the arrow keys, Space or by clicking a number, ✕ shows everything again. This works when reading, in full screen and in the built site, and in every diagram type with `numbered:`. Event Storming and the flow play the same way, there every arrow is a step, in the order it has in the text.
