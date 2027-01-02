# Gallery

All diagram types with a small example. Hover over an example and click **✎ Edit** to see the editor, or **</> Source** for the short notation.

## Common short notation

| Notation | Meaning |
|---|---|
| `A -> B` | Connection |
| `A -> B: Text` | Connection with label |
| `A --> B` | asynchronous / optional (dashed) |
| `Name [tag]` | Kind of element, e.g. `[person]`, `[external]`, `[start]` |
| `Name: Text` | Description |
| `Group:` + indented lines | Group |
| `# Text` | Comment |

## C4 context

<c4-context>
  User [person] -> App: uses
  App -> Mail service [external]: sends emails
</c4-context>

## Class diagram

<classes direction="lr">
  Cart:
    +lineItems: List
    +total(): Money
  Item:
    +name: string
  Cart o-- Item: 0..*
</classes>

## Flow

<flow>
  Start [start] -> Check
  Check [decision] -> Done [end]: ok
  Check -> Rework [error]: not ok
  Rework --> Check
</flow>

## KPI, card, columns

<columns widths="1fr 2fr">
  <kpi label="Response time" value="180" unit="ms" trend="-20" status="good"></kpi>
  <card title="Card" tone="info">Content with **Markdown** and <em>HTML</em>.</card>
</columns>

## Board

<board height="200">
  <kpi id="a" label="Top left" value="1"></kpi>
  <card id="b" title="Next to it">Freely positionable</card>
</board>

## Timeline

<timeline year="2026" today="2026-05">
  ◆ Start: Feb
  == Team A ==
  Initiative [done]: Jan–Mar
  In progress [in-progress]: Apr–Jul
  == Team B ==
  Planned [planned]: Q3
  At risk [risk]: May–Oct
</timeline>

## Gantt chart

<gantt year="2027">
  == Checkout ==
  Design [done]: 1 Mar – 5 Mar
  Build [in-progress]: 8 Mar – 19 Mar
    Payment first, then vouchers
  Test [planned]: 22 Mar – 26 Mar
  ◆ Release: 29 Mar

  == Operations ==
  Monitoring [risk]: 10 Mar – 19 Mar
  Load test [planned]: 22 Mar – 24 Mar

  Design -> Build -> Test -> Release
  Monitoring -> Load test
</gantt>

## Git graph

<git-graph>
  main: First version [v1.0]
  main -> develop
  develop: Add search
  main -> hotfix
  hotfix: Fix checkout
  hotfix -> main [v1.0.1]
  hotfix -> develop
  develop -> main: Release [v1.1]
</git-graph>

## C4 component

<c4-component>
  Web shop [container]
  Order API:
    Order controller [api]: ASP.NET · REST endpoints
    Order service: Rules and prices
    Order repository [repo]: EF Core
    Order controller -> Order service
    Order service -> Order repository
  Order DB [db]: PostgreSQL
  Web shop -> Order controller: REST
  Order repository -> Order DB: SQL
  Order service --> order.created [topic]: publishes
</c4-component>

## Deployment

<deployment>
  Customer [person]
  Production:
    Cluster prod-1:
      shop:
        Ingress [lb]: nginx · :443
        Web shop: 2× · Vue.js
        Order API: 3× · .NET 8
        Ingress -> Web shop
        Ingress -> Order API: /api
    Database server:
      Order DB [db]: PostgreSQL 16 · primary
      Order DB replica [db]: PostgreSQL 16 · read-only
      Order DB --> Order DB replica: streaming replication
  Customer -> Ingress: HTTPS
  Order API -> Order DB: :5432
</deployment>

## Messaging

<messaging>
  Order API -> order.created [topic]: OrderCreated
  order.created -> Shipping service: sub shipping
  order.created -> Invoicing service: sub invoicing
  Invoicing service ..> order.created.dlq [dlq]: after 3 attempts
</messaging>

## ER diagram

<erd>
  Customer:
    id: uuid PK
    email: text
  Order:
    id: uuid PK
    customer_id: uuid FK
  LineItem:
    order_id: uuid FK
    quantity: int
  Customer --< Order: places
  Order --< LineItem [weak]: contains
