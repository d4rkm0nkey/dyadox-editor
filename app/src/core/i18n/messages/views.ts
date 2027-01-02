// Messages: timeline, grid types (story map, journey, matrix, decisions), charts, page list.
// Keys are camelCase without dots and start with a short topic, e.g. paletteTitle, saveFailed.
// en is the reference; de must contain every key (checked by npm run typecheck).
//
// Texts inside diagrams (labels, tooltips, examples to insert) are read in the document language
// with translate(docLang(), …); errors, hints and type descriptions in the UI language with t().
import type { Messages, Translation } from '../types';

export const en = {
  atLine: 'Line {line}: {text}',

  // timeline
  timelineTitle: 'Timeline',
  timelineDescription: 'Items as bars over months, with milestones and lanes',
  timelineUseWhen: 'Roadmaps, release and project plans: what happens when, and what of it is done?',
  timelineSyntaxLane: '== Area ==',
  timelineSyntaxLaneText: 'new band, e.g. team or topic',
  timelineSyntaxBar: 'Project: Jan–Mar',
  timelineSyntaxBarText: 'bar; also 01-03, Q2, Jan to Mar, 2026-11 .. 2027-02',
  timelineSyntaxStatus: 'Project [in-progress]: Q2',
  timelineSyntaxStatusText: 'status: planned, in-progress, done, risk',
  timelineSyntaxDetail: '  Detail',
  timelineSyntaxDetailText: 'indented below: points in the tooltip',
  timelineSyntaxMilestone: '◆ Milestone: Jun',
  timelineSyntaxMilestoneText: 'milestone (also * Name: Jun); before the first lane it applies to all',
  timelineSyntaxYearText: 'year for values without a year',
  timelineSyntaxFromToText: 'visible range',
  timelineSyntaxToday: 'today="off"',
  timelineSyntaxTodayText: 'hide the today line (or a fixed month, e.g. 2026-06)',
  timelineAttrYear: 'Year',
  timelineAttrYearHelp: 'for values without a year; empty = current year',
  timelineAttrFrom: 'Visible from',
  timelineAttrFromHelp: 'e.g. 2026-01; empty = automatic',
  timelineAttrTo: 'Visible to',
  timelineAttrToHelp: 'e.g. 2026-12; empty = automatic',
  timelineAttrToday: 'Today line',
  timelineAttrTodayHelp: 'empty = current day, "off" = none, or e.g. 2026-06',
  timelineMissingRange: 'time range missing, e.g. "{name}: Jan–Mar"',
  timelineInvalidRange: '"{range}" is not a time range. Possible: 03, Mar, 2027-03, Q2, Jan–Mar',
  timelineMissingName: 'name missing',
  timelineSyntaxDependency: 'New search -> Checkout',
  timelineSyntaxDependencyText: 'dependency: line from the end of one bar to the start of the other, red if it starts too early',
  timelineSyntaxScaleText: 'division of the axis: day, week, month, quarter or year; empty = by width',
  timelineAttrScale: 'Division',
  timelineAttrScaleHelp: 'day, week, month, quarter or year; empty = by width',
  timelineUnknownItem: 'no item named "{name}"',
  timelineLate: '"{to}" starts before "{from}" ends',
  timelineEmpty: 'No items yet. Example: "== Area ==" and below it "Project: Jan–Mar".',
  timelineAllLanes: 'All',
  timelineToday: 'today',
  timelineDays: { one: '{n} day', other: '{n} days' },
  timelineTemplate: `<timeline year="2026">
  ◆ Annual plan ready: Jan

  == Product ==
  New search [done]: Jan–Mar
    Filter by brand and price
  Checkout redesign [in-progress]: Mar–Jun
  ◆ Beta for regular customers: May

  == Operations ==
  Unified monitoring [planned]: Q3
  Data center move [risk]: Sep–Dec
</timeline>`,
  // git graph
  gitTitle: 'Git graph',
  gitDescription: 'Branches, commits, merges and cherry-picks in chronological order',
  gitUseWhen: 'How do changes get into the product? Explain a branching strategy, a release or a hotfix.',
  gitSyntaxCommit: 'main: Add search',
  gitSyntaxCommitText: 'commit on a branch; the first branch named is the one everything starts from, without a text only the dot appears',
  gitSyntaxBranchText: 'new branch, if "develop" does not exist yet',
  gitSyntaxMerge: 'develop -> main: Release',
  gitSyntaxMergeText: 'merge, if "main" already exists; the text is optional',
  gitSyntaxPick: 'main --> develop: Fix login',
  gitSyntaxPickText: 'cherry-pick: takes the commit "Fix login" over from "main"; without a text the last one',
  gitSyntaxTag: 'develop -> main [v1.0]',
  gitSyntaxTagText: 'tag, at the end of any commit, merge or cherry-pick',
  gitAttrDirection: 'Direction',
  gitAttrDirectionHelp: 'lr = to the right, tb = down with the messages beside the graph; empty = by width',
  gitEmpty: 'No commits yet. Example: "main: First commit" and below it "main -> develop".',
  gitLine: '"{text}" is neither a commit ("main: message") nor a branch or merge ("main -> develop")',
  gitUnknownBranch: 'no branch "{name}" yet. A line before creates it: "{first} -> {name}"',
  gitSameBranch: '"{name}" cannot be merged into itself',
  gitNewBranchMessage: 'this line creates the branch "{name}", because it does not exist yet. Only a merge can have a message or a tag',
  gitUnknownCommit: 'no commit "{message}" on "{name}"',
  gitNothingToMerge: 'nothing to merge: "{to}" already contains everything from "{from}"',
  gitEmptyBranch: 'no commit on the branch "{name}"',
  gitAriaFrom: 'branch from {name}',
  gitAriaMerge: 'Merge of {from} into {to}',
  gitAriaPick: 'Cherry-pick from {from} to {to}',
  gitTemplate: `<git-graph>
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
</git-graph>`,
  // Gantt chart: the timeline with one row per task
  ganttTitle: 'Gantt chart',
  ganttDescription: 'Tasks as bars over days and weeks, one row per task, with dependencies',
  ganttUseWhen: 'Who does what when, and what waits for what? For sprints, releases, moves and other plans over days and weeks.',
  ganttSyntaxTask: 'Task: 1 Mar – 12 Mar',
  ganttSyntaxTaskText: 'bar, last day included; also 2027-03-01 .. 2027-03-12, a single day or whole months such as Mar–Apr',
  ganttSyntaxStatus: 'Task [in-progress]: 8 Mar – 12 Mar',
  ganttSyntaxMilestone: '◆ Release: 29 Mar',
  ganttSyntaxDependency: 'Build -> Test',
  ganttTemplate: `<gantt year="2027">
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
</gantt>`,

  // story map
  storyMapTitle: 'User Story Map',
  storyMapDescription: 'Activities and steps as the backbone, stories sliced by release below',
  storyMapUseWhen: 'Plan a product from the users\' point of view: what goes into the first release, what comes later, and is a step missing?',
  storyMapAttrReleases: 'Releases',
  storyMapAttrReleasesHelp: 'Order and names, e.g. "mvp=First version, r2=Release 2". Empty: order in the text',
  storyMapSyntaxLevels: 'Activity:\n  Step\n    Story [mvp]',
  storyMapSyntaxLevelsText: 'three levels by indent; the kind in [ ] is the release',
  storyMapSyntaxDesc: 'Story: description',
  storyMapSyntaxDescText: 'the description appears small below the story',
  storyMapSyntaxStatus: 'Story [mvp, done]',
  storyMapSyntaxStatusText: 'status: done ✓, in-progress ◐, risk ⚠',
  storyMapSyntaxReleases: 'releases="mvp=First version, r2=Later"',
  storyMapSyntaxReleasesText: 'order and names of the release slices',
  storyMapNeedsActivity: 'First an activity without indent, e.g. "Find:".',
  storyMapNeedsStep: 'Story "{name}" needs a step above it (indented one level less).',
  storyMapTooDeep: 'Indented too deep: activity → step → story, there are no more levels.',
  storyMapEmpty: 'No activity yet. Example: "Find:", indented below it steps, below them stories.',
  storyMapNoRelease: 'No release',
  storyMapStatusDone: 'done',
  storyMapStatusInProgress: 'in progress',
  storyMapStatusRisk: 'Risk',
  storyMapTemplate: `<story-map releases="mvp=First version, r2=Release 2">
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
</story-map>`,

  // kanban
  kanbanTitle: 'Kanban',
  kanbanDescription: 'Tasks as cards in columns by status, with assignees',
  kanbanUseWhen: 'See at a glance what is open, in progress and done, and who is working on what.',
  kanbanAttrColumns: 'Columns',
  kanbanAttrColumnsHelp: 'Order and names, e.g. "todo=To do, doing=Doing, done=Done". Empty: order in the text',
  kanbanSyntaxCard: 'Task [doing] @anna: description',
  kanbanSyntaxCardText: 'one card per line; the status in [ ] is the column, @name the assignee; without a status the card is in the first column',
  kanbanSyntaxColumns: 'columns="todo=To do, doing=Doing, done=Done"',
  kanbanSyntaxColumnsText: 'order and names of the columns; other tags appear on the card',
  kanbanEmpty: 'No card yet. Example: "Write tests [doing] @anna".',
  kanbanTemplate: `<kanban columns="todo=To do, doing=Doing, done=Done">
  Plan the release [todo]
  Write tests [doing] @anna
  Fix login [doing, risk] @ben: waits for the API
  Set up CI [done] @anna
</kanban>`,

  // customer journey
  journeyTitle: 'Customer Journey',
  journeyDescription: 'Phases of a customer journey with actions, pain points, opportunities and a mood curve',
  journeyUseWhen: 'Show a person\'s experience across all steps and see where it gets stuck and where there are opportunities.',
  journeySyntaxPhase: 'Phase: description\n  Do: compares prices',
  journeySyntaxPhaseText: 'phases without indent, rows indented as "Row: content"',
  journeySyntaxMood: '  Mood: 3',
  journeySyntaxMoodText: 'row with numbers only → curve with faces (1 to 5 or your own scale)',
  journeySyntaxTone: '  Pain: …\n  Opportunity: …',
  journeySyntaxToneText: 'rows with Pain/Problem get a red background, with Opportunity/Idea a green one',
  journeySyntaxList: '  Do: first\n  Do: second',
  journeySyntaxListText: 'same row several times = list',
  journeyNeedsPhase: 'First a phase without indent, e.g. "Discover:".',
  journeyNeedsColon: '"{text}": separate row and content with a colon, e.g. "Do: compares prices".',
  journeyEmpty: 'No phase yet. Example: "Discover:", indented below it "Do: …", "Pain: …", "Mood: 3".',
  journeyTemplate: `<journey>
  Discover: Instagram, Google
    Do: sees ads, compares prices
    Pain: too many similar products
    Mood: 3
  Order
    Do: picks a size, pays
    Pain: unsure about the size
    Opportunity: size advisor
    Mood: 2
  Receive
    Do: unpacks
    Mood: 4
  Return
    Do: prints a label
    Pain: no printer
    Opportunity: QR code instead of a label
    Mood: 1
</journey>`,

  // 2×2 matrix
  matrixTitle: '2×2 matrix',
  matrixDescription: 'Items by two values in four quadrants, e.g. value and effort',
  matrixUseWhen: 'Prioritize or assess risks: what brings a lot for little effort, what is likely and expensive?',
  matrixAttrX: 'x axis',
  matrixAttrY: 'y axis',
  matrixDefaultX: 'Effort',
  matrixDefaultY: 'Value',
  matrixAttrQuadrants: 'Quadrants',
  matrixAttrQuadrantsHelp: 'top left, top right, bottom left, bottom right – separated by commas',
  matrixAttrMax: 'Maximum',
  matrixSyntaxItem: 'Item: 3, 8',
  matrixSyntaxItemText: 'x value, y value (0 to max)',
  matrixSyntaxNote: 'Item: 3, 8 – note',
  matrixSyntaxNoteText: 'the note appears on hover',
  matrixSyntaxKind: 'Item [r2]: 6, 7',
  matrixSyntaxKindText: 'the first kind sets the color (legend)',
  matrixSyntaxAxes: 'x="Effort" y="Value" quadrants="Quick wins, Big projects, Fill-ins, Time sinks"',
  matrixSyntaxAxesText: 'axes and quadrants (top left, top right, bottom left, bottom right)',
  matrixMissingValues: '"{text}": values missing, e.g. "{text}: 3, 8" (x, y).',
  matrixTwoNumbers: '"{name}": two numbers expected, e.g. "3, 8" (x, y).',
  matrixOutOfRange: '"{name}": values must be between 0 and {max} (max="{max}").',
  matrixAria: '{y} over {x}',
  matrixNoKind: 'no kind',
  matrixEmpty: 'No items yet. Example: "Size advisor: 3, 8" (x, y).',
  matrixTemplate: `<matrix x="Effort" y="Value" quadrants="Quick wins, Big projects, Fill-ins, Time sinks">
  Size advisor: 3, 8 – data is already there
  Photo upload: 6, 7
  QR code instead of a label: 2, 6
  New design: 9, 4
  Newsletter survey: 2, 2
</matrix>`,

  // risk matrix: the shorthand of the matrix as a 5×5 grid
  riskMatrixTitle: 'Risk matrix',
  riskMatrixDescription: 'Risks by likelihood and impact in a 5×5 grid',
  riskMatrixSyntaxNoteText: 'the note appears in the list below the grid',
  riskLevel_lo: 'low risk',
  riskLevel_mid: 'medium risk',
  riskLevel_hi: 'high risk',
  riskMatrixSyntaxAxes: 'x="Likelihood" y="Impact" max="5"',
  riskMatrixSyntaxAxesText: 'axes; values from 0 to max are rounded to five levels (with max="5" to the nearest whole number)',
  riskMatrixTemplate: `<risk-matrix x="Likelihood" y="Impact" max="5">
  Parcel service API goes down: 3, 4 – no second provider
  Database full: 1, 5
  Certificate expires: 4, 2 – reminder missing
  Old library: 4, 3
</risk-matrix>`,

  // decision table
  decisionsTitle: 'Decision table',
  decisionsDescription: 'Business rules as a table of conditions and results, checked for gaps and contradictions',
  decisionsUseWhen: 'Record rules that business and development should read the same way, e.g. shipping costs, discounts or approvals.',
  decisionsAttrPolicy: 'Hit policy',
  decisionsAttrPolicyHelp: 'unique = exactly one rule matches, first = the first matching one applies',
  decisionsSyntaxHead: '| Customer type | Amount | → Shipping |',
  decisionsSyntaxHeadText: 'header row: conditions, then results with "→"',
  decisionsSyntaxRule: '| New | < 50 | Standard |',
  decisionsSyntaxRuleText: 'one rule per row',
  decisionsSyntaxAnyText: 'any (always matches)',
  decisionsSyntaxNumbersText: 'number conditions (a unit after them is allowed)',
  decisionsSyntaxList: 'DE, AT · not DE',
  decisionsSyntaxListText: 'list of values, negated',
  decisionsSyntaxPolicyText: 'the first matching rule applies; overlaps are intended then',
  decisionsEmpty: 'No table yet. Header row e.g. "| Customer type | Amount | → Shipping |".',
  decisionsNoOutput: 'No result column: results start with "→", e.g. "| → Shipping |".',
  decisionsOrder: 'First all conditions, then the results (with "→").',
  decisionsColumnCount: '{found} instead of {expected} columns.',
  decisionsInvalidCondition: '"{cell}" in "{column}" is not a valid condition, e.g. "< 50", "50..100" or "-".',
  decisionsTooMany: 'Too many combinations ({count}) for a complete check.',
  decisionsDuplicate: 'Rules {a} and {b} partly match the same cases (same result), e.g. {example}.',
  decisionsConflict: 'Rules {a} and {b} contradict each other, e.g. for {example}.',
  decisionsGap: 'No rule for: {example}.',
  decisionsOtherValue: 'other value',
  decisionsAnyValue: 'any',
  decisionsBetween: '{col} between {lower} and {upper}',
  decisionsOk: 'Complete and without contradictions (for the values named).',
  decisionsPolicyFirst: 'Hit policy: the first matching rule applies',
  decisionsPolicyUnique: 'Hit policy: exactly one rule matches',
  decisionsTemplate: `<decisions>
  | Customer type | Order value | → Shipping | → Discount |
  |---------------|-------------|------------|------------|
  | New           | < 50 €      | 4.95 €     | 0 %        |
  | New           | >= 50 €     | free       | 5 %        |
  | Regular       | -           | free       | 10 %       |
</decisions>`,

  // charts: shared
  chartValue: 'Value',

  // sequence diagram
  sequenceTitle: 'Sequence diagram',
  sequenceDescription: 'Messages between participants in time order',
  sequenceUseWhen: 'Who calls whom in which order? For interfaces, event flows and error cases.',
  sequenceAttrNumbered: 'Numbered',
  sequenceAttrNumberedHelp: 'number the messages',
  sequenceAttrColored: 'Colored',
  sequenceAttrColoredHelp: 'draw each message in the color of its sender',
  sequenceSyntaxSync: 'A -> B: call',
  sequenceSyntaxSyncText: 'synchronous message (call), solid',
  sequenceSyntaxAsync: 'B --> A: event',
  sequenceSyntaxAsyncText: 'asynchronous message or reply, dashed; a reply to a call draws the activation bar',
  sequenceSyntaxSelf: 'A -> A: computes',
  sequenceSyntaxSelfText: 'message to itself',
  sequenceSyntaxDivider: '== Error case ==',
  sequenceSyntaxDividerText: 'section (divider with title)',
  sequenceSyntaxBlock: 'alt: paid … else: open … end',
  sequenceSyntaxBlockText: 'frame: alt (alternatives with else), opt (optional), loop (repeated), par (parallel with else); nestable',
  sequenceSyntaxNoteText: 'note above a participant; "note A, B: …" above several',
  sequenceSyntaxParticipant: 'Name [person]: description',
  sequenceSyntaxParticipantText: 'participant up front, order = first mention',
  sequenceSyntaxKinds: '[person] [external] [queue] [db]',
  sequenceSyntaxKindsText: 'kind of participant',
  sequenceMissingName: 'name missing',
  sequenceEndWithoutBlock: '"end" without an open frame',
  sequenceElseOutside: '"else" only inside alt or par',
  sequenceBlockOpen: 'frame not closed with "end"',
  sequenceEmpty: 'No participants yet. Example: "A -> B: message"',
  sequenceAsync: 'asynchronous (message/event)',
  sequenceSync: 'synchronous (call)',

  // step player (sequence, domain story)
  playLabel: 'Steps',
  playStart: 'Step by step',
  playBack: 'Previous step (←)',
  playNext: 'Next step (→)',
  playEnd: 'Show all steps',
  // tag filter above graph diagrams
  tagFilter: 'Filter by tag',
  // variant switch above graph diagrams with variants; the base without a name of its own
  variantLabel: 'Variants',
  variantBase: 'Base',
  sequenceTemplate: `<sequence numbered="yes">
  Shop [person]
  Shop -> API: POST /orders
  API -> DB [db]: store
  API --> Queue [queue]: order.created
  API --> Shop: 201 Created
</sequence>`,

  // pipeline
  pipelineTitle: 'Pipeline',
  pipelineDescription: 'Processing chains: steps in order with one measured value per step',
  pipelineUseWhen: 'Compare several chains of processing steps, e.g. which step changes something how often.',
  pipelineAttrUnit: 'Unit of the value',
  pipelineAttrUnitHelp: 'e.g. "% changed"',
  pipelineAttrMax: 'Maximum',
  pipelineAttrMaxHelp: 'value at which the bar is full',
  pipelineSyntaxChain: 'Chain: description\n  Step A\n  Step B: 42',
  pipelineSyntaxChainText: 'chain with steps (indented), value after the colon',
  pipelineSyntaxNote: 'Step: 42 – hint',
  pipelineSyntaxNoteText: 'value and hint (appears on hover)',
  pipelineSyntaxExternal: 'Step [external]',
  pipelineSyntaxExternalText: '↗ calls an external service',
  pipelineSyntaxAi: 'Step [ai]',
  pipelineSyntaxAiText: '✦ AI model',
  pipelineSyntaxCheck: 'Step [check]',
  pipelineSyntaxCheckText: '✓ only checks, changes nothing',
  pipelineSyntaxUnit: 'unit="% changed" max="100"',
  pipelineSyntaxUnitText: 'unit and full bar',
  pipelineTagExternal: 'calls an external service',
  pipelineTagAi: 'AI model',
  pipelineTagCheck: 'only checks, changes nothing',
  pipelineTagNew: 'new',
  pipelineTagLegacy: 'being replaced',
  pipelineEmpty: 'No chain yet. Example: "Name: description" and indented below it the steps.',
  pipelineLegend: '{unit} (bar = share of {max})',
  pipelineTemplate: `<pipeline unit="% changed">
  Domestic: DE, 1,200 runs
    Normalize: 12
    Check street [external]: 64 – match with reference data
    Plausibility [ai, check]
  International: all other countries
    Normalize: 9
    Geocoding [external]: 31
</pipeline>`,

  // bar chart
  barsTitle: 'Bar chart',
  barsDescription: 'Values as bars, columns or lines, also stacked',
  barsUseWhen: 'Compare amounts (bars) or show a development over time (columns, line or area for many points in time).',
  barsAttrTitle: 'Title',
  barsAttrForm: 'Form',
  barsAttrFormHelp: 'bars = horizontal, columns = vertical (over time), line and area = development over many points in time',
  barsAttrSeries: 'Series',
  barsAttrSeriesHelp: 'names of the values per row, separated by commas',
  barsAttrScale: 'Scale',
  barsAttrScaleHelp: 'share = shares in %: one value per row = share of the total, several = each row to 100 %',
  barsAttrUnit: 'Unit',
  barsAttrHeight: 'Height (columns, line, area, px)',
  barsSyntaxRow: 'Monday: 1234',
  barsSyntaxRowText: 'one row = one bar; 1,234.5 and 1.234,5 both work',
  barsSyntaxStacked: 'Monday: 1234, 56',
  barsSyntaxStackedText: 'several values = stacked',
  barsSyntaxSeries: 'series="Automatic, Manual"',
  barsSyntaxSeriesText: 'names of the values (legend)',
  barsSyntaxColumns: 'form="columns"',
  barsSyntaxColumnsText: 'vertical columns, e.g. for days',
  barsSyntaxLine: 'form="line"',
  barsSyntaxLineText: 'one line per series with the axes of the columns, for many points in time; form="area" fills below',
  barsSyntaxShare: 'scale="share"',
  barsSyntaxShareText: 'one value per row: each bar is its share of the total (instead of a pie chart); several values: each row to 100 %, on the right the share of the last series',
  barsNeedsLabel: '"Label: value" expected',
  barsNeedsNumbers: 'values as numbers, e.g. "1234, 56"',
  barsEmpty: 'No data yet. Example: "Monday: 12, 3"',
  barsSeries: 'Series {n}',
  barsSum: 'Total',
  barsAsTable: 'As table',
  tableAddRow: 'Row',
  tableRemoveRow: 'Remove row',
  tableAddColumn: 'Add a column behind this one',
  tableRemoveColumn: 'Remove column',
  tableNewRow: 'New',
  tableNewColumn: 'New column',
  barsTemplate: `<bars title="Orders" series="Online, Store">
  January: 1,240, 310
  February: 1,105, 290
  March: 1,390, 335
</bars>`,

  // page list
  pageListTitle: 'Page list',
  pageListDescription: 'Pages of a folder as a table, list, cards or board, with columns from the front matter; maintains itself',
  pageListUseWhen: 'Overview of decisions (ADRs), runbooks, services or meetings that picks up new pages by itself.',
  pageListAttrFrom: 'Folder',
  pageListAttrFromHelp: 'relative to the page, several separated by commas; empty = the page\'s own folder',
  pageListAttrColumns: 'Columns',
  pageListAttrColumnsHelp: 'keys from the front matter or number, title, path, links; "date:Decided" sets the heading',
  pageListAttrSort: 'Sorting',
  pageListAttrSortHelp: 'column, with "-" descending, several separated by commas; empty = as in the tree',
  pageListAttrWhere: 'Filter',
  pageListAttrWhereHelp: 'status=accepted|proposed, status!=superseded, owner (set), !supersedes (empty)',
  pageListAttrGroup: 'Group by',
  pageListAttrGroupHelp: 'one column, e.g. status',
  pageListAttrView: 'View',
  pageListAttrDepth: 'Depth',
  pageListAttrDepthHelp: 'how many levels of subfolders are included',
  pageListAttrEmpty: 'Text without results',
  pageListSyntaxFrom: 'from="Decisions"',
  pageListSyntaxFromText: 'folder relative to the page; without it the page\'s own folder (X.md → X/)',
  pageListSyntaxColumns: 'columns="number, title, status, date"',
  pageListSyntaxColumnsText: 'columns; number = number at the start of the file name, title = first heading',
  pageListSyntaxSort: 'sort="-number"',
  pageListSyntaxSortText: 'descending by number',
  pageListSyntaxWhere: 'where="status!=superseded"',
  pageListSyntaxWhereText: 'filter; several separated by commas, join values with |',
  pageListSyntaxGroupText: 'groups and view (table, list, cards, board)',
  pageListSyntaxBoardText: 'board: one column per group (default: status), cards in it',
  pageListNoFolder: 'Folder "{dir}" does not exist (from="{from}").',
  pageListBadView: 'view="{view}" does not exist. Allowed: table, list, cards, board',
  pageListBadDepth: 'depth is a number from 1 to 9',
  pageListBadWhere: 'Filter "{where}" cannot be read. Example: status=accepted',
  pageListColNumber: 'No.',
  pageListColTitle: 'Title',
  pageListColPath: 'Path',
  pageListColLinks: 'Linked from',
  pageListNoValue: '(not set)',
  pageListEmpty: 'No pages.',
  pageListNeedsFolder: 'The page list needs the folder: only this file is open.',
  pageListTemplate: '<page-list columns="number, title, status, date" sort="-number"></page-list>',
} satisfies Messages;

