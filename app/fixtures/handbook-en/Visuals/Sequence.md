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
  API -> DB: save
  API --> Queue: order.created
  API --> Shop: 201 Created
  == Error case ==
  Shop -> API: POST /orders
  note API: not enough stock
  API --> Shop: 409 Conflict
</sequence>

## Notation

| Line | Meaning |
|---|---|
| `A -> B: call` | synchronous message, solid with a filled head |
| `B --> A: reply` | asynchronous message or reply, dashed with an open head |
| `A -> A: calculates` | message to itself |
| `== Error case ==` | section with a title |
| `note A: Text` | note above one participant, `note A, B: …` above several |
| `Name [person]` | declare a participant up front; the order of first mention sets the columns |
| `[person]` `[external]` `[queue]` `[db]` | kind of participant |
| `numbered="yes"` | number the messages |

**Step by step** below the diagram plays the messages in order: only the current one stands out. Go on and back with ‹ and ›, the arrow keys or a click on a message, ✕ shows all again.
