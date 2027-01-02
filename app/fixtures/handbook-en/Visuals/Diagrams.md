# Diagrams

Boxes and arrows in the [shared shorthand](../Visuals.md). Dyadox computes the layout itself. If you don't like a position, just drag the element somewhere else (see [Editing](../Editing.md)).

## C4 context

The system in its surroundings: who uses it, and which other systems does it talk to?

<c4-context direction="tb">
  Customer [person]: orders in the shop
  Service team [person]: answers inquiries

  Shop:
    Web shop: catalog and checkout
    Order service: orders and status
    Web shop -> Order service: creates order

  Customer -> Web shop: orders
  Service team -> Order service: checks
  Web shop -> Payment provider [external]: authorize payment
  Order service --> Parcel service [external]: register shipment
</c4-context>

`direction="tb"` draws from top to bottom, `direction="lr"` from left to right.

## C4 container

The level below: which running parts make up the system? The technology comes first in the description.

<c4-container>
  Customer [person]
  Shop:
    Web shop [web]: Vue.js · catalog and checkout
    Order API: .NET · orders
    Order DB [db]: PostgreSQL
    Shipping job [job]: nightly · reports shipments
    Web shop -> Order API: REST
    Order API -> Order DB: reads and writes
    Shipping job -> Order DB: reads
  Customer -> Web shop: orders
  Order API --> order.created [topic]: publishes
  Shipping job -> Parcel service [external]: shipments
</c4-container>

Kinds: `[person]`, `[web]`, `[db]`, `[topic]`, `[job]`, `[external]`, `[ai]`.

## Class diagram

Properties and methods are indented below the class.

<classes direction="lr">
  Order:
    +number: string
    +status: Status
    +total(): Money
  LineItem:
    +quantity: int
    +price: Money
  Article:
    +name: string
  Book:
    +isbn: string
  Voucher:
    +value: Money
  Order "1" *-- "1..*" LineItem
  LineItem "*" -- "1" Article
  Article <|-- Book
  Article <|-- Voucher
</classes>

| Arrow | Meaning |
|---|---|
| `A -- B` | association |
| `A -> B` | directed association |
| `A ..> B` | dependency |
| `A <\|-- B` | B inherits from A |
| `B ..\|> A` | B realizes the interface A |
| `A *-- B` | composition: B belongs to A |
| `A o-- B` | aggregation |

Multiplicities go in quotes beside the arrow: `Order "1" *-- "1..*" LineItem`. Several subclasses of the same superclass hang from one common stem.

## Flow

Processes, status models and decision paths.

<flow>
  Incoming [start] -> Check
  Check [decision] -> Shipping: ok
  Check -> Clarification [error]: unclear
  Clarification --> Check: after follow-up
  Shipping -> Done [end]
</flow>

Kinds: `[start]`, `[end]`, `[decision]`, `[db]`, `[document]`, `[person]`, `[error]`.

## C4 component

The third level: how is a single service built inside? The group is the container boundary.

<c4-component>
  Web shop [container]
  Order API:
    Order controller [api]: ASP.NET · REST endpoints
    Order service: rules and prices
    Order repository [repo]: EF Core
    Order controller -> Order service
    Order service -> Order repository
  Order DB [db]: PostgreSQL
  Web shop -> Order controller: REST
  Order repository -> Order DB: SQL
  Order service --> order.created [topic]: publishes
</c4-component>

Kinds: `[api]`, `[repo]`, `[db]`, `[topic]`, `[container]`, `[external]`.

## Deployment

What runs where? Groups can be nested as deep as you like: environment, cluster, namespace. Instances, technology and ports go into the description.

<deployment>
  Customer [person]
  Production [environment]:
    prod-1 [cluster]:
      shop [namespace]:
        Ingress [lb]: nginx · :443
        Web shop: 2× · Vue.js
        Order API: 3× · .NET 8
        Ingress -> Web shop
        Ingress -> Order API: /api
    Database server [host]:
      Order DB [db]: PostgreSQL 16 · primary
      Order DB replica [db]: PostgreSQL 16 · read-only
      Order DB --> Order DB replica: streaming replication
  Customer -> Ingress: HTTPS
  Order API -> Order DB: :5432
</deployment>

