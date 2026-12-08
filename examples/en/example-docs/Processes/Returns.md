# Returns

<columns widths="2fr 3fr">
<column>

A return starts when the customer registers a return in her customer account. She prints the label and sends the parcel to the warehouse.

If the goods are OK, she gets a credit note. If they are damaged, the service team clarifies the case and decides on goodwill.

<card title="Deadline" tone="warning">
  Credit notes must be booked no later than **14 days** after the goods arrive.
</card>

</column>
<column>

<flow direction="tb">
  Registered [start] -> Label created
  Label created -> Received: parcel in warehouse
  Received [decision] -> Credit note: goods OK
  Received -> Clarification: damaged
  Clarification --> Credit note: goodwill
  Credit note -> Done [end]
</flow>

</column>
</columns>

## Responsibility

The service team checks all cases in the *Clarification* state. The [order service](../Architecture/Order-service.md) books the credit note.
![Eventstorming](Returns/eventstorming.viz)