</erd>

## Context map

<context-map>
  Ordering [core]: Cart, checkout, status
  Shipping [supporting]
  Catalog [generic]
  Payment [external]
  Ordering -> Shipping: OHS / ACL
  Catalog -> Ordering: PL
  Payment -> Ordering: CF
</context-map>

## State machine

<states>
  Start [start] -> New
  New -> Paid: payment received / notify warehouse
  New --> Cancelled: after 14 days
  Paid -> Shipped: [packed] / email to customer
  Shipped -> Clarification [error]: wrong address
  Shipped -> Delivered
  Clarification --> Cancelled: not reachable
  Delivered -> End [end]
  Cancelled -> End
</states>

## Swimlane

<swimlane>
  Employee:
    Leave requested [start]
    Rejected [end]
    Leave recorded [end]
  Team lead:
    Cover arranged [decision]
    Approve
  HR:
    Book remaining leave [system]
  Leave requested -> Cover arranged
  Cover arranged -> Rejected: no
  Cover arranged -> Approve: yes
  Approve --> Book remaining leave
  Approve --> Leave recorded
</swimlane>

## Impact map

<impact-map>
  Cart abandonment -15% [goal]
  Cart abandonment -15% -> Customer [actor]
  Cart abandonment -15% -> Service team [actor]
  Customer -> knows shipping costs early [impact]
  Customer -> pays without detours [impact]
  Service team -> answers questions right away [impact]
  knows shipping costs early -> Shipping calculator on the item [deliverable]
  knows shipping costs early --> Free shipping notice [deliverable]
  pays without detours -> Express checkout [deliverable]
  answers questions right away -> Chat in the cart [deliverable]
</impact-map>

## Mind map

<mindmap>
  Customer portal [center]
  Customer portal -- Orders [branch]
  Customer portal -- Returns [branch]
  Customer portal -- Account [branch]
  Orders -- Track status
  Orders -- Download invoice
  Returns -- Print label
  Returns -- Upload photo
  Returns -- Pickup? [open]
  Account -- Addresses
  Account -- Newsletter
</mindmap>

## User story map

<story-map releases="mvp=First version, r2=Release 2">
  Find:
    Search
      Full-text search [mvp]
      Filter by size [r2]
    Browse
      Categories [mvp, done]
  Buy:
    Cart
      Add item [mvp]
    Pay
      Invoice [mvp]
      PayPal [r2, risk]: contract still open
</story-map>

## Customer journey

<journey>
  Discover: Instagram, Google
    Doing: sees ads, compares prices
    Pain: too many similar items
    Mood: 3
  Order
    Doing: picks a size, pays
    Pain: unsure about the size
    Opportunity: size advisor
    Mood: 2
  Receive
    Doing: unpacks
    Mood: 4
  Return
    Doing: prints label
    Pain: no printer
    Opportunity: QR code instead of label
    Mood: 1
</journey>

## 2×2 matrix

<matrix x="Effort" y="Value" quadrants="Quick wins, Major projects, Fill-ins, Time sinks">
  Size advisor: 3, 8 – data is already available
  Photo upload: 6, 7
  QR code instead of label: 2, 6
  New design: 9, 4
  Newsletter survey: 2, 2
</matrix>

## Risk matrix

<risk-matrix x="Likelihood" y="Impact" quadrants="monitor, act now, accept, prevent">
  Parcel service API goes down: 6, 8 – no second provider
  Database full: 2, 9
  Certificate expires: 8, 3 – no reminder
  Old library: 7, 6
</risk-matrix>

## Decision table

<decisions>
  | Customer type | Order value | → Shipping | → Discount |
  |---------------|-------------|------------|------------|
  | New           | < 50 €      | 4.95 €     | 0 %        |
  | New           | >= 50 €     | free       | 5 %        |
  | Regular       | -           | free       | 10 %       |
</decisions>

## Custom HTML

<div style="padding: 16px; border-radius: var(--doc-radius); background: linear-gradient(120deg, var(--doc-primary), var(--doc-system)); color: #fff;">
  <strong>Free HTML</strong> works everywhere, even directly in a page.
</div>