Kinds: `[lb]`, `[db]`, `[queue]`, `[job]`, `[storage]`, `[person]`, `[external]`. Kinds of groups show as a mark at the title: `[environment]`, `[zone]`, `[cluster]`, `[namespace]`, `[host]`.

## System design

The big picture for a design review: how does a request flow through the system, where does it scale, cache and store data? Less formal than C4 and without levels. Groups are regions or zones.

<system-design>
  User [client]: browser · app
  CDN [cdn]: images · JS
  eu-central [region]:
    Load balancer [lb]
    Gateway [gateway]: auth · rate limit
    Order service: 3× · Go
    Redis [cache]: carts
    Order DB [db]: PostgreSQL · replica
    orders [queue]: Kafka
    Shipping worker [worker]
    Load balancer -> Gateway
    Gateway -> Order service
    Order service -> Redis
    Order service -> Order DB
    Order service --> orders: OrderPlaced
    orders --> Shipping worker
  User -> CDN
  User -> Load balancer: HTTPS
</system-design>

Kinds: `[client]`, `[cdn]`, `[lb]`, `[gateway]`, `[cache]`, `[db]`, `[search]`, `[storage]`, `[queue]`, `[worker]`, `[external]`. Kinds of groups: `[region]`, `[zone]`.

## Messaging

An arrow into a topic means publish, an arrow out of a topic means subscribe.

<messaging>
  Order API -> order.created [topic]: OrderCreated
  order.created -> Shipping service: sub shipping
  order.created -> Billing service: sub billing
  Billing service ..> order.created.dlq [dlq]: after 3 attempts
</messaging>

Kinds: `[topic]`, `[dlq]`, `[db]`, `[external]`. `..>` stands for the path taken on errors.

## ER diagram

Columns are indented below the table, `PK` and `FK` at the end of the line. The crow's foot points to the "many" side, the bar to the "one" side. A line attaches at the row of the foreign key named after the other table (`customer_id` belongs to `Customer`), and there at the primary key.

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

| Arrow | Meaning |
|---|---|
| `A -- B` | one to one |
| `A --< B` | one to many |
| `A >--< B` | many to many |
| `A ..< B` | one to many, optional |

Kinds: `[weak]` (depends on another table), `[view]`, `[external]`.

## Context map

Bounded contexts from Domain-Driven Design. The arrow points from upstream to downstream, the pattern goes into the label.

<context-map>
  Ordering [core]: cart, checkout, status
  Shipping [supporting]
  Catalog [generic]
  Payment [external]
  Ordering -> Shipping: OHS / ACL
  Catalog -> Ordering: PL
  Payment -> Ordering: CF
</context-map>

`<->` partnership, `--` shared kernel, `..` separate ways. Kinds: `[core]`, `[supporting]`, `[generic]`, `[external]`, `[legacy]`.

## State machine

A transition has the form `From -> To: event [condition] / action`, every part is optional. In the drawing the event is set in medium weight, the condition muted in monospace and the action in italics. `[start]` and `[end]` draw the start and end point, substates are written as a group.

<states>
  Start [start] -> New
  New -> Paid: payment received / notify warehouse
  New --> Cancelled: after 14 days
  Paid -> Shipped: [packed] / mail to customer
  Shipped -> Clarification [error]: wrong address
  Shipped -> Delivered
  Clarification -> Clarification: follow-up
  Clarification --> Cancelled: not reachable
  Delivered -> End [end]
  Cancelled -> End
</states>

Kinds: `[start]`, `[end]`, `[error]`, `[waiting]`. `-->` stands for automatic or timed transitions.

## Git graph

Branches, commits and merges in the order in which they happened: to explain a branching strategy, a release or a hotfix.

<git-graph>
  main: First version [v1.0]
  main -> develop
  develop: Add search
  develop -> feature/login
  feature/login: Login form
  main -> hotfix
  hotfix: Fix checkout
  hotfix -> main [v1.0.1]
  hotfix -> develop
  feature/login -> develop
  develop -> main: Release [v1.1]
</git-graph>

| Line | Meaning |
|---|---|
| `main: Add search` | commit on the branch `main`; without a text only the dot appears |
| `main -> develop` | new branch, if `develop` does not exist yet |
| `develop -> main: Release` | merge, if `main` already exists; the text is optional |
| `main --> develop: Fix login` | cherry-pick: takes the commit `Fix login` over from `main`; without a text the last one |
| `develop -> main [v1.1]` | tag, at the end of any commit, merge or cherry-pick |

