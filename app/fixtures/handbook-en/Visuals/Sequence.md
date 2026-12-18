# Sequence

A sequence diagram shows messages between participants in chronological order. Good for interfaces, event flows and error cases.

<sequence numbered="yes">
  Customer [person]
  Shop
  API
  DB [db]
  Queue [queue]
  Customer -> Shop: places order
  Shop -> API: POST /orders
  API -> API: checks stock
  alt: in stock
    API -> DB: save
    API --> Queue: order.created
    API --> Shop: 201 Created
  else: out of stock
    note API: not enough stock
    API --> Shop: 409 Conflict
  end
  Shop --> Customer: confirmation
</sequence>

## Notation

| Line | Meaning |
|---|---|
| `A -> B: call` | synchronous message, solid with a filled head |
| `B --> A: reply` | asynchronous message or reply, dashed with an open head |
| `A -> A: calculates` | message to itself |
| `== Error case ==` | section with a title |
| `alt: condition` … `else: otherwise` … `end` | frame around messages: `alt` alternatives, `opt` optional, `loop` loop, `par` parallel; `else` separates the cases of `alt` and `par`. Frames can be nested |
| `note A: Text` | note above one participant, `note A, B: …` above several |
| `Name [person]` | declare a participant up front; the order of first mention sets the columns |
| `[person]` `[external]` `[queue]` `[db]` | kind of participant |
| `numbered="yes"` | number the messages |
| `colored="yes"` | draw each message in the color of its sender |

**Colors:** every participant has a color of its own, carried by its head, lifeline and activation bars. People get the person color of the theme, external systems gray with a dashed head, all others the colors of the data series in turn. With `colored="yes"` the arrows take the color of their sender too, so you see at a glance who is talking. With many participants it gets colorful.

**Activation bars** follow by themselves: a call `A -> B` opens a bar on the lifeline of B, the next message from B back to A closes it. A call without a reply gets no bar.

**Step by step** below the diagram plays the messages in order: only the current one stands out. Go on and back with ‹ and ›, the arrow keys, Space or a click on a message, ✕ shows all again.

**In the preview of the properties** you drag a message to another place, also into or out of a frame, and a participant to another column; a double-click on a message changes its label. Only the lines concerned change; for the order of the columns a line with the name of a participant is added where needed.