export const de: Translation<typeof en> = {
  atLine: 'Zeile {line}: {text}',

  // timeline
  timelineTitle: 'Zeitachse',
  timelineDescription: 'Vorhaben als Balken über Monate, mit Meilensteinen und Bereichen',
  timelineUseWhen: 'Roadmaps, Release- und Projektpläne: Was passiert wann, und was davon ist fertig?',
  timelineSyntaxLane: '== Bereich ==',
  timelineSyntaxLaneText: 'neues Band, z. B. Team oder Thema',
  timelineSyntaxBar: 'Vorhaben: Jan–Mär',
  timelineSyntaxBarText: 'Balken; auch 01-03, Q2, 2026-11 .. 2027-02',
  timelineSyntaxStatus: 'Vorhaben [läuft]: Q2',
  timelineSyntaxStatusText: 'Status: geplant, läuft, fertig, risiko',
  timelineSyntaxDetail: '  Detail',
  timelineSyntaxDetailText: 'eingerückt darunter: Punkte im Tooltip',
  timelineSyntaxMilestone: '◆ Meilenstein: Jun',
  timelineSyntaxMilestoneText: 'Meilenstein (auch * Name: Jun); vor dem ersten Bereich gilt er für alle',
  timelineSyntaxYearText: 'Jahr für Angaben ohne Jahr',
  timelineSyntaxFromToText: 'sichtbarer Zeitraum',
  timelineSyntaxToday: 'today="aus"',
  timelineSyntaxTodayText: 'Heute-Linie ausblenden (oder fester Monat, z. B. 2026-06)',
  timelineAttrYear: 'Jahr',
  timelineAttrYearHelp: 'für Angaben ohne Jahr; leer = aktuelles Jahr',
  timelineAttrFrom: 'Sichtbar ab',
  timelineAttrFromHelp: 'z. B. 2026-01; leer = automatisch',
  timelineAttrTo: 'Sichtbar bis',
  timelineAttrToHelp: 'z. B. 2026-12; leer = automatisch',
  timelineAttrToday: 'Heute-Linie',
  timelineAttrTodayHelp: 'leer = aktueller Tag, „aus“ = keine, oder z. B. 2026-06',
  timelineMissingRange: 'Zeitraum fehlt, z. B. „{name}: Jan–Mär“',
  timelineInvalidRange: '„{range}“ ist kein Zeitraum. Möglich: 03, Mär, 2027-03, Q2, Jan–Mär',
  timelineMissingName: 'Name fehlt',
  timelineSyntaxDependency: 'Neue Suche -> Checkout',
  timelineSyntaxDependencyText: 'Abhängigkeit: Linie vom Ende des einen zum Anfang des anderen Balkens, rot, wenn er zu früh beginnt',
  timelineSyntaxScaleText: 'Einteilung der Achse: Tag, Woche, Monat, Quartal oder Jahr; leer = nach Breite',
  timelineAttrScale: 'Einteilung',
  timelineAttrScaleHelp: 'Tag, Woche, Monat, Quartal oder Jahr; leer = nach Breite',
  timelineUnknownItem: 'kein Vorhaben namens „{name}“',
  timelineLate: '„{to}“ beginnt vor Ende von „{from}“',
  timelineEmpty: 'Noch keine Einträge. Beispiel: „== Bereich ==“ und darunter „Vorhaben: Jan–Mär“.',
  timelineAllLanes: 'Gesamt',
  timelineToday: 'heute',
  timelineDays: { one: '{n} Tag', other: '{n} Tage' },
  timelineTemplate: `<timeline year="2026">
  ◆ Jahresplanung steht: Jan

  == Produkt ==
  Neue Suche [fertig]: Jan–Mär
    Filter nach Marke und Preis
  Checkout überarbeiten [läuft]: Mär–Jun
  ◆ Beta für Stammkunden: Mai

  == Betrieb ==
  Monitoring vereinheitlichen [geplant]: Q3
  Umzug Rechenzentrum [risiko]: Sep–Dez
</timeline>`,
  // git graph
  gitTitle: 'Git-Graph',
  gitDescription: 'Branches, Commits, Merges und Cherry-Picks in zeitlicher Reihenfolge',
  gitUseWhen: 'Wie kommen Änderungen ins Produkt? Eine Branching-Strategie, ein Release oder einen Hotfix erklären.',
  gitSyntaxCommit: 'main: Suche ergänzt',
  gitSyntaxCommitText: 'Commit auf einem Branch; vom zuerst genannten Branch geht alles aus, ohne Text erscheint nur der Punkt',
  gitSyntaxBranchText: 'neuer Branch, wenn es „develop“ noch nicht gibt',
  gitSyntaxMerge: 'develop -> main: Release',
  gitSyntaxMergeText: 'Merge, wenn es „main“ schon gibt; der Text ist optional',
  gitSyntaxPick: 'main --> develop: Login repariert',
  gitSyntaxPickText: 'Cherry-Pick: übernimmt den Commit „Login repariert“ von „main“; ohne Text den letzten',
  gitSyntaxTag: 'develop -> main [v1.0]',
  gitSyntaxTagText: 'Tag, am Ende jedes Commits, Merges oder Cherry-Picks',
  gitAttrDirection: 'Richtung',
  gitAttrDirectionHelp: 'lr = nach rechts, tb = nach unten mit den Texten neben dem Graphen; leer = nach Breite',
  gitEmpty: 'Noch keine Commits. Beispiel: „main: Erster Commit“ und darunter „main -> develop“.',
  gitLine: '„{text}“ ist weder ein Commit („main: Text“) noch ein Branch oder Merge („main -> develop“)',
  gitUnknownBranch: 'Den Branch „{name}“ gibt es noch nicht. Eine Zeile davor legt ihn an: „{first} -> {name}“',
  gitSameBranch: '„{name}“ lässt sich nicht in sich selbst mergen',
  gitNewBranchMessage: 'Diese Zeile legt den Branch „{name}“ an, weil es ihn noch nicht gibt. Text und Tags sind nur bei einem Merge möglich',
  gitUnknownCommit: 'kein Commit „{message}“ auf „{name}“',
  gitNothingToMerge: 'nichts zu mergen: „{to}“ enthält schon alles aus „{from}“',
  gitEmptyBranch: 'kein Commit auf dem Branch „{name}“',
  gitAriaFrom: 'Branch von {name}',
  gitAriaMerge: 'Merge von {from} in {to}',
  gitAriaPick: 'Cherry-Pick von {from} nach {to}',
  gitTemplate: `<git-graph>
  main: Erste Version [v1.0]
  main -> develop
  develop: Suche ergänzt
  develop -> feature/login
  feature/login: Login-Formular
  main -> hotfix
  hotfix: Checkout repariert
  hotfix -> main [v1.0.1]
  hotfix -> develop
  feature/login -> develop
  develop -> main: Release [v1.1]
</git-graph>`,
  // Gantt chart: the timeline with one row per task
  ganttTitle: 'Gantt-Diagramm',
  ganttDescription: 'Aufgaben als Balken über Tage und Wochen, eine Zeile je Aufgabe, mit Abhängigkeiten',
  ganttUseWhen: 'Wer macht was wann, und was wartet worauf? Für Sprints, Releases, Umzüge und andere Vorhaben über Tage und Wochen.',
  ganttSyntaxTask: 'Aufgabe: 1. Mär – 12. Mär',
  ganttSyntaxTaskText: 'Balken, Enddatum eingeschlossen; auch 2027-03-01 .. 2027-03-12, ein einzelner Tag oder ganze Monate wie Mär–Apr',
  ganttSyntaxStatus: 'Aufgabe [läuft]: 8. Mär – 12. Mär',
  ganttSyntaxMilestone: '◆ Release: 29. Mär',
  ganttSyntaxDependency: 'Bauen -> Testen',
  ganttTemplate: `<gantt year="2027">
  == Checkout ==
  Entwurf [fertig]: 1. Mär – 5. Mär
  Bauen [läuft]: 8. Mär – 19. Mär
    Erst Bezahlung, dann Gutscheine
  Testen [geplant]: 22. Mär – 26. Mär
  ◆ Release: 29. Mär

  == Betrieb ==
  Monitoring [risiko]: 10. Mär – 19. Mär
  Lasttest [geplant]: 22. Mär – 24. Mär

  Entwurf -> Bauen -> Testen -> Release
  Monitoring -> Lasttest
</gantt>`,

  // story map
  storyMapTitle: 'User Story Map',
  storyMapDescription: 'Aktivitäten und Schritte als Rückgrat, darunter die Stories nach Release geschnitten',
  storyMapUseWhen: 'Ein Produkt aus Sicht der Nutzer planen: was gehört ins erste Release, was kommt später, und fehlt ein Schritt?',
  storyMapAttrReleases: 'Releases',
  storyMapAttrReleasesHelp: 'Reihenfolge und Namen, z. B. „mvp=Erste Version, r2=Release 2“. Ohne Angabe: Reihenfolge im Text',
  storyMapSyntaxLevels: 'Aktivität:\n  Schritt\n    Story [mvp]',
  storyMapSyntaxLevelsText: 'drei Ebenen durch Einrückung; die Art in [ ] ist das Release',
  storyMapSyntaxDesc: 'Story: Beschreibung',
  storyMapSyntaxDescText: 'Beschreibung erscheint klein unter der Story',
  storyMapSyntaxStatus: 'Story [mvp, fertig]',
  storyMapSyntaxStatusText: 'Status: fertig ✓, in-arbeit ◐, risiko ⚠',
  storyMapSyntaxReleases: 'releases="mvp=Erste Version, r2=Später"',
  storyMapSyntaxReleasesText: 'Reihenfolge und Namen der Release-Scheiben',
  storyMapNeedsActivity: 'Zuerst eine Aktivität ohne Einrückung, z. B. „Finden:“.',
  storyMapNeedsStep: 'Story „{name}“ braucht einen Schritt darüber (eine Ebene weniger eingerückt).',
  storyMapTooDeep: 'Zu tief eingerückt: Aktivität → Schritt → Story, mehr Ebenen gibt es nicht.',
  storyMapEmpty: 'Noch keine Aktivität. Beispiel: „Finden:“, darunter eingerückt Schritte, darunter Stories.',
  storyMapNoRelease: 'Ohne Release',
  storyMapStatusDone: 'fertig',
  storyMapStatusInProgress: 'in Arbeit',
  storyMapStatusRisk: 'Risiko',
  storyMapTemplate: `<story-map releases="mvp=Erste Version, r2=Release 2">
  Finden:
    Suchen
      Volltextsuche [mvp]
      Filter nach Größe [r2]
    Stöbern
      Kategorien [mvp, fertig]
  Kaufen:
    Warenkorb
      Artikel ablegen [mvp]
    Bezahlen
      Rechnung [mvp]
      PayPal [r2, risiko]: Vertrag noch offen
</story-map>`,

  // kanban
  kanbanTitle: 'Kanban',
  kanbanDescription: 'Aufgaben als Karten in Spalten nach Status, mit Zuständigen',
  kanbanUseWhen: 'Auf einen Blick sehen, was offen, in Arbeit und fertig ist, und wer woran arbeitet.',
  kanbanAttrColumns: 'Spalten',
  kanbanAttrColumnsHelp: 'Reihenfolge und Namen, z. B. „offen=Offen, in-arbeit=In Arbeit, fertig=Fertig“. Ohne Angabe: Reihenfolge im Text',
  kanbanSyntaxCard: 'Aufgabe [in-arbeit] @anna: Beschreibung',
  kanbanSyntaxCardText: 'eine Karte je Zeile; der Status in [ ] ist die Spalte, @name die zuständige Person; ohne Status steht die Karte in der ersten Spalte',
  kanbanSyntaxColumns: 'columns="offen=Offen, in-arbeit=In Arbeit, fertig=Fertig"',
  kanbanSyntaxColumnsText: 'Reihenfolge und Namen der Spalten; andere Arten erscheinen auf der Karte',
  kanbanEmpty: 'Noch keine Karte. Beispiel: „Tests schreiben [in-arbeit] @anna“.',
  kanbanTemplate: `<kanban columns="offen=Offen, in-arbeit=In Arbeit, fertig=Fertig">
  Release planen [offen]
  Tests schreiben [in-arbeit] @anna
  Login reparieren [in-arbeit, risiko] @ben: wartet auf die API
  CI einrichten [fertig] @anna
</kanban>`,

  // customer journey
  journeyTitle: 'Customer Journey',
  journeyDescription: 'Phasen einer Kundenreise mit Aktionen, Schmerzpunkten, Chancen und Stimmungskurve',
  journeyUseWhen: 'Das Erlebnis einer Person über alle Schritte zeigen und sehen, wo es hakt und wo es Chancen gibt.',
  journeySyntaxPhase: 'Phase: Beschreibung\n  Tun: vergleicht Preise',
  journeySyntaxPhaseText: 'Phasen ohne Einrückung, Zeilen eingerückt als „Zeile: Inhalt“',
  journeySyntaxMood: '  Stimmung: 3',
  journeySyntaxMoodText: 'Zeile nur mit Zahlen → Kurve mit Gesichtern (1 bis 5 oder eigene Skala)',
  journeySyntaxTone: '  Schmerz: …\n  Chance: …',
  journeySyntaxToneText: 'Zeilen mit Schmerz/Problem rot, mit Chance/Idee grün hinterlegt',
  journeySyntaxList: '  Tun: erstens\n  Tun: zweitens',
  journeySyntaxListText: 'gleiche Zeile mehrfach = Aufzählung',
  journeyNeedsPhase: 'Zuerst eine Phase ohne Einrückung, z. B. „Entdecken:“.',
  journeyNeedsColon: '„{text}“: Zeile und Inhalt mit Doppelpunkt trennen, z. B. „Tun: vergleicht Preise“.',
  journeyEmpty: 'Noch keine Phase. Beispiel: „Entdecken:“, darunter eingerückt „Tun: …“, „Schmerz: …“, „Stimmung: 3“.',
  journeyTemplate: `<journey>
  Entdecken: Instagram, Google
    Tun: sieht Werbung, vergleicht Preise
    Schmerz: zu viele ähnliche Artikel
    Stimmung: 3
  Bestellen
    Tun: wählt Größe, bezahlt
    Schmerz: unsicher bei der Größe
    Chance: Größenberater
    Stimmung: 2
  Erhalten
    Tun: packt aus
    Stimmung: 4
  Zurücksenden
    Tun: druckt Label
    Schmerz: kein Drucker
    Chance: QR-Code statt Label
    Stimmung: 1
</journey>`,

  // 2×2 matrix
  matrixTitle: '2×2-Matrix',
  matrixDescription: 'Einträge nach zwei Werten in vier Quadranten, z. B. Nutzen und Aufwand',
  matrixUseWhen: 'Priorisieren oder Risiken einschätzen: Was bringt viel bei wenig Aufwand, was ist wahrscheinlich und teuer?',
  matrixAttrX: 'x-Achse',
  matrixAttrY: 'y-Achse',
  matrixDefaultX: 'Aufwand',
  matrixDefaultY: 'Nutzen',
  matrixAttrQuadrants: 'Quadranten',
  matrixAttrQuadrantsHelp: 'oben links, oben rechts, unten links, unten rechts – mit Komma getrennt',
  matrixAttrMax: 'Höchstwert',
  matrixSyntaxItem: 'Eintrag: 3, 8',
  matrixSyntaxItemText: 'x-Wert, y-Wert (0 bis max)',
  matrixSyntaxNote: 'Eintrag: 3, 8 – Notiz',
  matrixSyntaxNoteText: 'Notiz erscheint beim Darüberfahren',
  matrixSyntaxKind: 'Eintrag [r2]: 6, 7',
  matrixSyntaxKindText: 'erste Art bestimmt die Farbe (Legende)',
  matrixSyntaxAxes: 'x="Aufwand" y="Nutzen" quadrants="Quick Wins, Große Projekte, Lückenfüller, Zeitfresser"',
  matrixSyntaxAxesText: 'Achsen und Quadranten (oben links, oben rechts, unten links, unten rechts)',
  matrixMissingValues: '„{text}“: Werte fehlen, z. B. „{text}: 3, 8“ (x, y).',
  matrixTwoNumbers: '„{name}“: zwei Zahlen erwartet, z. B. „3, 8“ (x, y).',
  matrixOutOfRange: '„{name}“: Werte müssen zwischen 0 und {max} liegen (max="{max}").',
  matrixAria: '{y} über {x}',
  matrixNoKind: 'ohne Art',
  matrixEmpty: 'Noch keine Einträge. Beispiel: „Größenberater: 3, 8“ (x, y).',
  matrixTemplate: `<matrix x="Aufwand" y="Nutzen" quadrants="Quick Wins, Große Projekte, Lückenfüller, Zeitfresser">
  Größenberater: 3, 8 – Daten liegen schon vor
  Foto-Upload: 6, 7
  QR-Code statt Label: 2, 6
  Neues Design: 9, 4
  Newsletter-Umfrage: 2, 2
</matrix>`,

  // risk matrix: the shorthand of the matrix as a 5×5 grid
  riskMatrixTitle: 'Risikomatrix',
  riskMatrixDescription: 'Risiken nach Eintrittswahrscheinlichkeit und Schaden als Raster 5×5',
  riskMatrixSyntaxNoteText: 'Notiz steht in der Liste unter dem Raster',
  riskLevel_lo: 'geringes Risiko',
  riskLevel_mid: 'mittleres Risiko',
  riskLevel_hi: 'hohes Risiko',
  riskMatrixSyntaxAxes: 'x="Wahrscheinlichkeit" y="Schaden" max="5"',
  riskMatrixSyntaxAxesText: 'Achsen; Werte von 0 bis max werden auf fünf Stufen gerundet (mit max="5" auf die nächste ganze Zahl)',
  riskMatrixTemplate: `<risk-matrix x="Wahrscheinlichkeit" y="Schaden" max="5">
  Paketdienst-API fällt aus: 3, 4 – kein zweiter Anbieter
  Datenbank voll: 1, 5
  Zertifikat wird ungültig: 4, 2 – Erinnerung fehlt
  Alte Bibliothek: 4, 3
</risk-matrix>`,

  // decision table
  decisionsTitle: 'Entscheidungstabelle',
  decisionsDescription: 'Geschäftsregeln als Tabelle aus Bedingungen und Ergebnissen, geprüft auf Lücken und Widersprüche',
  decisionsUseWhen: 'Regeln festhalten, die Fachbereich und Entwicklung gleich lesen sollen, z. B. Versandkosten, Rabatte oder Freigaben.',
  decisionsAttrPolicy: 'Trefferregel',
  decisionsAttrPolicyHelp: 'unique = genau eine Regel passt, first = die erste passende gilt',
  decisionsSyntaxHead: '| Kundentyp | Betrag | → Versand |',
  decisionsSyntaxHeadText: 'Kopfzeile: Bedingungen, dann Ergebnisse mit „→“',
  decisionsSyntaxRule: '| Neu | < 50 | Standard |',
  decisionsSyntaxRuleText: 'eine Regel je Zeile',
  decisionsSyntaxAnyText: 'egal (passt immer)',
  decisionsSyntaxNumbersText: 'Zahlenbedingungen (Einheit dahinter erlaubt)',
  decisionsSyntaxList: 'DE, AT · nicht DE',
  decisionsSyntaxListText: 'Werteliste, verneint',
  decisionsSyntaxPolicyText: 'erste passende Regel gilt; Überschneidungen sind dann gewollt',
  decisionsEmpty: 'Noch keine Tabelle. Kopfzeile z. B. „| Kundentyp | Betrag | → Versand |“.',
  decisionsNoOutput: 'Keine Ergebnis-Spalte: Ergebnisse beginnen mit „→“, z. B. „| → Versand |“.',
  decisionsOrder: 'Erst alle Bedingungen, dann die Ergebnisse (mit „→“).',
  decisionsColumnCount: '{found} statt {expected} Spalten.',
  decisionsInvalidCondition: '„{cell}“ in „{column}“ ist keine gültige Bedingung, z. B. „< 50“, „50..100“ oder „-“.',
  decisionsTooMany: 'Zu viele Kombinationen ({count}) für eine vollständige Prüfung.',
  decisionsDuplicate: 'Regeln {a} und {b} treffen teils dieselben Fälle (gleiches Ergebnis), z. B. {example}.',
  decisionsConflict: 'Regeln {a} und {b} widersprechen sich, z. B. bei {example}.',
  decisionsGap: 'Keine Regel für: {example}.',
  decisionsOtherValue: 'sonstiger Wert',
  decisionsAnyValue: 'beliebig',
  decisionsBetween: '{col} zwischen {lower} und {upper}',
  decisionsOk: 'Vollständig und ohne Widersprüche (für die genannten Werte).',
  decisionsPolicyFirst: 'Trefferregel: die erste passende Regel gilt',
  decisionsPolicyUnique: 'Trefferregel: genau eine Regel passt',
  decisionsTemplate: `<decisions>
  | Kundentyp | Bestellwert | → Versand | → Rabatt |
  |-----------|-------------|-----------|----------|
  | Neu       | < 50 €      | 4,95 €    | 0 %      |
  | Neu       | >= 50 €     | frei      | 5 %      |
  | Stamm     | -           | frei      | 10 %     |
</decisions>`,

  // charts: shared
  chartValue: 'Wert',

  // sequence diagram
  sequenceTitle: 'Sequenzdiagramm',
  sequenceDescription: 'Nachrichten zwischen Beteiligten in zeitlicher Reihenfolge',
  sequenceUseWhen: 'Wer ruft wen in welcher Reihenfolge auf? Für Schnittstellen, Event-Flüsse und Fehlerfälle.',
  sequenceAttrNumbered: 'Nummeriert',
  sequenceAttrNumberedHelp: 'Nachrichten durchnummerieren',
  sequenceAttrColored: 'Farbig',
  sequenceAttrColoredHelp: 'jede Nachricht in der Farbe ihres Absenders zeichnen',
  sequenceSyntaxSync: 'A -> B: Aufruf',
  sequenceSyntaxSyncText: 'synchrone Nachricht (Aufruf), durchgezogen',
  sequenceSyntaxAsync: 'B --> A: Ereignis',
  sequenceSyntaxAsyncText: 'asynchrone Nachricht oder Antwort, gestrichelt; eine Antwort auf einen Aufruf zeichnet den Aktivierungsbalken',
  sequenceSyntaxSelf: 'A -> A: rechnet',
  sequenceSyntaxSelfText: 'Nachricht an sich selbst',
  sequenceSyntaxDivider: '== Fehlerfall ==',
  sequenceSyntaxDividerText: 'Abschnitt (Trennlinie mit Titel)',
  sequenceSyntaxBlock: 'alt: bezahlt … else: offen … end',
  sequenceSyntaxBlockText: 'Rahmen: alt (Alternativen mit else), opt (optional), loop (Schleife), par (parallel mit else); verschachtelbar, auch alternative, schleife, sonst, ende …',
  sequenceSyntaxNoteText: 'Notiz über einem Beteiligten; „note A, B: …“ über mehreren',
  sequenceSyntaxParticipant: 'Name [person]: Beschreibung',
  sequenceSyntaxParticipantText: 'Beteiligter vorab, Reihenfolge = erste Nennung',
  sequenceSyntaxKinds: '[person] [extern] [queue] [db]',
  sequenceSyntaxKindsText: 'Art des Beteiligten',
  sequenceMissingName: 'Name fehlt',
  sequenceEndWithoutBlock: '„end“ ohne offenen Rahmen',
  sequenceElseOutside: '„else“ nur in alt oder par',
  sequenceBlockOpen: 'Rahmen nicht mit „end“ geschlossen',
  sequenceEmpty: 'Noch keine Teilnehmer. Beispiel: „A -> B: Nachricht“',
  sequenceAsync: 'asynchron (Nachricht/Ereignis)',
  sequenceSync: 'synchron (Aufruf)',

  playLabel: 'Schritte',
  playStart: 'Schritt für Schritt',
  playBack: 'Vorheriger Schritt (←)',
  playNext: 'Nächster Schritt (→)',
  playEnd: 'Alle Schritte zeigen',
  tagFilter: 'Nach Tag filtern',
  variantLabel: 'Varianten',
  variantBase: 'Basis',
  sequenceTemplate: `<sequence numbered="ja">
  Shop [person]
  Shop -> API: POST /orders
  API -> DB [db]: speichern
  API --> Queue [queue]: order.created
  API --> Shop: 201 Created
</sequence>`,

  // pipeline
  pipelineTitle: 'Pipeline',
  pipelineDescription: 'Verarbeitungsketten: Schritte in Reihenfolge mit einem Messwert je Schritt',
  pipelineUseWhen: 'Mehrere Ketten aus Verarbeitungsschritten vergleichen, z. B. welcher Schritt wie oft etwas ändert.',
  pipelineAttrUnit: 'Einheit des Werts',
  pipelineAttrUnitHelp: 'z. B. „% geändert“',
  pipelineAttrMax: 'Höchstwert',
  pipelineAttrMaxHelp: 'Wert, bei dem der Balken voll ist',
  pipelineSyntaxChain: 'Kette: Beschreibung\n  Schritt A\n  Schritt B: 42',
  pipelineSyntaxChainText: 'Kette mit Schritten (eingerückt), Wert nach dem Doppelpunkt',
  pipelineSyntaxNote: 'Schritt: 42 – Hinweis',
  pipelineSyntaxNoteText: 'Wert und Hinweis (erscheint beim Darüberfahren)',
  pipelineSyntaxExternal: 'Schritt [extern]',
  pipelineSyntaxExternalText: '↗ ruft externen Dienst',
  pipelineSyntaxAi: 'Schritt [ki]',
  pipelineSyntaxAiText: '✦ KI-Modell',
  pipelineSyntaxCheck: 'Schritt [pruefung]',
  pipelineSyntaxCheckText: '✓ prüft nur, ändert nichts',
  pipelineSyntaxUnit: 'unit="% geändert" max="100"',
  pipelineSyntaxUnitText: 'Einheit und voller Balken',
  pipelineTagExternal: 'ruft externen Dienst',
  pipelineTagAi: 'KI-Modell',
  pipelineTagCheck: 'prüft nur, ändert nichts',
  pipelineTagNew: 'neu',
  pipelineTagLegacy: 'wird abgelöst',
  pipelineEmpty: 'Noch keine Kette. Beispiel: „Name: Beschreibung“ und darunter eingerückt die Schritte.',
  pipelineLegend: '{unit} (Balken = Anteil an {max})',
  pipelineTemplate: `<pipeline unit="% geändert">
  Inland: DE, 1.200 Läufe
    Normalisieren: 12
    Straße prüfen [extern]: 64 – Abgleich mit Referenzdaten
    Plausibilität [ki, pruefung]
  Ausland: alle anderen Länder
    Normalisieren: 9
    Geocoding [extern]: 31
</pipeline>`,

  // bar chart
  barsTitle: 'Balkendiagramm',
  barsDescription: 'Werte als Balken, Säulen oder Linie, auch gestapelt',
  barsUseWhen: 'Mengen vergleichen (Balken) oder eine Entwicklung über die Zeit zeigen (Säulen, Linie oder Fläche bei vielen Zeitpunkten).',
  barsAttrTitle: 'Titel',
  barsAttrForm: 'Form',
  barsAttrFormHelp: 'Balken = waagerecht, Säulen = senkrecht (Zeitverlauf), Linie und Fläche = Verlauf über viele Zeitpunkte',
  barsAttrSeries: 'Reihen',
  barsAttrSeriesHelp: 'Namen der Werte je Zeile, mit Komma getrennt',
  barsAttrScale: 'Skala',
  barsAttrScaleHelp: 'anteil = Anteile in %: ein Wert je Zeile = Anteil an der Summe, mehrere = jede Zeile auf 100 %',
  barsAttrUnit: 'Einheit',
  barsAttrHeight: 'Höhe (Säulen, Linie, Fläche, px)',
  barsSyntaxRow: 'Montag: 1.234',
  barsSyntaxRowText: 'eine Zeile = ein Balken; Zahlen deutsch geschrieben',
  barsSyntaxStacked: 'Montag: 1.234, 56',
  barsSyntaxStackedText: 'mehrere Werte = gestapelt',
  barsSyntaxSeries: 'series="Automatisch, Manuell"',
  barsSyntaxSeriesText: 'Namen der Werte (Legende)',
  barsSyntaxColumns: 'form="säulen"',
  barsSyntaxColumnsText: 'senkrechte Säulen, z. B. für Tage',
  barsSyntaxLine: 'form="linie"',
  barsSyntaxLineText: 'eine Linie je Reihe mit den Achsen der Säulen, für viele Zeitpunkte; form="fläche" füllt darunter',
  barsSyntaxShare: 'scale="anteil"',
  barsSyntaxShareText: 'ein Wert je Zeile: jeder Balken ist sein Anteil an der Summe (statt eines Tortendiagramms); mehrere Werte: jede Zeile auf 100 %, rechts steht der Anteil der letzten Reihe',
  barsNeedsLabel: '„Beschriftung: Wert“ erwartet',
  barsNeedsNumbers: 'Werte als Zahlen, z. B. „1.234, 56“',
  barsEmpty: 'Noch keine Daten. Beispiel: „Montag: 12, 3“',
  barsSeries: 'Reihe {n}',
  barsSum: 'Summe',
  barsAsTable: 'Als Tabelle',
  tableAddRow: 'Zeile',
  tableRemoveRow: 'Zeile entfernen',
  tableAddColumn: 'Spalte dahinter einfügen',
  tableRemoveColumn: 'Spalte entfernen',
  tableNewRow: 'Neu',
  tableNewColumn: 'Neue Spalte',
  barsTemplate: `<bars title="Bestellungen" series="Online, Filiale">
  Januar: 1.240, 310
  Februar: 1.105, 290
  März: 1.390, 335
</bars>`,

  // page list
  pageListTitle: 'Seitenliste',
  pageListDescription: 'Seiten eines Ordners als Tabelle, Liste, Karten oder Board, mit Spalten aus dem Seitenkopf; pflegt sich selbst',
  pageListUseWhen: 'Übersicht über Entscheidungen (ADRs), Runbooks, Services oder Besprechungen, die neue Seiten von selbst aufnimmt.',
  pageListAttrFrom: 'Ordner',
  pageListAttrFromHelp: 'relativ zur Seite, mehrere mit Komma; leer = eigener Ordner der Seite',
  pageListAttrColumns: 'Spalten',
  pageListAttrColumnsHelp: 'Schlüssel aus dem Seitenkopf oder nummer, titel, pfad, links; „date:Beschlossen“ setzt die Überschrift',
  pageListAttrSort: 'Sortierung',
  pageListAttrSortHelp: 'Spalte, mit „-“ absteigend, mehrere mit Komma; leer = wie im Baum',
  pageListAttrWhere: 'Filter',
  pageListAttrWhereHelp: 'status=angenommen|vorgeschlagen, status!=abgelöst, owner (gesetzt), !supersedes (leer)',
  pageListAttrGroup: 'Gruppieren nach',
  pageListAttrGroupHelp: 'eine Spalte, z. B. status',
  pageListAttrView: 'Ansicht',
  pageListAttrDepth: 'Tiefe',
  pageListAttrDepthHelp: 'wie viele Ebenen von Unterordnern einbezogen werden',
  pageListAttrEmpty: 'Text ohne Treffer',
  pageListSyntaxFrom: 'from="Entscheidungen"',
  pageListSyntaxFromText: 'Ordner relativ zur Seite; ohne Angabe der eigene Ordner (X.md → X/)',
  pageListSyntaxColumns: 'columns="nummer, titel, status, date"',
  pageListSyntaxColumnsText: 'Spalten; nummer = Zahl am Anfang des Dateinamens, titel = erste Überschrift',
  pageListSyntaxSort: 'sort="-nummer"',
  pageListSyntaxSortText: 'absteigend nach Nummer',
  pageListSyntaxWhere: 'where="status!=abgelöst"',
  pageListSyntaxWhereText: 'Filter; mehrere mit Komma, Werte mit | verbinden',
  pageListSyntaxGroupText: 'Gruppen und Ansicht (table, list, cards, board)',
  pageListSyntaxBoardText: 'Board: eine Spalte je Gruppe (ohne Angabe nach status), darin Karten',
  pageListNoFolder: 'Ordner „{dir}“ gibt es nicht (from="{from}").',
  pageListBadView: 'view="{view}" gibt es nicht. Erlaubt: table, list, cards, board',
  pageListBadDepth: 'depth ist eine Zahl von 1 bis 9',
  pageListBadWhere: 'Filter „{where}“ nicht lesbar. Beispiel: status=angenommen',
  pageListColNumber: 'Nr.',
  pageListColTitle: 'Titel',
  pageListColPath: 'Pfad',
  pageListColLinks: 'Verlinkt von',
  pageListNoValue: '(ohne Angabe)',
  pageListEmpty: 'Keine Seiten.',
  pageListNeedsFolder: 'Die Seitenliste braucht den Ordner: Geöffnet ist nur diese Datei.',
  pageListTemplate: '<page-list columns="nummer, titel, status, date" sort="-nummer"></page-list>',
};
