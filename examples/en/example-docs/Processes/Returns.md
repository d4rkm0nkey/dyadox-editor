# Returns

A return starts when the customer registers a return in her customer account.

<flow>
  Registered [start] -> Label created
  Label created -> Received: parcel in warehouse
  Received [decision] -> Credit note: goods OK
  Received -> Clarification: damaged
  Clarification --> Credit note: goodwill
  Credit note -> Done [end]
</flow>

<card title="Deadline" tone="warning">
  Credit notes must be booked no later than **14 days** after the goods arrive.
</card>
## Responsibility

The service team checks all cases in the *Clarification* state. The [order service](../Architecture/Order-service.md) books the credit note.
![Eventstorming](Returns/eventstorming.viz)