The first branch named is the one everything starts from. The graph runs to the right as long as it fits the page, otherwise down, with the texts beside it. `direction="lr"` or `direction="tb"` sets it. `dyadox check` reports branches that do not exist yet, and merges that have nothing to merge.

## Swimlane

A flow across several participants: every top-level group becomes a lane, for example for a role, a team or a system. Write the steps indented below their lane and the connections below that at the top level. The lane of a step is decided by the line it is written in, not by the connection.

<swimlane>
  Employee:
    Leave requested [start]
    Rejected [end]
    Leave entered [end]
  Team lead:
    Cover arranged [decision]
    Approve
  HR:
    Book remaining leave [system]
  Leave requested -> Cover arranged
  Cover arranged -> Rejected: no
  Cover arranged -> Approve: yes
  Approve --> Book remaining leave
  Approve --> Leave entered
</swimlane>

Kinds: `[start]`, `[end]`, `[decision]`, `[system]`. `-->` stands for a handover or a message to another lane. In the preview you drag a step into another lane, and its line in the text moves along. The position within the lane follows from the flow and cannot be pinned. With `<swimlane direction="tb">` the lanes stand side by side and the flow goes downwards.

## Impact map

Why do we build something? From left to right: the goal, whose behavior should change, which impact, and which deliverable brings it about. Dashed is an assumption that still needs to be tested.

<impact-map>
  Cart abandonment -15 % [goal]
  Cart abandonment -15 % -> Customer [actor]
  Cart abandonment -15 % -> Service team [actor]
  Customer -> knows shipping costs early [impact]
  Customer -> pays without detours [impact]
  Service team -> answers questions right away [impact]
  knows shipping costs early -> Shipping calculator on the product [deliverable]
  knows shipping costs early --> Free shipping hint [deliverable]
  pays without detours -> Express checkout [deliverable]
  answers questions right away -> Chat in the cart [deliverable]
</impact-map>

Kinds: `[goal]`, `[actor]`, `[impact]`, `[deliverable]`.

## Mindmap

The center is the first element without an incoming connection, `A -- B` attaches B as a branch to A. The main branches spread right and left of the center, each in a colour of its own; their twigs stand beside them as underlined text.

<mindmap>
  Customer portal [center]
  Customer portal -- My orders [branch]
  Customer portal -- Returns [branch]
  Customer portal -- Account [branch]
  My orders -- Track status
  My orders -- Download invoice
  Returns -- Print label
  Returns -- Upload photo
  Returns -- Pickup? [open]
  Account -- Addresses
  Account -- Newsletter
</mindmap>

Kinds: `[center]`, `[branch]`, `[open]`. `..` loosely connects two thoughts across.

## Tree

An outline without arrows: every line is an element, an indented line hangs below the line above. The tree grows from left to right, with `direction="tb"` from top to bottom.

<tree>
  Handbook
    Getting started
      Installation
      First page
    Writing
      Pages
      Diagrams
    Sharing
      Export
      Review
</tree>

A name that comes twice is the same element. Then give each occurrence a key, see [Same name, two elements](#same-name-two-elements).

## File tree

Folders and files as in the terminal, but with lines and symbols instead of dashes in a code block. A line with indented lines below is a folder, an empty folder gets `[folder]`. A note follows a colon.

<file-tree>
  storefront/
    src/
      api/
        orders.ts
        returns.ts
      main.ts
    docs/: the documentation
      README.md
    tests/ [folder]
    package.json
</file-tree>

The arrangement is called `layout="list"` and suits other trees too, e.g. `<org-chart layout="list">`.

## Org chart

The top is the first element without an incoming connection. `A -- B` means: B reports to A. `Name: Text` writes the person below the position.

<org-chart>
  Management [lead]: Maria Berg
  Management -- Assistant [staff]
  Management -- Sales [lead]
  Management -- Engineering [lead]
  Sales: Jonas Weber
  Engineering: Lea Krüger
  Sales -- Inside sales
  Sales -- Key account
  Engineering -- Team Shop
  Engineering -- Team Logistics
  Engineering -- Data engineer [vacant]
  Team Shop .. Key account
</org-chart>

Kinds: `[lead]`, `[staff]`, `[vacant]`, `[external]`. A staff position stands beside the line below its lead, not in the row below. When a position has more than five reports without reports of their own, they stand in pairs one below the other. `..` shows a functional assignment across the line, dashed and around the boxes.

How far down the org chart goes is up to you. The following three ways each show the members of the teams.

### Every person as a separate box

Every person hangs on their team as a separate element. The roles `[tl]` (team lead), `[po]` (product owner), `[fe]` (frontend) and `[be]` (backend) appear as abbreviations above the name, several separated by commas like `[tl, be]`. Team lead and product owner are additionally highlighted in color. Many people side by side quickly get too wide, so `direction="lr"` stacks them vertically.

<org-chart direction="lr">
  Engineering [lead]: Lea Krüger
  Engineering -- Team Shop
  Engineering -- Team Logistics
  Team Shop -- Anna Schmidt [tl, be]
  Team Shop -- Tom Meyer [po]
  Team Shop -- Ali Yilmaz [fe]
  Team Shop -- Sara Klein [be]
  Team Logistics -- Ben Wolf [tl]
  Team Logistics -- Eva Roth [be]
  Team Logistics -- Frontend position [vacant]
</org-chart>

Good when individual people need their own lines, for example a functional assignment with `..` into another team.

### Team as a box, members as a list

The team stays the last box, the members are listed inside it. `<part for="Team Shop">` fills the box with ordinary Markdown; the name must match the team in the shorthand exactly.

<org-chart>
  Engineering [lead]: Lea Krüger
  Engineering -- Team Shop
  Engineering -- Team Logistics

  <part for="Team Shop">
  - **Anna Schmidt** · TL
  - **Tom Meyer** · PO
  - Ali Yilmaz · FE
  - Sara Klein · BE
  </part>

  <part for="Team Logistics">
  - **Ben Wolf** · TL
  - Eva Roth · BE
  - *open* · FE
  </part>
</org-chart>

This keeps the org chart compact, even for large teams. Highlighting uses the means of Markdown, here bold for team lead and product owner.

### Members as a list with role abbreviations

Instead of Markdown, a `<part>` may also contain HTML. The org chart brings the class `rolle` for that: `<span class="rolle">FE</span>` puts an abbreviation at the right of the line, `rolle tl` and `rolle po` are colored.

<org-chart>
  Engineering [lead]: Lea Krüger
  Engineering -- Team Shop
  Engineering -- Team Logistics

  <part for="Team Shop">
  <ul>
    <li>Anna Schmidt <span class="rolle tl">TL</span></li>
    <li>Tom Meyer <span class="rolle po">PO</span></li>
    <li>Ali Yilmaz <span class="rolle">FE</span></li>
    <li>Sara Klein <span class="rolle">BE</span></li>
  </ul>
  </part>

  <part for="Team Logistics">
  <ul>
    <li>Ben Wolf <span class="rolle tl">TL</span></li>
    <li>Eva Roth <span class="rolle">BE</span></li>
    <li><em>open</em> <span class="rolle">FE</span></li>
  </ul>
  </part>
</org-chart>

You add more roles such as QA or UX in `components/organization/org-chart.plugin.yaml`: as a kind under `tags:` with a `badge:` for the boxes, and as a CSS rule like `.rolle.qa { … }` under `css:` for the list. See [Customizing](../Customizing.md).

## Arrangement

Every diagram with boxes and arrows knows the attribute `layout`: `layered` (layers, the default), `tree` (compact tree), `radial` (branches right and left of the center, as in the mindmap) and `list` (indented list, as in the file tree). For example `<flow layout="tree">`. A diagram type sets its default with `layout:` in its description.

## Legend

When a diagram uses two or more arrow kinds or three or more kinds of elements, a small legend appears below it. It shows each arrow kind and element kind as drawn in the diagram, with its name from the diagram type. Kinds that already carry their name in the box (like "Person" in the C4 context) are left out, and the mindmap has no legend. `<flow legend="no">` leaves it out.

## Filter by tags

You can add tags of your own that are not kinds of the diagram type, for example `Shop [personal data]`. When at least one such tag is used, chips with these tags appear above the diagram while reading. A click on a chip highlights the elements with the tag and the connections between them and dims the rest; a second click shows everything again. This way you read a large diagram with one question in mind, such as "What touches personal data?".

## Variants: as-is and to-be

When two diagrams show almost the same, such as the current and the target state or the normal and the error case, write them as variants of one diagram. Everything before the first line `variant: Name` is the base; each variant only names its differences: new lines are added, `- Name` takes away an element with its connections, `- A -> B` a connection. With `variant: As-is` at the very top, the base is called "As-is". Buttons above the diagram switch between the variants, also in full screen and in the built site.

<flow>
  variant: As-is
  Customer [start] -> Shop: orders
  Shop -> Warehouse: email
  Warehouse -> Shipping
  variant: To-be
  - Shop -> Warehouse
  Shop -> Hub: event
  Hub -> Warehouse
</flow>

## Look

The attribute `look` gives the whole diagram one of three fixed looks: `clear` is the default. `mono` makes all areas neutral and lines and text as dark as the text, good for print. Kinds stay apart by area, line style and shape. `sketch` makes lines and borders tremble as if drawn by hand: the diagram is a draft, feedback is welcome.

<flow look="sketch">
  Idea [start] -> Draft
  Draft [decision] -> Build: fits
  Draft --> Idea: not yet
</flow>

## Linked elements

Write the name of an element or group as a Markdown link, and a click on the name leads to the page or visual with the details. This takes you from the container diagram to how a service is built or to its flow. Connections still name the element by its name only:

<c4-container>
  Customer [person]
  [Order API](Sequence.md): .NET · orders
  Order DB [db]: PostgreSQL
  Customer -> Order API: orders
  Order API -> Order DB: SQL
</c4-container>

The link counts like any other: `dyadox check` reports it if the target is missing, and when you move the target page, it is updated. It may point to a section (`[Order API](Ordering.md#intake)`) or to code in the repo, with lines as on GitHub and GitLab (`[Order API](../src/OrderApi.cs#L40-L72)`). Hover over the name to see the title of the target page and section. In the PDF a linked element gets a small number, and below the diagram that number lists the target.

## Teams

Write the team responsible for an element as a tag with `@`. It appears as the last line in the box. A line of its own, `[@Team](Page.md)`, names the page of the team once for the whole diagram, then every mention of the team links to it. Without that line the team is plain text.

<c4-container>
  Shop [@Shop]:
    Web shop [web]
    Order API
    Order DB [db, @Data]: PostgreSQL
    Web shop -> Order API: REST
    Order API -> Order DB: SQL
  Warehouse service [@Warehouse]: .NET
  Order API --> Warehouse service: order
  [@Shop](../Pages.md)
</c4-container>

At a group the team holds for everything inside, so you don't have to repeat it at every element. It stands once next to the title of the group. An element that names a team of its own, like `Order DB` here, belongs to that one only. Several teams are separated by commas: `[@Shop, @Data]`.

The teams are among the chips above the diagram: a click on `@Shop` shows what belongs to the team, including what has the team from its group. In the graph editor you set team, page of the team and docs of an element in the panel on the right.

## One element in several diagrams

The same name means the same element, also across diagrams and pages. Describe an element once, say in the container diagram, and name it in the other diagrams by its name only. Write the kind such as `[db]` along with it, it decides how the element looks.

`dyadox check` warns if

- a name is written almost the same elsewhere, such as `Order-API` or `order api` instead of `Order API`,
- an element has another kind in the same diagram type,
- an element is described differently in the same diagram type,
- an element belongs to another team elsewhere, in any diagram type.

The first occurrence counts, by path and line. Different diagram types may describe an element differently: the context its purpose, the deployment its instances. To rename an element in all diagrams, use search and replace in all pages (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd>). Spellings the search misses are reported by `dyadox check` afterwards.

## Same name, two elements

Otherwise the same name means the same element. If you need a name twice, give it a key:

<flow>
  c1 = Check [decision]
  c2 = Check [decision]
  Incoming [start] -> $c1: first round
  $c1 -> $c2: second round
  $c2 -> Done [end]
</flow>

<card title="Try it" tone="success">
Click <b>&lt;/&gt; Source</b> below the flow diagram and add the line <code>Shipping -> Return: comes back</code>. The preview next to it updates as you type.
</card>
