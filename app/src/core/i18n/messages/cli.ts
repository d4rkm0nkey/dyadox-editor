// Messages: CLI, server, check/build/diff/drift/init output (server/).
// Keys are camelCase without dots and start with a short topic, e.g. paletteTitle, saveFailed.
// en is the reference; de must contain every key (checked by npm run typecheck).
// Keys starting with init*, agents*, build* (site texts) and codeFile* are content written into the user's docs:
// they are looked up in the document language (translate(docLang(), …)), not the UI language.
import type { Messages, Translation } from '../types';

export const en = {
  help: `Dyadox {version}

  dyadox [folder]   Open docs. Without a folder: docs/ in the Git root, otherwise the current folder.
  dyadox handbook [folder]
                      Create and open the handbook wiki with all features, in the UI language
                      (default: ~/Dyadox-Handbook; an existing one is only opened)
  dyadox stop       Stop the background process
  dyadox status     Show whether the background process is running
  dyadox check [folder|file] [options]
                      Checks without a browser (for CI and AI agents): links and anchors,
                      components and their attributes, diagram shorthand,
                      spec files in components/. Warns about fixed colors
                      and line breaks in the middle of a sentence.
                      Exit code 1 only on errors, not on warnings.
      --format <f>    text (default), json, gitlab (Code Quality), sarif, junit
      --json          same as --format json
      --changed       only what changed since --base, and pages that link to it
      --base <ref>    base for --changed (default: target branch of the MR, otherwise origin/main)
      --output <file>
                      write the report to a file; a short summary is still printed
      --if-doc        report nothing for a file outside Dyadox docs (for hooks)
      --fix           first fix what is unambiguous: set the status of superseded pages
                      ("supersedes" in another page) to "superseded"
  dyadox types [status] [folder] [--json]
                      State of the diagram types that came from Dyadox: current, update
                      available, changed by you, new in this version, no longer maintained.
  dyadox types update [name…] [options]
                      Updates unchanged copies to the latest version. Checks all usages first
                      and stops if one would get errors.
      --merge         also changed copies: three-way merge, conflicts are marked in the file
      --theirs        also changed copies: take the new version, drop your changes
      --force         update even if usages would get errors
      --dir <folder>  docs folder (default as with dyadox check)
  dyadox types keep <name…>
                      Keep your version of a changed type; the update counts as seen
  dyadox types add <name…>
                      Add a type from the catalog (new or deleted before)
  dyadox render <file> [options]
                      Draws a page or .viz file as PNG (as in the app) and reports
                      overlaps, clipped text, too wide diagrams and low
                      contrast. Stored in .dyadox/render/. Needs Chrome, Edge or Chromium.
      --block <n>     only the n-th diagram of the page
      --theme dark    in dark mode
      --width <px>    page width (default 900)
      --scale <n>     pixel density (default 1, 2 for sharp images)
      --out <file>    store the image elsewhere
      --allow-scripts run the scripts in the docs (see below)
      --json          result as JSON (path, size, findings, errors)
  dyadox diff [folder] [options]
                      What changed in the diagrams since the target branch: new,
                      removed and changed elements and connections, each diagram
                      before and after as an image (new green, changed yellow, removed red).
                      Writes report.md with images, e.g. for an MR comment.
      --base <ref>    base (default: target branch of the MR, otherwise origin/main)
      --out <folder>  location for report and images (default: .dyadox/diff/)
      --no-images     without images, so without a browser
      --theme dark    images in dark mode
      --allow-scripts run the scripts in the docs (see below)
      --json          result as JSON
  dyadox drift [folder] [options]
                      Which pages refer to code that changed since the target branch
                      without the page being adjusted? References: <code-file>, links to
                      files outside the docs and "covers: src/X/**" in the front matter (patterns
                      relative to the Git root). With <code-file lines="…"> line by line: shifted
                      or changed in content. Exit code 1 only for references to deleted
                      files.
      --base <ref>    base (default: target branch of the MR, otherwise origin/main)
      --all           instead of one base: compare each page with the code as it was when
                      the page was last changed. Also finds what was overlooked in
                      earlier MRs. Needs the full Git history.
      --fix           correct shifted line ranges (lines="…") right away
      --strict        exit code 1 for every finding
      --format <f>    text (default), json, gitlab, sarif, junit
      --output <file>
                      write the report to a file
  dyadox build [folder] [options]
                      Static site of the docs (HTML with navigation, diagrams readable
                      without JavaScript), plus llms.txt and llms-full.txt for AI tools
                      and every page as Markdown. For publishing, e.g. GitLab Pages.
      --out <folder>  location (default: .dyadox/build/); an earlier build there is replaced,
                      a foreign, non-empty folder is left untouched
      --theme dark    in dark mode
      --no-html       only llms.txt, llms-full.txt and Markdown, without a browser
      --allow-scripts run the scripts in the docs (see below)
      --json          result as JSON
  dyadox init [folder]
                      Sets up docs (default: docs/ in the Git root): start page,
                      diagram types, page templates, theme.css, .gitignore, dyadox.yaml,
                      AGENTS.md and CLAUDE.md. Only creates what is missing.
      --templates <names>
                      page templates separated by commas (default: decision; also
                      adr-nygard, besprechung; "none" for none)
  -l, --lang <code>   language of the docs (default: en): start page, templates and AGENTS.md
                      in this language, "lang" in dyadox.yaml
  dyadox new <template> "Title" [options]
                      New page from templates/<template>.md: fills in number, date, title
                      and author and prints the path. Example:
                      dyadox new decision "Pulsar instead of Kafka"
      --folder <folder>
                      target folder other than the template's (relative to the docs)
      --supersedes <page>
                      supersedes this page (path relative to the docs) and sets its status
      --root <folder> docs folder (default: as when opening)
      --json          result as JSON
  dyadox adr import <folder> [--write]
                      Takes over ADRs from adr-tools: status (from "## Status") and date
                      ("Date: …") go into the front matter, "Superseded by …" becomes
                      "supersedes". The text stays. Without --write only shows the changes.
  dyadox docs [folder] [--check | --stdout]
                      Writes the instructions for AI agents to AGENTS.md (rules and all
                      components from components/), in the language of the docs. Own text
                      outside the markers is kept. Creates CLAUDE.md with @AGENTS.md if missing.
      --check         write nothing; exit code 1 if AGENTS.md is outdated (for CI)
      --stdout        only print
  dyadox mcp [folder] [--read-only]
                      MCP server over stdio for AI clients (Claude Desktop, Claude Code,
                      Cursor …): search and read pages, change them in place, check,
                      render diagrams as images, component reference. Writes are checked
                      at once and the findings go back to the AI.
      --read-only     only reading, checking and rendering
  dyadox publish [folder] [options]
                      Checks the docs, packs them and sends them to a Dyadox Hub as the
                      new state of a repo space (in GitLab CI or GitHub Actions). The space
                      comes from dyadox.yml in the folder. Exit code 1 on errors in the
                      check, in dyadox.yml or if the hub rejects the package.
      --hub <url>     address of the hub (or DYADOX_HUB)
      --token <t>     publish token sdp_… of the space (or DYADOX_TOKEN)
      --space <slug>  space, if dyadox.yml does not name it
      --preview <ref> preview space for a merge request, e.g. mr-42
      --edit-url <u>  address to edit a file, with {path}; in GitLab and GitHub automatic
      --dry-run       check and pack only, send nothing
  dyadox convert [folder|file] [--write] [--json] [--to mermaid]
                      Mermaid blocks to Dyadox diagrams (flowchart → flow,
                      sequenceDiagram → sequence, pie and xychart → bars,
                      gantt → gantt, gitGraph → git-graph). Without --write
                      only shows what would change and what is left out.
      --to mermaid    the other way: graph and sequence diagrams as Mermaid blocks
                      on stdout, what is left out on stderr

Options
  -n, --new-window    New window, even if the project is already open
      --no-open       Only print the address, do not open a window
  -h, --help          This help
  -v, --version       Version

Scripts in the docs
  render, diff and build run JavaScript from the docs only if you have allowed it
  for the folder in the app, or with --allow-scripts. Such a script can read every
  text file in the Git repo and send it anywhere. So use the option only for docs
  you trust, and not in a pipeline that runs for merge requests from strangers.

Environment
  DYADOX_PORT       Port of the background process (default {port})
  DYADOX_BROWSER    Browser for the app window (path or command)
`,
  // publish.ts
  publishNeedsHub: 'dyadox publish needs the address of the hub: --hub or DYADOX_HUB.',
  publishNeedsToken: 'dyadox publish needs the publish token of the space: --token or DYADOX_TOKEN.',
  publishNeedsSpace: 'dyadox publish needs the space: "space:" in dyadox.yml or --space.',
  publishNeedsGit: 'dyadox publish needs a Git repository with at least one commit (for commit and branch).',
  publishNeedsFolder: 'dyadox publish sends a whole docs folder, not a single file.',
  publishYmlInvalid: 'dyadox.yml is not valid YAML: {message}',
  publishYmlSpace: 'dyadox.yml names the space {space}, --space names {option}.',
  publishYmlField: 'dyadox.yml: {field} is a single value.',
  publishYmlVisibility: 'dyadox.yml: visibility is internal or restricted, not {value}.',
  publishYmlAi: 'dyadox.yml: ai is true or false, not {value}.',
  publishYmlRole: 'dyadox.yml: access allows read, comment and edit, not {role}.',
  publishYmlGroups: 'dyadox.yml: {role} lists group names, e.g. [team-a].',
  publishYmlUnknown: 'dyadox.yml: the field {field} is not known and is ignored.',
  publishYmlDetailSingle: 'dyadox.yml: {field} is a single value; the hub leaves it out.',
  publishYmlDetailValue: 'dyadox.yml: {field} is one of {allowed}, not {value}; the hub leaves it out.',
  publishYmlDetailText: 'dyadox.yml: {field} has at most {max} characters on one line; the hub leaves it out.',
  publishYmlContact: 'dyadox.yml: contact is an https address or an e-mail address; the hub leaves it out.',
  publishYmlLinks: 'dyadox.yml: links is a list of entries with title and url; the hub leaves it out.',
  publishYmlLink: 'dyadox.yml: link {index} needs a title and as url an http(s) address or a path in the docs folder; the hub leaves it out.',
  publishYmlLinksMax: 'dyadox.yml: links has at most {max} entries; the hub leaves out the rest.',
  publishCheckFailed: '✖ The check found errors, nothing was sent:',
  publishChecked: '✔ Check without errors',
  publishSkipped: '⚠ Not in the package (type not allowed or a link): {files}',
  publishEmpty: '✖ The folder has no files to publish.',
  publishBuilt: '✔ Package with {files} files, {size} built (--dry-run, nothing sent) for {space}',
  publishSent: '✔ Package with {files} files, {size} sent',
  publishPublished: '✔ {space} published: {added} new, {changed} changed, {removed} removed',
  publishUnchanged: '✔ {space} unchanged: the hub has this state already',
  publishRejected: '✖ The hub rejected the package:',
  publishFailed: '✖ The hub answered {status}: {title}',
  publishUnreachable: '✖ The hub cannot be reached: {message}',
  // cli.ts
  notAFolder: 'Not a folder: {path}',
  portTaken: 'Port {port} is used by another program. Choose another port: DYADOX_PORT=5181 dyadox',
  portTakenShort: 'Port {port} is used by another program.',
  frontendMissing: 'Frontend missing in {dir}. Build it first: npm run build',
  daemonNoStart: 'The background process does not start. Log: {log}',
  daemonStarted: 'Dyadox {version} running on {url} (pid {pid})',
  httpError: 'Error {status}',
  launchFailed: 'could not start {cmd}',
  unknownOption: 'Unknown option {option}. Help: dyadox --help',
  mcpStarted: 'Dyadox MCP server for {path} (stdio)',
  checkMermaidConvertible: 'Mermaid block – the docs have <{tag}> for this. Convert it with `{command}` (or the button in the app); then it follows the theme and the checks',
  checkMermaidUseType: 'Mermaid block ({type}) – the docs have <{tag}> for this. Write the diagram in its shorthand (see AGENTS.md)',
  checkMermaidNoType: 'Mermaid block ({type}) – Dyadox has no diagram type for this, so it is shown as a code block',
  elementName: '"{name}" is written "{other}" in {at}. If it is the same element, write it the same way everywhere',
  elementKind: '"{name}" has the kind {kind} here, but {other} in {at}',
  elementTeam: '"{name}" belongs to {teams} here, but to {other} in {at}',
  elementNoKind: 'none',
  elementDescription: '"{name}" is described differently in {at}: "{other}". Describe it once and name it elsewhere without a description',
  convertNone: 'No Mermaid blocks found.',
  convertDone: '{type} → <{tag}> converted',
  convertWould: '{type} → <{tag}>',
  convertMissingType: '{type} → <{tag}> not possible: the docs have no diagram type <{tag}> (dyadox init adds it)',
  convertUnsupported: '{type}: no converter yet – write it as <{tag}>',
  convertUnknown: '{type}: no matching Dyadox type, stays a code block',
  convertDroppedStyling: 'styling left out (line {lines})',
  convertDroppedClick: 'click actions left out (line {lines})',
  convertDroppedShape: 'shape shown as a box (line {lines})',
  convertDroppedArrowhead: 'line ends shown as arrows (line {lines})',
  convertDroppedSubgraphEdge: 'connection to a subgraph left out (line {lines})',
  convertDroppedAxis: 'axis title and range left out (line {lines})',
  convertDroppedSeries: 'further data series left out (line {lines})',
  convertDroppedTitle: 'title left out (line {lines})',
  convertDroppedTime: 'times rounded to whole days (line {lines})',
  convertDroppedUnparsed: 'not understood, left out (line {lines})',
  convertDroppedKind: 'kinds left out (line {lines})',
  convertDroppedDescription: 'descriptions left out (line {lines})',
  convertDroppedLink: 'links left out (line {lines})',
  convertTarget: 'dyadox convert --to knows only "mermaid", not "{to}".',
  exportNone: 'No diagrams found.',
  exportDone: '<{tag}> → Mermaid',
  exportUnsupported: '<{tag}>: no export to Mermaid',
  convertSummaryWritten: { one: '1 block converted, files changed: {files}', other: '{n} blocks converted, files changed: {files}' },
  convertSummaryDry: { one: '1 block can be converted. Write with --write.', other: '{n} blocks can be converted. Write with --write.' },
  convertSummaryNothing: 'Nothing to convert.',
  needsValue: '--{name} needs a value. Help: dyadox --help',
  notRunning: 'Dyadox is not running.',
  stopped: 'Dyadox stopped.',
  statusRunning: 'Dyadox {version} is running on {url} (pid {pid}).',
  oneFolder: 'Please give only one folder.',
  oneFolderOrFile: 'Please give only one folder or file.',
  notFound: 'Not found: {path}',
  handbookMissing: 'Handbook missing in {dir}',
  handbookCreated: 'Handbook created: {path}',
  /** Default folder name in the home directory for `dyadox handbook` */
  handbookFolder: 'Dyadox-Handbook',
  alreadyOpen: '{path} is already open. New window: dyadox -n',
  formatValues: '--format accepts {formats}.',
  themeValues: '--theme accepts light and dark.',
  numberRange: '--{name} must be a number between {min} and {max}.',
  baseNeedsChanged: '--base only works together with --changed.',
  changedNeedsFolder: '--changed checks a whole folder, not a single file.',
  fixedSuperseded: 'fixed: {file} – status set to “superseded”',
  changedSince: 'Changed since {ref} ({commit})',
  docsCheckOrStdout: 'Please use either --check or --stdout.',
  docsNeedsFolder: 'dyadox docs expects a docs folder, not a file.',
  docsBrokenTypes: {
    one: 'Note: 1 diagram type in components/ has errors and is missing from the reference. Details: dyadox check',
    other: 'Note: {n} diagram types in components/ have errors and are missing from the reference. Details: dyadox check',
  },
  docsStale: '{file} is outdated or missing – run “dyadox docs” and commit the result.',
  docsCurrent: '{file} is up to date.',
  docsCreated: { one: '{file} created (1 component).', other: '{file} created ({n} components).' },
  docsUpdated: { one: '{file} updated (1 component).', other: '{file} updated ({n} components).' },
  docsWasCurrent: '{file} was already up to date.',
  docsClaudeCreated: '{file} created (refers to AGENTS.md).',
  docsClaudeMissingRef: 'Note: {file} does not refer to AGENTS.md – add “@AGENTS.md” so that Claude Code loads the instructions.',
  initBadLang: 'Unknown language code: {lang}. Example: --lang de',
  initIsFile: '{path} is a file.',
  initHeader: 'Dyadox in {path}:',
  initCreated: 'created',
  initKept: 'exists',
  initOpen: 'Open: {command}',
  initCheck: 'Check: {command}',
  renderOneFile: 'Please give exactly one file, e.g. dyadox render Returns.md',
  renderNeedsFile: 'dyadox render expects a file (.md or .viz), not a folder.',
  renderFileTypes: 'dyadox render draws .md and .viz files.',
  driftNeedsFolder: 'dyadox drift compares a whole docs folder, not a single file.',
  driftNoGit: 'dyadox drift compares with a Git state, but {path} is not in a Git repo.',
  diffNeedsFolder: 'dyadox diff compares a whole docs folder, not a single file.',
  diffNoGit: 'dyadox diff compares with a Git state, but {path} is not in a Git repo.',
  buildNeedsFolder: 'dyadox build builds a whole docs folder, not a single file.',
  newUsage: 'Please give a template and a title, e.g. dyadox new decision "Pulsar instead of Kafka"',
  newSuperseded: 'Status of {file} set to “superseded”.',
  adrUsage: 'Usage: dyadox adr import <folder> [--write]',
  adrOutside: '{path} is not inside the docs {root}.',

  // init.ts
  initTemplateMissing: 'Template not found: {names}. Available: {available}',
  initAgentsUpdated: 'AGENTS.md (updated)',
  initStartPage: `# {name}

Start page of the docs. Every page \`X.md\` may have a folder \`X/\` of the same name for subpages and diagrams.

<c4-context>
  User [person]: works with the system
  User -> {name}: uses
  {name} -> Neighbor system [extern]: queries data
</c4-context>
`,
  initTheme: `/* Company look of these docs. Overrides the defaults of Dyadox.
   All diagrams only use these variables, so a change takes effect everywhere. */
:root {
  /* --doc-hue: 270;              tint of the grays (OKLCH hue); the grays are computed from it */
  /* --doc-primary: #485dcd;      main color: links, highlights, own system */
  /* --doc-contrast: 0;           1 = high contrast */
  /* --doc-system: #0e7c86;       systems in architecture diagrams */
  /* --doc-person: #485dcd;       people (default: like --doc-primary) */
  /* --doc-font: "Barlow", system-ui, sans-serif; */
  /* --doc-radius: 12px; */
}

@media (prefers-color-scheme: dark) {
  :root {
    /* --doc-primary: #8192ee; */
  }
}
`,

  // agentDocs.ts (written in the document language)
  agentsBegin: '<!-- dyadox:begin – generated by `dyadox docs`, do not edit by hand -->',
  agentsHeader: `# Docs with Dyadox

This folder is Dyadox documentation: Markdown with embedded diagrams that follow a shared theme.
`,
  agentsTeam: `
## The team's own notes

(This part is kept on every \`dyadox docs\`.)
`,
  agentsRules: `## Rules

- Every page \`X.md\` may have a folder \`X/\`. Larger diagrams live there as \`.viz\` and are embedded with \`![Title](X/name.viz)\`. A \`.viz\` file has the same syntax as a page.
- Components are HTML tags, their content is a shorthand (see below). Markdown, components and your own HTML can be mixed.
- No Mermaid, PlantUML or other diagram languages: use the diagram types below. They follow the theme and are checked. Existing Mermaid blocks: \`dyadox convert <file> --write\`.
- Content instead of presentation: no colors, no inline styles. The look comes from the theme and the components. In your own CSS only use theme variables like \`var(--doc-primary)\`.
- Paragraphs and list items stay on exactly one line, without hard line breaks. The editor wraps at the edge.
- Same name in a diagram = same element. If a name should appear several times as separate elements: \`id = Name [tags]: Description\` and connect with \`$id\`.
- Do not copy code, embed it: \`<code-file src="../src/X.cs" lines="40-72"></code-file>\`.
- After every change run \`dyadox check <file> --json\` and fix all errors. Errors name the file, the line and often a suggestion.
- Look at diagrams as PNG with \`dyadox render <file>\` (or \`--block n\` for the n-th diagram of a page) and fix reported overlaps and clipped texts.
- Create new diagram types as \`components/<name>.plugin.yaml\` (template: an existing type), then run \`dyadox docs\` so that this file stays up to date.`,
  agentsAttributes: 'Attributes: {list}',
  agentsTemplatesHeading: '## Templates',
  agentsTemplatesIntro: 'Create pages of these kinds with `dyadox new <template> "Title"`, do not copy them by hand: the command fills in number, date and skeleton and prints the path of the new page (`--folder` for another folder).',
  agentsPagesFrom: 'pages from `{name}`',
  agentsDefaultStatus: 'proposed',
  agentsStatusHeading: '### Pages with a status (e.g. decisions)',
  agentsStatusRead: '- Before changing architecture or processes, read and follow the existing pages in {where}.',
  agentsStatusSupersede: '- Do not change the content of an accepted decision. Instead create a new one that supersedes it with `supersedes: [0003-….md]` in the front matter; `dyadox check --fix` then sets the status of the old page.',
  agentsStatusNew: '- Create new pages with `status: {status}`. Acceptance happens in the review, not by the agent.',
  agentsStatusCovers: '- Set `covers:` in the front matter to the affected code (patterns relative to the Git root). Then `dyadox drift` reports when this code changes.',
  agentsSharedHeading: '### For all diagrams with boxes and arrows',
  agentsSharedExtra: '- `id = Name [tags]: Text` and `$id`: the same name as a separate element\n- Attributes `direction` (tb | lr) and `layout` (layered | tree | radial)',
  agentsComponentsHeading: '## Components',

  // check.ts, report.ts
  checkError: 'Error',
  checkWarning: 'Warning',
  checkErrors: { one: '1 error', other: '{n} errors' },
  checkWarnings: { one: '1 warning', other: '{n} warnings' },
  checkInfo: 'Note',
  checkInfos: { one: '1 note', other: '{n} notes' },
  componentBroken: '<{tag}> cannot be drawn: its description {file} has an error (see there)',
  typeMissing: 'Type <{tag}> is missing in components/ (deleted?). Restore it with `{command}` or via "+ Diagram type → Use example"',
  checkTypeUpdate: 'Version {to} of <{name}> is available, this copy is the unchanged version {from}. Update with `{command}`',
  checkTypeUpdateChanged: 'Version {to} of <{name}> is available, and this copy was changed. Merge with `{command}` or keep your version with `{keep}`',
  checkTypeRetired: '<{name}> is no longer maintained by Dyadox. The copy keeps working but gets no more updates',
  checkTypeRetiredBy: '<{name}> is no longer maintained by Dyadox, its successor is <{successor}>. The copy keeps working but gets no more updates',
  typesMergeOrTheirs: '--merge and --theirs exclude each other',
  typesNotInCatalog: 'There is no type “{name}” in the catalog. Known: {names}',
  typesNeedsName: 'Name at least one type',
  typesAddExists: '<{name}> is already in the docs.',
  typesAdded: 'Added <{name}>: {file}',
  typesKept: 'Kept your version of <{name}>, version {version} counts as seen: {file}',
  typesNothingToDo: 'Nothing to do.',
  typesConflicts: { one: '<{name}>: 1 conflict, marked in {file}. Resolve it, then run `dyadox types keep {name}` (or take the new version with --theirs)', other: '<{name}>: {n} conflicts, marked in {file}. Resolve them, then run `dyadox types keep {name}` (or take the new version with --theirs)' },
  typesSkippedMarkers: '<{name}> skipped: {file} still has conflict markers from an earlier merge. Resolve them and run `dyadox types keep {name}`, or take the new version with --theirs',
  typesUpdated: { one: '<{name}> updated from version {from} to {to}: {file} (1 usage checked)', other: '<{name}> updated from version {from} to {to}: {file} ({n} usages checked)' },
  typesSkippedChanged: '<{name}> skipped: changed in {file}. Merge with --merge, take the new version with --theirs, or keep yours with `dyadox types keep {name}`',
  typesSkippedSpec: '<{name}> not updated: the new version does not load ({error})',
  typesSkippedBreaks: { one: '<{name}> not updated: 1 usage would get errors (--force updates anyway):', other: '<{name}> not updated: {n} usages would get errors (--force updates anyway):' },
  typeState_current: 'current',
  typeState_outdated: 'update available',
  typeState_diverged: 'update available, changed here',
  typeState_customized: 'changed here',
  typeState_retired: 'no longer maintained',
  typeState_clash: 'own type with a catalog name',
  typeState_new: 'new',
  typeState_available: 'available',
  typesAvailable: 'Also in the catalog: {names}. Add with `dyadox types add <name>`',
  typesUpdatesHint: { one: '1 update. `dyadox types update` updates unchanged copies; changed ones need --merge, --theirs or `dyadox types keep`.', other: '{n} updates. `dyadox types update` updates unchanged copies; changed ones need --merge, --theirs or `dyadox types keep`.' },
  typesAllCurrent: 'All types from the catalog are current.',
  checkFiles: { one: '1 file', other: '{n} files' },
  checkSummary: '{counts} in {files}',
  checkNoErrors: 'No errors in {files}',
  checkSuggestion: ' – did you mean {suggestion}?',
  checkFormatInvalid: '“format: {value}” is not a format version – a whole number, currently {version}, or leave the line out',
  checkFormatNewer: 'The file requires format {required}, this Dyadox version knows format {version} – update Dyadox',
  checkAgentsStale: 'AGENTS.md no longer matches the diagram types in components/ or the templates in templates/ – run “dyadox docs”',
  junitFiles: { one: '1 file', other: '{n} files' },

  // changed.ts
  baseMissing: 'Base “{base}” does not exist. In CI maybe run “git fetch origin {branch}” first.',
  baseNotFound: 'No base found (origin/main, main …). Give it with --base <ref>.',
  changedNeedsGit: '--changed needs a Git repo.',

  // checkComponents.ts
  codeFileDescription: 'Embeds a source file or a range of lines from it, always in its current state. Path relative to the page, may go up to the Git root.',
  componentNameTaken: 'The name “{name}” is already used in {file} – names apply across all folders',
  componentNameFixed: '“{name}” is a fixed part of the format and cannot be replaced',
  fixedColor: 'fixed color {color} in the CSS – use a theme variable like var(--doc-primary) or var(--doc-danger) instead, otherwise the type does not match the company theme and dark mode. Darken with color-mix(in srgb, var(--doc-primary) 60%, #000)',
  unknownComponent: '<{tag}> is no known component and no HTML tag – the browser will then not show the content as a diagram. {known}. If it is not a tag, put it in backticks',
  unknownComponentKnown: 'Known: {names}',
  unknownComponentNone: 'No type is defined in components/ yet',
  unclosedComponent: '<{tag}> is not closed – “</{tag}>” is missing',
  unknownAttribute: '<{tag}> does not know the attribute “{name}”. {options}',
  attributeOptions: 'Possible: {values}',
  noAttributes: 'This type has no attributes',
  attributeValue: '“{name}” of <{tag}> is “{value}”. Possible: {values}',
  attributeNotNumber: '“{name}” of <{tag}> should be a number, but is “{value}”',

  // checkPages.ts
  coversMissing: 'Names {n} code files only as text (first {file}), so dyadox drift cannot report when this code changes. If the page describes them, add "covers:" to the front matter; if it only mentions them, "covers: []"',
  frontmatterYaml: 'Front matter is not valid YAML: {error}',
  pageWidthUnknown: 'Unknown page width "{value}": use readable, wide or full',
  templateWithoutKey: 'Page in templates/ without “template:” in the front matter – it does not appear as a template. Pages of the docs do not belong in templates/',
  supersedesStatus: 'Superseded by {pages}, but the status is “{status}” (dyadox check --fix sets it)',
  supersedesNoStatus: 'Superseded by {pages}, but the status is not set (dyadox check --fix sets it)',
  templatePlaceholder: 'Placeholder {placeholder} from a template is not filled in',
  pageListColumn: 'Column “{column}” is in the front matter of none of the {n} pages – it stays empty',
  numberDuplicate: 'Number {number} exists several times in {folder} ({pages}) – rename the page',
  numberDuplicateRoot: 'Number {number} exists several times in the root ({pages}) – rename the page',

  // drift.ts
  driftNeedsGit: 'dyadox drift needs a Git repo.',
  driftDeleted: '{file} was deleted or renamed {when}, {page} still refers to it',
  driftMoved: '{file} was renamed or moved to {now} {when}',
  driftLinesShifted: 'Lines {lines} in {file} have shifted, the same code is now at {now}',
  driftCodeChanged: 'The embedded code ({file}, lines {lines}) changed {when}, the page did not. Check the text next to it',
  driftIsNew: 'is new',
  driftHasChanged: 'has changed',
  driftCovered: 'falls under “covers: {pattern}”',
  driftLinked: 'is linked',
  driftEmbedded: 'is embedded',
  driftStillValid: 'does the decision still apply (status “{status}”)? Otherwise create a new one that supersedes it with “supersedes”',
  driftNotAdjusted: 'the page was not adjusted {when}',
  driftInMr: 'in the MR',
  driftSince: 'since {date}',
  driftPageSince: 'last changed {date}, {commit}',
  driftCoveredMany: '{n} files under “covers: {pattern}” are new or have changed ({files}), {todo}',
  driftAllOrBase: '--all and --base exclude each other: with --all every page is compared with its own last change.',
  driftShallow: 'dyadox drift --all needs the full Git history, but this is a shallow clone. In GitLab CI set GIT_DEPTH: 0, in GitHub Actions fetch-depth: 0.',
  driftSummaryAll: { one: 'Check 1 place (compared with the last change of each page).', other: 'Check {n} places (compared with the last change of each page).' },
  driftAllGoodAll: 'All good: no page refers to code that changed after the page.',
  driftWithRefs: '{n} of {pages} pages and visualizations refer to code. The others are not compared.',
  driftFile: '{file} {what} and {why}, {todo}',
  driftLabelError: 'Error',
  driftLabelCheck: 'check',
  driftFixed: 'References corrected in: {pages}',
  driftAdjusted: 'Adjusted in the MR as well: {pages}',
  driftSummary: { one: 'Check 1 place (compared with {base}).', other: 'Check {n} places (compared with {base}).' },
  driftAllGood: 'All good: no page refers to code that changed since {base} without being adjusted.',

  // newPage.ts
  newTemplateMissing: 'Template “{name}” does not exist. Available: {available}',
  newNoTemplates: 'These docs have no templates (templates/). Create them with: dyadox init',
  newTemplateError: 'Error in {file}: {error}',
  newTitleMissing: 'Please give a title, e.g. dyadox new decision "Pulsar instead of Kafka"',
  newSupersedesMissing: '--supersedes: page {page} does not exist.',
  adrNothing: 'Nothing to take over: all ADRs already have a status and date in the front matter.',
  adrNoFrontmatter: '(no front matter)',
  adrWritten: { one: '1 page changed. The text of the ADRs is unchanged, only the front matter was added.', other: '{n} pages changed. The text of the ADRs is unchanged, only the front matter was added.' },
  adrPreview: { one: '1 page would be changed. Write with --write.', other: '{n} pages would be changed. Write with --write.' },

  // diff.ts
  diffNeedsGit: 'dyadox diff needs a Git repo.',
  diffAllImages: 'all images: {error}',
  diffBefore: 'before',
  diffAfter: 'after',
  diffBeforeTitle: 'Before',
  diffAfterTitle: 'After',
  diffStatusAdded: 'new',
  diffStatusRemoved: 'removed',
  diffStatusChanged: 'changed',
  diffQuote: '“{text}”',
  diffNodesAdded: 'New elements',
  diffNodesRemoved: 'Removed elements',
  diffNodesChanged: 'Changed elements',
  diffNodesMoved: 'Moved',
  diffEdgesAdded: 'New connections',
  diffEdgesRemoved: 'Removed connections',
  diffEdgesChanged: 'Changed connections',
  diffGroupsAdded: 'New groups',
  diffGroupsRemoved: 'Removed groups',
  diffAttributes: 'Attributes',
  diffLinesAdded: 'New lines',
  diffLinesRemoved: 'Removed lines',
  diffMore: ' and {n} more',
  diffTitle: 'Diagram changes',
  diffComparedWith: 'Compared with `{base}` ({commit}).',
  diffNoDiagramChanges: { one: '1 file changed, nothing changed in the diagrams.', other: '{n} files changed, nothing changed in the diagrams.' },
  diffNoDocChanges: 'No changes in the docs.',
  diffSummary: {
    one: '1 diagram: {added} new, {changed} changed, {removed} removed. In the images: green new, yellow changed or moved, red removed.',
    other: '{n} diagrams: {added} new, {changed} changed, {removed} removed. In the images: green new, yellow changed or moved, red removed.',
  },
  diffLine: 'Line {line}.',
  diffLineId: 'Line {line}, id `{id}`.',
  diffOnlySpelling: 'Only the notation changed (order, spaces, comments).',
  diffNotDrawnTitle: 'Not drawn',
  diffNone: 'No diagram changes since {base}.',
  diffNotDrawn: 'not drawn: {item}',
  diffReport: 'Report: {file}',

  // build.ts (texts of the static site follow the document language)
  buildEmbeddedFrom: 'embedded from {file}',
  buildEmbeddedEnd: 'end of {file}',
  buildSiteTitle: 'Documentation',
  buildLlmsIntro: 'Every page is available as Markdown (links below) and as HTML (same name with .html). Diagrams are written in shorthand inside the component tags; llms-full.txt contains all pages in one file.',
  buildPages: 'Pages',
  buildCopyMarkdown: 'Copy as Markdown',
  buildMarkdownCopied: 'Copied',
  buildPageComment: 'Page: {file}',
  buildOutContainsDocs: 'The output folder {out} contains the docs themselves.',
  buildOutNotEmpty: '{out} is not empty and was not created by dyadox build – please give an empty or new folder.',
  buildMarker: 'Created by dyadox build; replaced on the next build.',
  buildBrokenRef: 'Broken reference: {ref}',
  buildFileMissing: 'File missing: {file}',
  buildSummary: '{pages} as HTML, {files}, llms.txt, llms-full.txt',
  buildHtmlPages: { one: '1 page', other: '{n} pages' },
  buildFiles: { one: '1 file', other: '{n} files' },

  // render.ts, cdp.ts
  renderFrontendMissing: 'The frontend is missing in {dir} – run “npm run build” first.',
  renderNoBrowser: 'No Chromium browser found (Chrome, Edge, Chromium, Brave, Vivaldi). Install one or give its path in DYADOX_RENDER_BROWSER. Alternative: “npx playwright install chromium-headless-shell”.',
  renderModeNoStart: 'Render mode does not start (page: {state}, {path})',
  renderOverlap: 'overlap',
  renderClipped: 'clipped',
  renderTooWide: 'too wide',
  renderContrast: 'contrast',
  renderBlocks: { one: '1 diagram', other: '{n} diagrams' },
  renderBlock: 'Block {n}',
  renderPending: 'not finished drawing: {block}',
  renderBroken: 'image does not load: {src}',
  renderNoFindings: 'no findings',
  scriptsBlocked: 'Scripts did not run in {files}, so parts they draw are missing. If you trust these docs, use --allow-scripts or allow scripts for the folder in the app.',
  browserExited: 'The browser quit unexpectedly.',
  browserNoStart: 'The browser could not be started ({exe}): {error}',
  browserNoAnswer: 'The browser does not answer over the DevTools pipe ({exe}). {error}',
  browserClosed: 'The browser has already quit.',
  browserTimeout: '{method}: no answer after {seconds} s',

  // daemon.ts, render.ts, docsApi.ts, prefsApi.ts, prefs.ts, aiApi.ts
  loginHint: 'This window is not logged in. Open Dyadox from the console in the project folder:',
  serverNotFound: 'Not found',
  serverReadOnly: 'Read only',
  serverUnknownCall: 'Unknown request',
  serverUnknownHost: 'Unknown host',
  serverForeignOrigin: 'Foreign origin',
  serverForm: 'Changes only come from the app, not from a form in the docs.',
  serverNotLoggedIn: 'Not logged in',
  serverOpenFromConsole: 'Not logged in. Please open Dyadox from the console (dyadox).',
  serverUnknownProject: 'Unknown project: {id}',
  invalidJson: '{file} is not valid JSON: {error}',
  prefsNotObject: '{file} must contain a JSON object',
  prefsUnknownKind: 'Unknown kind: {kind}',
  expectedJsonObject: 'A JSON object is expected',
  expectedList: 'A list is expected',
  methodNotAllowed: 'Method not allowed',
  pathMissing: 'Path missing',
  fileTooLarge: 'File is too large (at most {mb} MB)',
  aiOnlyHttp: 'Only http:// or https:// is allowed.',
  aiNotConnected: 'No AI connected. Enter an address in the settings of the assistant.',
  aiNoModel: 'No model set.',
  aiRefused: 'AI not reachable (connection refused). Is the service running at the address entered?',

  // storage/
  storageOutsideSpace: 'Path outside the space: {path}',
  storageNotFound: '{path} not found',
  storageDeleteSpace: 'The space itself cannot be deleted',
  storageExists: '{path} already exists',
  storageOutsideRepo: 'Path outside the repo: {path}',
  storageNotAFile: '{path} is not a file',
  storageTooLarge: '{path} is too large to embed (over 2 MB)',
} satisfies Messages;

export const de: Translation<typeof en> = {
  help: `Dyadox {version}

  dyadox [ordner]   Doku öffnen. Ohne Ordner: docs/ im Git-Root, sonst der aktuelle Ordner.
  dyadox handbook [ordner]
                      Handbuch-Wiki mit allen Funktionen in der UI-Sprache anlegen und öffnen
                      (Standard: ~/Dyadox-Handbuch; vorhandenes wird nur geöffnet)
  dyadox stop       Hintergrundprozess beenden
  dyadox status     Zeigt, ob der Hintergrundprozess läuft
  dyadox check [ordner|datei] [optionen]
                      Prüft ohne Browser (für CI und KI-Agenten): Links und Anker,
                      Komponenten und ihre Attribute, Kurzschreibweise der Diagramme,
                      Beschreibungsdateien in components/. Warnt vor festen Farben
                      und Zeilenumbrüchen mitten im Satz.
                      Rückgabewert 1 nur bei Fehlern, nicht bei Warnungen.
      --format <f>    text (Standard), json, gitlab (Code Quality), sarif, junit
      --json          wie --format json
      --changed       nur, was sich seit --base geändert hat, und Seiten, die darauf verweisen
      --base <ref>    Vergleichsstand für --changed (Standard: Ziel-Branch des MR, sonst origin/main)
      --output <datei>
                      Bericht in eine Datei schreiben; eine kurze Zusammenfassung kommt trotzdem
      --if-doc        bei einer Datei außerhalb einer Dyadox-Doku nichts melden (für Hooks)
      --fix           vorher beheben, was eindeutig ist: Status abgelöster Seiten
                      („supersedes“ in einer anderen Seite) auf „abgelöst“ setzen
  dyadox types [status] [ordner] [--json]
                      Zustand der Diagrammtypen, die von Dyadox stammen: aktuell, Update
                      verfügbar, von euch geändert, neu in dieser Version, nicht mehr gepflegt.
  dyadox types update [name…] [optionen]
                      Bringt unveränderte Kopien auf die neueste Fassung. Prüft vorher alle
                      Verwendungen und bricht ab, wenn eine Fehler bekäme.
      --merge         auch geänderte Kopien: Drei-Wege-Zusammenführung, Konflikte stehen markiert in der Datei
      --theirs        auch geänderte Kopien: neue Fassung nehmen, eigene Änderungen verwerfen
      --force         auch aktualisieren, wenn Verwendungen Fehler bekämen
      --dir <ordner>  Doku-Ordner (Standard wie bei dyadox check)
  dyadox types keep <name…>
                      Eigene Fassung eines geänderten Typs behalten; das Update gilt als gesehen
  dyadox types add <name…>
                      Typ aus dem Katalog übernehmen (neu oder früher gelöscht)
  dyadox render <datei> [optionen]
                      Zeichnet eine Seite oder .viz-Datei als PNG (wie in der App) und meldet
                      Überlappungen, abgeschnittenen Text, zu breite Darstellungen und wenig
                      Kontrast. Ablage: .dyadox/render/. Braucht Chrome, Edge oder Chromium.
      --block <n>     nur die n-te Darstellung der Seite
      --theme dark    im Dunkelmodus
      --width <px>    Seitenbreite (Standard 900)
      --scale <n>     Pixeldichte (Standard 1, für scharfe Bilder 2)
      --out <datei>   Bild woanders ablegen
      --allow-scripts Skripte in der Doku ausführen (siehe unten)
      --json          Ergebnis als JSON (Pfad, Größe, Befunde, Fehler)
  dyadox diff [ordner] [optionen]
                      Was sich an den Diagrammen seit dem Ziel-Branch geändert hat: neue,
                      entfernte und geänderte Elemente und Verbindungen, jedes Diagramm
                      vorher und nachher als Bild (neu grün, geändert gelb, entfernt rot).
                      Schreibt report.md mit Bildern, z. B. für einen MR-Kommentar.
      --base <ref>    Vergleichsstand (Standard: Ziel-Branch des MR, sonst origin/main)
      --out <ordner>  Ablage für Bericht und Bilder (Standard: .dyadox/diff/)
      --no-images     ohne Bilder, also ohne Browser
      --theme dark    Bilder im Dunkelmodus
      --allow-scripts Skripte in der Doku ausführen (siehe unten)
      --json          Ergebnis als JSON
  dyadox drift [ordner] [optionen]
                      Welche Seiten verweisen auf Code, der sich seit dem Ziel-Branch geändert
                      hat, ohne dass die Seite angepasst wurde? Verweise: <code-file>, Links auf
                      Dateien außerhalb der Doku und „covers: src/X/**“ im Seitenkopf (Muster
                      relativ zum Git-Root). Bei <code-file lines="…"> zeilengenau: verrutscht
                      oder inhaltlich geändert. Rückgabewert 1 nur bei Verweisen auf gelöschte
                      Dateien.
      --base <ref>    Vergleichsstand (Standard: Ziel-Branch des MR, sonst origin/main)
      --all           statt eines Vergleichsstands: jede Seite mit dem Code vergleichen, wie
                      er bei der letzten Änderung der Seite war. Findet auch, was in
                      früheren MRs übersehen wurde. Braucht die volle Git-Historie.
      --fix           verrutschte Zeilenbereiche (lines="…") gleich korrigieren
      --strict        Rückgabewert 1 bei jeder Fundstelle
      --format <f>    text (Standard), json, gitlab, sarif, junit
      --output <datei>
                      Bericht in eine Datei schreiben
  dyadox build [ordner] [optionen]
                      Statische Seite der Doku (HTML mit Navigation, Diagramme ohne
                      JavaScript lesbar), dazu llms.txt und llms-full.txt für KI-Werkzeuge
                      und jede Seite als Markdown. Zum Veröffentlichen, z. B. GitLab Pages.
      --out <ordner>  Ablage (Standard: .dyadox/build/); ein früherer Build dort wird ersetzt,
                      ein fremder, nicht leerer Ordner nicht angefasst
      --theme dark    im Dunkelmodus
      --no-html       nur llms.txt, llms-full.txt und Markdown, ohne Browser
      --allow-scripts Skripte in der Doku ausführen (siehe unten)
      --json          Ergebnis als JSON
  dyadox init [ordner]
                      Richtet eine Doku ein (Standard: docs/ im Git-Root): Startseite,
                      Diagrammtypen, Seitenvorlagen, theme.css, .gitignore, dyadox.yaml,
                      AGENTS.md und CLAUDE.md. Legt nur an, was fehlt.
      --templates <namen>
                      Seitenvorlagen mit Komma (Standard: entscheidung; auch
                      adr-nygard, besprechung; „keine“ für keine)
  -l, --lang <code>   Sprache der Doku (Standard: en): Startseite, Vorlagen und AGENTS.md
                      in dieser Sprache, „lang“ in dyadox.yaml
  dyadox new <vorlage> "Titel" [optionen]
                      Neue Seite aus templates/<vorlage>.md: füllt Nummer, Datum, Titel
                      und Autor aus und gibt den Pfad aus. Beispiel:
                      dyadox new entscheidung "Pulsar statt Kafka"
      --folder <ordner>
                      anderer Zielordner als der der Vorlage (relativ zur Doku)
      --supersedes <seite>
                      löst diese Seite ab (Pfad relativ zur Doku) und setzt ihren Status
      --root <ordner> Doku-Ordner (Standard: wie beim Öffnen)
      --json          Ergebnis als JSON
  dyadox adr import <ordner> [--write]
                      Übernimmt ADRs von adr-tools: Status (aus „## Status“) und Datum
                      („Date: …“) kommen in den Seitenkopf, „Superseded by …“ wird zu
                      „supersedes“. Der Text bleibt. Ohne --write nur anzeigen.
  dyadox docs [ordner] [--check | --stdout]
                      Schreibt die Anleitung für KI-Agenten in AGENTS.md (Regeln und alle
                      Komponenten aus components/). Eigener Text außerhalb der Markierungen
                      bleibt erhalten. Legt CLAUDE.md mit @AGENTS.md an, falls sie fehlt.
      --check         nichts schreiben; Rückgabewert 1, wenn AGENTS.md veraltet ist (für CI)
      --stdout        nur ausgeben
  dyadox mcp [ordner] [--read-only]
                      MCP-Server über stdio für KI-Clients (Claude Desktop, Claude Code,
                      Cursor …): Seiten suchen und lesen, gezielt ändern, prüfen,
                      Diagramme als Bild rendern, Komponenten-Referenz. Änderungen werden
                      sofort geprüft, die Befunde gehen an die KI zurück.
      --read-only     nur lesen, prüfen und rendern
  dyadox publish [ordner] [optionen]
                      Prüft die Doku, packt sie und schickt sie an einen Dyadox Hub als
                      neuen Stand eines Repo-Space (in GitLab CI oder GitHub Actions). Der
                      Space steht in dyadox.yml im Ordner. Code 1 bei Fehlern in der
                      Prüfung, in dyadox.yml oder wenn der Hub das Paket ablehnt.
      --hub <url>     Adresse des Hubs (oder DYADOX_HUB)
      --token <t>     Veröffentlichungs-Token sdp_… des Space (oder DYADOX_TOKEN)
      --space <slug>  Space, falls dyadox.yml ihn nicht nennt
      --preview <ref> Vorschau-Space für einen Merge Request, z. B. mr-42
      --edit-url <u>  Adresse zum Bearbeiten einer Datei, mit {path}; in GitLab und GitHub automatisch
      --dry-run       nur prüfen und packen, nichts schicken
  dyadox convert [ordner|datei] [--write] [--json] [--to mermaid]
                      Mermaid-Blöcke in Dyadox-Diagramme umwandeln (flowchart → flow,
                      sequenceDiagram → sequence, pie und xychart → bars,
                      gantt → gantt, gitGraph → git-graph).
                      Ohne --write nur anzeigen, was sich ändert und was wegfällt.
      --to mermaid    umgekehrt: Graph- und Sequenzdiagramme als Mermaid-Blöcke
                      auf stdout, was wegfällt auf stderr

Optionen
  -n, --new-window    Neues Fenster, auch wenn das Projekt schon offen ist
      --no-open       Nur die Adresse ausgeben, kein Fenster öffnen
  -h, --help          Diese Hilfe
  -v, --version       Version

Skripte in der Doku
  render, diff und build führen JavaScript aus der Doku nur aus, wenn du es für den
  Ordner in der App erlaubt hast, oder mit --allow-scripts. So ein Skript kann jede
  Textdatei im Git-Repo lesen und irgendwohin schicken. Nutze die Option deshalb nur
  für Doku, der du vertraust, und nicht in einer Pipeline für MRs von Fremden.

Umgebung
  DYADOX_PORT       Port des Hintergrundprozesses (Standard {port})
  DYADOX_BROWSER    Browser für das App-Fenster (Pfad oder Befehl)
`,
  // cli.ts
  notAFolder: 'Kein Ordner: {path}',
  portTaken: 'Port {port} ist von einem anderen Programm belegt. Anderen Port wählen: DYADOX_PORT=5181 dyadox',
  portTakenShort: 'Port {port} ist von einem anderen Programm belegt.',
  frontendMissing: 'Frontend fehlt in {dir}. Erst bauen: npm run build',
  daemonNoStart: 'Hintergrundprozess startet nicht. Protokoll: {log}',
  daemonStarted: 'Dyadox {version} läuft auf {url} (pid {pid})',
  httpError: 'Fehler {status}',
  launchFailed: 'konnte {cmd} nicht starten',
  unknownOption: 'Unbekannte Option {option}. Hilfe: dyadox --help',
  mcpStarted: 'Dyadox-MCP-Server für {path} (stdio)',
  checkMermaidConvertible: 'Mermaid-Block – die Doku hat dafür <{tag}>. Umwandeln mit `{command}` (oder dem Knopf in der App); dann folgt es dem Theme und der Prüfung',
  checkMermaidUseType: 'Mermaid-Block ({type}) – die Doku hat dafür <{tag}>. Das Diagramm in dessen Kurzschreibweise schreiben (siehe AGENTS.md)',
  checkMermaidNoType: 'Mermaid-Block ({type}) – Dyadox hat dafür keinen Diagrammtyp, er wird als Codeblock angezeigt',
  elementName: '„{name}“ heißt in {at} „{other}“. Ist es dasselbe Element, überall gleich schreiben',
  elementKind: '„{name}“ hat hier die Art {kind}, in {at} aber {other}',
  elementTeam: '„{name}“ gehört hier zu {teams}, in {at} aber zu {other}',
  elementNoKind: 'keine',
  elementDescription: '„{name}“ ist in {at} anders beschrieben: „{other}“. Einmal beschreiben und anderswo nur beim Namen nennen',
  convertNone: 'Keine Mermaid-Blöcke gefunden.',
  convertDone: '{type} → <{tag}> umgewandelt',
  convertWould: '{type} → <{tag}>',
  convertMissingType: '{type} → <{tag}> nicht möglich: Die Doku hat keinen Diagrammtyp <{tag}> (dyadox init legt ihn an)',
  convertUnsupported: '{type}: noch keine Umwandlung – als <{tag}> schreiben',
  convertUnknown: '{type}: kein passender Dyadox-Typ, bleibt Codeblock',
  convertDroppedStyling: 'Gestaltung weggelassen (Zeile {lines})',
  convertDroppedClick: 'Klick-Aktionen weggelassen (Zeile {lines})',
  convertDroppedShape: 'Form als Kasten gezeigt (Zeile {lines})',
  convertDroppedArrowhead: 'Linienenden als Pfeil gezeigt (Zeile {lines})',
  convertDroppedSubgraphEdge: 'Verbindung zu einem Subgraph weggelassen (Zeile {lines})',
  convertDroppedAxis: 'Achsentitel und Wertebereich weggelassen (Zeile {lines})',
  convertDroppedSeries: 'weitere Datenreihen weggelassen (Zeile {lines})',
  convertDroppedTitle: 'Titel weggelassen (Zeile {lines})',
  convertDroppedTime: 'Uhrzeiten auf ganze Tage gerundet (Zeile {lines})',
  convertDroppedUnparsed: 'nicht verstanden, weggelassen (Zeile {lines})',
  convertDroppedKind: 'Arten weggelassen (Zeile {lines})',
  convertDroppedDescription: 'Beschreibungen weggelassen (Zeile {lines})',
  convertDroppedLink: 'Links weggelassen (Zeile {lines})',
  convertTarget: 'dyadox convert --to kennt nur „mermaid“, nicht „{to}“.',
  exportNone: 'Keine Diagramme gefunden.',
  exportDone: '<{tag}> → Mermaid',
  exportUnsupported: '<{tag}>: kein Export nach Mermaid',
  convertSummaryWritten: { one: '1 Block umgewandelt, geänderte Dateien: {files}', other: '{n} Blöcke umgewandelt, geänderte Dateien: {files}' },
  convertSummaryDry: { one: '1 Block lässt sich umwandeln. Schreiben mit --write.', other: '{n} Blöcke lassen sich umwandeln. Schreiben mit --write.' },
  convertSummaryNothing: 'Nichts umzuwandeln.',
  needsValue: '--{name} braucht einen Wert. Hilfe: dyadox --help',
  notRunning: 'Dyadox läuft nicht.',
  stopped: 'Dyadox beendet.',
  statusRunning: 'Dyadox {version} läuft auf {url} (pid {pid}).',
  oneFolder: 'Bitte nur einen Ordner angeben.',
  oneFolderOrFile: 'Bitte nur einen Ordner oder eine Datei angeben.',
  notFound: 'Nicht gefunden: {path}',
  handbookMissing: 'Handbuch fehlt in {dir}',
  handbookCreated: 'Handbuch angelegt: {path}',
  handbookFolder: 'Dyadox-Handbuch',
  alreadyOpen: '{path} ist schon offen. Neues Fenster: dyadox -n',
  formatValues: '--format kennt {formats}.',
  themeValues: '--theme kennt light und dark.',
  numberRange: '--{name} muss eine Zahl zwischen {min} und {max} sein.',
  baseNeedsChanged: '--base gilt nur zusammen mit --changed.',
  changedNeedsFolder: '--changed prüft einen ganzen Ordner, nicht eine einzelne Datei.',
  fixedSuperseded: 'behoben: {file} – Status auf „abgelöst“ gesetzt',
  changedSince: 'Geändert seit {ref} ({commit})',
  docsCheckOrStdout: 'Bitte entweder --check oder --stdout.',
  docsNeedsFolder: 'dyadox docs erwartet einen Doku-Ordner, keine Datei.',
  docsBrokenTypes: 'Hinweis: {n} Diagrammtyp(en) in components/ sind fehlerhaft und fehlen in der Referenz. Details: dyadox check',
  docsStale: '{file} ist veraltet oder fehlt – „dyadox docs“ ausführen und das Ergebnis einchecken.',
  docsCurrent: '{file} ist aktuell.',
  docsCreated: '{file} angelegt ({n} Komponenten).',
  docsUpdated: '{file} aktualisiert ({n} Komponenten).',
  docsWasCurrent: '{file} war schon aktuell.',
  docsClaudeCreated: '{file} angelegt (verweist auf AGENTS.md).',
  docsClaudeMissingRef: 'Hinweis: {file} verweist nicht auf AGENTS.md – „@AGENTS.md“ ergänzen, damit Claude Code die Anleitung lädt.',
  initBadLang: 'Unbekannter Sprachcode: {lang}. Beispiel: --lang de',
  initIsFile: '{path} ist eine Datei.',
  initHeader: 'Dyadox in {path}:',
  initCreated: 'angelegt',
  initKept: 'vorhanden',
  initOpen: 'Öffnen: {command}',
  initCheck: 'Prüfen: {command}',
  renderOneFile: 'Bitte genau eine Datei angeben, z. B. dyadox render Retoure.md',
  renderNeedsFile: 'dyadox render erwartet eine Datei (.md oder .viz), keinen Ordner.',
  renderFileTypes: 'dyadox render zeichnet .md- und .viz-Dateien.',
  driftNeedsFolder: 'dyadox drift vergleicht einen ganzen Doku-Ordner, keine einzelne Datei.',
  driftNoGit: 'dyadox drift vergleicht mit einem Git-Stand, aber {path} liegt in keinem Git-Repo.',
  diffNeedsFolder: 'dyadox diff vergleicht einen ganzen Doku-Ordner, keine einzelne Datei.',
  diffNoGit: 'dyadox diff vergleicht mit einem Git-Stand, aber {path} liegt in keinem Git-Repo.',
  buildNeedsFolder: 'dyadox build baut einen ganzen Doku-Ordner, keine einzelne Datei.',
  newUsage: 'Bitte Vorlage und Titel angeben, z. B. dyadox new entscheidung "Pulsar statt Kafka"',
  newSuperseded: 'Status von {file} auf „abgelöst“ gesetzt.',
  adrUsage: 'Aufruf: dyadox adr import <ordner> [--write]',
  adrOutside: '{path} liegt nicht in der Doku {root}.',

  // init.ts
  initTemplateMissing: 'Vorlage nicht gefunden: {names}. Vorhanden: {available}',
  initAgentsUpdated: 'AGENTS.md (aktualisiert)',
  initStartPage: `# {name}

Startseite der Doku. Jede Seite \`X.md\` darf einen gleichnamigen Ordner \`X/\` für Unterseiten und Diagramme haben.

<c4-context>
  Nutzerin [person]: arbeitet mit dem System
  Nutzerin -> {name}: nutzt
  {name} -> Nachbarsystem [extern]: fragt Daten ab
</c4-context>
`,
  initTheme: `/* Firmen-Aussehen dieser Doku. Überschreibt die Standardwerte von Dyadox.
   Alle Darstellungen nutzen nur diese Variablen, deshalb wirkt eine Änderung überall. */
:root {
  /* --doc-hue: 270;              Grundton der Grautöne (OKLCH-Farbton), die Grautöne werden daraus errechnet */
  /* --doc-primary: #485dcd;      Hauptfarbe: Links, Hervorhebungen, eigenes System */
  /* --doc-contrast: 0;           1 = hoher Kontrast */
  /* --doc-system: #0e7c86;       Systeme in Architekturdiagrammen */
  /* --doc-person: #485dcd;       Personen (Standard: wie --doc-primary) */
  /* --doc-font: "Barlow", system-ui, sans-serif; */
  /* --doc-radius: 12px; */
}

@media (prefers-color-scheme: dark) {
  :root {
    /* --doc-primary: #8192ee; */
  }
}
`,

  // agentDocs.ts (written in the document language)
  agentsBegin: '<!-- dyadox:begin – erzeugt von `dyadox docs`, nicht von Hand ändern -->',
  agentsHeader: `# Doku mit Dyadox

Dieser Ordner ist eine Dyadox-Doku: Markdown mit eingebetteten Diagrammen, die einem gemeinsamen Theme folgen.
`,
  agentsTeam: `
## Eigene Hinweise des Teams

(Dieser Teil bleibt bei jedem \`dyadox docs\` erhalten.)
`,
  agentsRules: `## Regeln

- Jede Seite \`X.md\` darf einen Ordner \`X/\` haben. Größere Diagramme liegen dort als \`.viz\` und werden mit \`![Titel](X/name.viz)\` eingebettet. Eine \`.viz\`-Datei hat dieselbe Syntax wie eine Seite.
- Komponenten sind HTML-Tags, ihr Inhalt ist eine Kurzschreibweise (siehe unten). Markdown, Komponenten und eigenes HTML lassen sich mischen.
- Kein Mermaid, PlantUML oder andere Diagramm-Sprachen: die Diagrammtypen unten verwenden. Sie folgen dem Theme und werden geprüft. Vorhandene Mermaid-Blöcke: \`dyadox convert <datei> --write\`.
- Inhalt statt Darstellung: keine Farben, keine Inline-Styles. Das Aussehen kommt aus Theme und Komponenten. In eigenem CSS nur Theme-Variablen wie \`var(--doc-primary)\` verwenden.
- Absätze und Listenpunkte stehen in genau einer Zeile, ohne harte Umbrüche. Der Editor bricht am Rand um.
- Gleicher Name im Diagramm = gleiches Element. Soll ein Name mehrfach als eigenes Element vorkommen: \`kennung = Name [tags]: Beschreibung\` und mit \`$kennung\` verbinden.
- Code nicht kopieren, sondern einbinden: \`<code-file src="../src/X.cs" lines="40-72"></code-file>\`.
- Nach jeder Änderung \`dyadox check <datei> --json\` ausführen und alle Fehler beheben. Fehler nennen Datei, Zeile und oft einen Vorschlag.
- Diagramme mit \`dyadox render <datei>\` (oder \`--block n\` für die n-te Darstellung einer Seite) als PNG ansehen und gemeldete Überlappungen und abgeschnittene Texte beheben.
- Neue Diagrammtypen als \`components/<name>.plugin.yaml\` anlegen (Vorlage: ein vorhandener Typ), danach \`dyadox docs\` ausführen, damit diese Datei aktuell bleibt.`,
  agentsAttributes: 'Attribute: {list}',
  agentsTemplatesHeading: '## Vorlagen',
  agentsTemplatesIntro: 'Seiten dieser Arten mit `dyadox new <vorlage> "Titel"` anlegen, nicht von Hand kopieren: Der Befehl füllt Nummer, Datum und Gerüst aus und gibt den Pfad der neuen Seite aus (`--folder` für einen anderen Ordner).',
  agentsPagesFrom: 'Seiten aus `{name}`',
  agentsDefaultStatus: 'vorgeschlagen',
  agentsStatusHeading: '### Seiten mit Status (z. B. Entscheidungen)',
  agentsStatusRead: '- Vor einer Änderung an Architektur oder Abläufen die bestehenden Seiten in {where} lesen und beachten.',
  agentsStatusSupersede: '- Eine angenommene Entscheidung nicht inhaltlich ändern. Stattdessen eine neue anlegen, die sie mit `supersedes: [0003-….md]` im Seitenkopf ablöst; `dyadox check --fix` setzt dann den Status der alten Seite.',
  agentsStatusNew: '- Neue Seiten mit `status: {status}` anlegen. Angenommen wird im Review, nicht vom Agenten.',
  agentsStatusCovers: '- Im Seitenkopf `covers:` auf den betroffenen Code setzen (Muster relativ zum Git-Root). Dann meldet `dyadox drift`, wenn sich dieser Code ändert.',
  agentsSharedHeading: '### Für alle Diagramme mit Kästen und Pfeilen',
  agentsSharedExtra: '- `kennung = Name [tags]: Text` und `$kennung` derselbe Name als eigenes Element\n- Attribute `direction` (tb | lr) und `layout` (layered | tree | radial)',
  agentsComponentsHeading: '## Komponenten',

  // check.ts, report.ts
  checkError: 'Fehler',
  checkWarning: 'Warnung',
  checkErrors: '{n} Fehler',
  checkWarnings: { one: '1 Warnung', other: '{n} Warnungen' },
  checkInfo: 'Hinweis',
  checkInfos: { one: '1 Hinweis', other: '{n} Hinweise' },
  componentBroken: '<{tag}> lässt sich nicht zeichnen: Seine Beschreibung {file} hat einen Fehler (siehe dort)',
  typeMissing: 'Typ <{tag}> fehlt in components/ (gelöscht?). Zurückholen mit `{command}` oder per „+ Diagrammtyp → Beispiel übernehmen“',
  checkTypeUpdate: 'Fassung {to} von <{name}> ist verfügbar, diese Kopie ist die unveränderte Fassung {from}. Aktualisieren mit `{command}`',
  checkTypeUpdateChanged: 'Fassung {to} von <{name}> ist verfügbar, und diese Kopie wurde geändert. Zusammenführen mit `{command}` oder eigene Fassung behalten mit `{keep}`',
  checkTypeRetired: '<{name}> wird von Dyadox nicht mehr gepflegt. Die Kopie funktioniert weiter, bekommt aber keine Updates mehr',
  checkTypeRetiredBy: '<{name}> wird von Dyadox nicht mehr gepflegt, Nachfolger ist <{successor}>. Die Kopie funktioniert weiter, bekommt aber keine Updates mehr',
  typesMergeOrTheirs: '--merge und --theirs schließen sich aus',
  typesNotInCatalog: 'Einen Typ „{name}“ gibt es im Katalog nicht. Bekannt: {names}',
  typesNeedsName: 'Mindestens einen Typ nennen',
  typesAddExists: '<{name}> ist schon in der Doku.',
  typesAdded: '<{name}> übernommen: {file}',
  typesKept: 'Eigene Fassung von <{name}> behalten, Fassung {version} gilt als gesehen: {file}',
  typesNothingToDo: 'Nichts zu tun.',
  typesConflicts: { one: '<{name}>: 1 Konflikt, markiert in {file}. Auflösen, dann `dyadox types keep {name}` ausführen (oder mit --theirs die neue Fassung nehmen)', other: '<{name}>: {n} Konflikte, markiert in {file}. Auflösen, dann `dyadox types keep {name}` ausführen (oder mit --theirs die neue Fassung nehmen)' },
  typesSkippedMarkers: '<{name}> übersprungen: {file} enthält noch Konfliktmarker eines früheren Zusammenführens. Auflösen und `dyadox types keep {name}` ausführen oder mit --theirs die neue Fassung nehmen',
  typesUpdated: { one: '<{name}> von Fassung {from} auf {to} aktualisiert: {file} (1 Verwendung geprüft)', other: '<{name}> von Fassung {from} auf {to} aktualisiert: {file} ({n} Verwendungen geprüft)' },
  typesSkippedChanged: '<{name}> übersprungen: in {file} geändert. Zusammenführen mit --merge, neue Fassung nehmen mit --theirs oder eigene behalten mit `dyadox types keep {name}`',
  typesSkippedSpec: '<{name}> nicht aktualisiert: Die neue Fassung lässt sich nicht laden ({error})',
  typesSkippedBreaks: { one: '<{name}> nicht aktualisiert: 1 Verwendung bekäme Fehler (--force aktualisiert trotzdem):', other: '<{name}> nicht aktualisiert: {n} Verwendungen bekämen Fehler (--force aktualisiert trotzdem):' },
  typeState_current: 'aktuell',
  typeState_outdated: 'Update verfügbar',
  typeState_diverged: 'Update verfügbar, hier geändert',
  typeState_customized: 'hier geändert',
  typeState_retired: 'nicht mehr gepflegt',
  typeState_clash: 'eigener Typ mit Katalognamen',
  typeState_new: 'neu',
  typeState_available: 'verfügbar',
  typesAvailable: 'Außerdem im Katalog: {names}. Übernehmen mit `dyadox types add <name>`',
  typesUpdatesHint: { one: '1 Update. `dyadox types update` aktualisiert unveränderte Kopien; geänderte brauchen --merge, --theirs oder `dyadox types keep`.', other: '{n} Updates. `dyadox types update` aktualisiert unveränderte Kopien; geänderte brauchen --merge, --theirs oder `dyadox types keep`.' },
  typesAllCurrent: 'Alle Typen aus dem Katalog sind aktuell.',
  checkFiles: { one: '1 Datei', other: '{n} Dateien' },
  checkSummary: '{counts} in {files}',
  checkNoErrors: 'Keine Fehler in {files}',
  checkSuggestion: ' – meintest du {suggestion}?',
  checkFormatInvalid: '„format: {value}“ ist keine Formatversion – ganze Zahl, derzeit {version}, oder die Zeile weglassen',
  checkFormatNewer: 'Die Datei verlangt Format {required}, diese Dyadox-Version kennt Format {version} – Dyadox aktualisieren',
  checkAgentsStale: 'AGENTS.md passt nicht mehr zu den Diagrammtypen in components/ oder den Vorlagen in templates/ – „dyadox docs“ ausführen',
  junitFiles: '{n} Dateien',

  // changed.ts
  baseMissing: 'Vergleichsstand „{base}“ gibt es nicht. In der CI evtl. „git fetch origin {branch}“ vorher ausführen.',
  baseNotFound: 'Kein Vergleichsstand gefunden (origin/main, main …). Mit --base <ref> angeben.',
  changedNeedsGit: '--changed braucht ein Git-Repo.',

  // checkComponents.ts
  codeFileDescription: 'Bindet eine Quelldatei oder einen Zeilenbereich daraus ein, immer im aktuellen Stand. Pfad relativ zur Seite, darf bis zum Git-Root hinauf.',
  componentNameTaken: 'Der Name „{name}“ ist schon in {file} vergeben – Namen gelten über alle Ordner hinweg',
  componentNameFixed: '„{name}“ ist ein fester Teil des Formats und kann nicht ersetzt werden',
  fixedColor: 'feste Farbe {color} im CSS – stattdessen eine Theme-Variable wie var(--doc-primary) oder var(--doc-danger), sonst passt der Typ nicht zum Firmen-Theme und zum Dunkelmodus. Abdunkeln geht mit color-mix(in srgb, var(--doc-primary) 60%, #000)',
  unknownComponent: '<{tag}> ist keine bekannte Komponente und kein HTML-Tag – der Browser zeigt den Inhalt dann nicht als Diagramm. {known}. Ist es kein Tag, in Backticks setzen',
  unknownComponentKnown: 'Bekannt: {names}',
  unknownComponentNone: 'In components/ ist noch kein Typ angelegt',
  unclosedComponent: '<{tag}> wird nicht geschlossen – „</{tag}>“ fehlt',
  unknownAttribute: '<{tag}> kennt das Attribut „{name}“ nicht. {options}',
  attributeOptions: 'Möglich: {values}',
  noAttributes: 'Dieser Typ hat keine Attribute',
  attributeValue: '„{name}“ von <{tag}> ist „{value}“. Möglich: {values}',
  attributeNotNumber: '„{name}“ von <{tag}> soll eine Zahl sein, ist aber „{value}“',

  // checkPages.ts
  coversMissing: 'Nennt {n} Code-Dateien nur als Text (zuerst {file}), dyadox drift kann deshalb nicht melden, wenn sich dieser Code ändert. Beschreibt die Seite sie, „covers:“ in den Seitenkopf setzen; erwähnt sie sie nur, „covers: []“',
  frontmatterYaml: 'Seitenkopf ist kein gültiges YAML: {error}',
  pageWidthUnknown: 'Unbekannte Seitenbreite „{value}“: erlaubt sind readable, wide oder full',
  templateWithoutKey: 'Seite in templates/ ohne „template:“ im Seitenkopf – sie erscheint nicht als Vorlage. Seiten der Doku gehören nicht nach templates/',
  supersedesStatus: 'Wird von {pages} abgelöst, Status ist aber „{status}“ (dyadox check --fix setzt ihn)',
  supersedesNoStatus: 'Wird von {pages} abgelöst, Status ist aber nicht gesetzt (dyadox check --fix setzt ihn)',
  templatePlaceholder: 'Platzhalter {placeholder} aus einer Vorlage ist nicht ausgefüllt',
  pageListColumn: 'Spalte „{column}“ hat keine der {n} Seiten im Seitenkopf – sie bleibt leer',
  numberDuplicate: 'Nummer {number} gibt es in {folder} mehrmals ({pages}) – Seite umbenennen',
  numberDuplicateRoot: 'Nummer {number} gibt es in der Wurzel mehrmals ({pages}) – Seite umbenennen',

  // drift.ts
  driftNeedsGit: 'dyadox drift braucht ein Git-Repo.',
  driftDeleted: '{file} wurde {when} gelöscht oder umbenannt, {page} verweist noch darauf',
  driftMoved: '{file} wurde {when} nach {now} umbenannt oder verschoben',
  driftLinesShifted: 'Zeilen {lines} in {file} sind verrutscht, derselbe Code steht jetzt in {now}',
  driftCodeChanged: 'Der eingebundene Code ({file}, Zeilen {lines}) hat sich {when} geändert, die Seite nicht. Text daneben prüfen',
  driftIsNew: 'ist neu',
  driftHasChanged: 'hat sich geändert',
  driftCovered: 'fällt unter „covers: {pattern}“',
  driftLinked: 'ist verlinkt',
  driftEmbedded: 'ist eingebunden',
  driftStillValid: 'gilt die Entscheidung noch (Status „{status}“)? Sonst eine neue anlegen, die sie mit „supersedes“ ablöst',
  driftNotAdjusted: 'die Seite wurde {when} nicht angepasst',
  driftInMr: 'im MR',
  driftSince: 'seit dem {date}',
  driftPageSince: 'zuletzt geändert {date}, {commit}',
  driftCoveredMany: '{n} Dateien unter „covers: {pattern}“ sind neu oder geändert ({files}), {todo}',
  driftAllOrBase: '--all und --base schließen sich aus: Mit --all wird jede Seite mit ihrer eigenen letzten Änderung verglichen.',
  driftShallow: 'dyadox drift --all braucht die volle Git-Historie, aber der Klon ist flach. In GitLab CI GIT_DEPTH: 0 setzen, in GitHub Actions fetch-depth: 0.',
  driftSummaryAll: '{n} Stelle(n) prüfen (Vergleich mit der letzten Änderung jeder Seite).',
  driftAllGoodAll: 'Alles passt: keine Seite verweist auf Code, der sich nach der Seite geändert hat.',
  driftWithRefs: '{n} von {pages} Seiten und Visualisierungen verweisen auf Code. Die übrigen werden nicht verglichen.',
  driftFile: '{file} {what} und {why}, {todo}',
  driftLabelError: 'Fehler',
  driftLabelCheck: 'prüfen',
  driftFixed: 'Verweise korrigiert in: {pages}',
  driftAdjusted: 'Im MR mit angepasst: {pages}',
  driftSummary: '{n} Stelle(n) prüfen (Vergleich mit {base}).',
  driftAllGood: 'Alles passt: keine Seite verweist auf Code, der sich seit {base} geändert hat, ohne angepasst zu sein.',

  // newPage.ts
  newTemplateMissing: 'Vorlage „{name}“ gibt es nicht. Vorhanden: {available}',
  newNoTemplates: 'Diese Doku hat keine Vorlagen (templates/). Anlegen mit: dyadox init',
  newTemplateError: 'Fehler in {file}: {error}',
  newTitleMissing: 'Bitte einen Titel angeben, z. B. dyadox new entscheidung "Pulsar statt Kafka"',
  newSupersedesMissing: '--supersedes: Seite {page} gibt es nicht.',
  adrNothing: 'Nichts zu übernehmen: Alle ADRs haben schon Status und Datum im Seitenkopf.',
  adrNoFrontmatter: '(kein Seitenkopf)',
  adrWritten: '{n} Seite(n) geändert. Der Text der ADRs ist unverändert, nur der Seitenkopf kam dazu.',
  adrPreview: '{n} Seite(n) würden geändert. Schreiben mit --write.',

  // diff.ts
  diffNeedsGit: 'dyadox diff braucht ein Git-Repo.',
  diffAllImages: 'alle Bilder: {error}',
  diffBefore: 'vorher',
  diffAfter: 'nachher',
  diffBeforeTitle: 'Vorher',
  diffAfterTitle: 'Nachher',
  diffStatusAdded: 'neu',
  diffStatusRemoved: 'entfernt',
  diffStatusChanged: 'geändert',
  diffQuote: '„{text}“',
  diffNodesAdded: 'Neue Elemente',
  diffNodesRemoved: 'Entfernte Elemente',
  diffNodesChanged: 'Geänderte Elemente',
  diffNodesMoved: 'Verschoben',
  diffEdgesAdded: 'Neue Verbindungen',
  diffEdgesRemoved: 'Entfernte Verbindungen',
  diffEdgesChanged: 'Geänderte Verbindungen',
  diffGroupsAdded: 'Neue Gruppen',
  diffGroupsRemoved: 'Entfernte Gruppen',
  diffAttributes: 'Attribute',
  diffLinesAdded: 'Neue Zeilen',
  diffLinesRemoved: 'Entfernte Zeilen',
  diffMore: ' und {n} weitere',
  diffTitle: 'Diagramm-Änderungen',
  diffComparedWith: 'Vergleich mit `{base}` ({commit}).',
  diffNoDiagramChanges: '{n} Datei(en) geändert, an den Diagrammen hat sich nichts geändert.',
  diffNoDocChanges: 'Keine Änderungen in der Doku.',
  diffSummary: '{n} Diagramm(e): {added} neu, {changed} geändert, {removed} entfernt. Im Bild: grün neu, gelb geändert oder verschoben, rot entfernt.',
  diffLine: 'Zeile {line}.',
  diffLineId: 'Zeile {line}, id `{id}`.',
  diffOnlySpelling: 'Nur Schreibweise geändert (Reihenfolge, Leerzeichen, Kommentare).',
  diffNotDrawnTitle: 'Nicht gezeichnet',
  diffNone: 'Keine Diagramm-Änderungen seit {base}.',
  diffNotDrawn: 'nicht gezeichnet: {item}',
  diffReport: 'Bericht: {file}',

  // build.ts (texts of the static site follow the document language)
  buildEmbeddedFrom: 'eingebettet aus {file}',
  buildEmbeddedEnd: 'Ende {file}',
  buildSiteTitle: 'Dokumentation',
  buildLlmsIntro: 'Jede Seite gibt es als Markdown (Links unten) und als HTML (gleicher Name mit .html). Diagramme stehen in Kurzschreibweise in den Komponenten-Tags; llms-full.txt enthält alle Seiten in einer Datei.',
  buildPages: 'Seiten',
  buildCopyMarkdown: 'Als Markdown kopieren',
  buildMarkdownCopied: 'Kopiert',
  buildPageComment: 'Seite: {file}',
  buildOutContainsDocs: 'Der Ausgabeordner {out} enthält die Doku selbst.',
  buildOutNotEmpty: '{out} ist nicht leer und stammt nicht von dyadox build – bitte einen leeren oder neuen Ordner angeben.',
  buildMarker: 'Von dyadox build erzeugt; wird beim nächsten Build ersetzt.',
  buildBrokenRef: 'Kaputter Verweis: {ref}',
  buildFileMissing: 'Datei fehlt: {file}',
  buildSummary: '{pages} als HTML, {files}, llms.txt, llms-full.txt',
  buildHtmlPages: { one: '1 Seite', other: '{n} Seiten' },
  buildFiles: { one: '1 Datei', other: '{n} Dateien' },

  // render.ts, cdp.ts
  renderFrontendMissing: 'Das Frontend fehlt in {dir} – vorher „npm run build“ ausführen.',
  renderNoBrowser: 'Kein Chromium-Browser gefunden (Chrome, Edge, Chromium, Brave, Vivaldi). Einen installieren oder den Pfad in DYADOX_RENDER_BROWSER angeben. Alternative: „npx playwright install chromium-headless-shell“.',
  renderModeNoStart: 'Render-Modus startet nicht (Seite: {state}, {path})',
  renderOverlap: 'Überlappung',
  renderClipped: 'abgeschnitten',
  renderTooWide: 'zu breit',
  renderContrast: 'Kontrast',
  renderBlocks: { one: '1 Darstellung', other: '{n} Darstellungen' },
  renderBlock: 'Block {n}',
  renderPending: 'nicht fertig gezeichnet: {block}',
  renderBroken: 'Bild lädt nicht: {src}',
  renderNoFindings: 'keine Befunde',
  scriptsBlocked: 'Skripte liefen nicht in {files}, deshalb fehlen Teile, die sie zeichnen. Wenn du dieser Doku vertraust, nutze --allow-scripts oder erlaube Skripte für den Ordner in der App.',
  browserExited: 'Der Browser wurde unerwartet beendet.',
  browserNoStart: 'Browser ließ sich nicht starten ({exe}): {error}',
  browserNoAnswer: 'Browser antwortet nicht über die DevTools-Pipe ({exe}). {error}',
  browserClosed: 'Der Browser ist schon beendet.',
  browserTimeout: '{method}: keine Antwort nach {seconds} s',

  // daemon.ts, render.ts, docsApi.ts, prefsApi.ts, prefs.ts, aiApi.ts
  loginHint: 'Dieses Fenster ist nicht angemeldet. Öffne Dyadox aus der Konsole im Projektordner:',
  serverNotFound: 'Nicht gefunden',
  serverReadOnly: 'Nur lesend',
  serverUnknownCall: 'Unbekannter Aufruf',
  serverUnknownHost: 'Unbekannter Host',
  serverForeignOrigin: 'Fremde Herkunft',
  serverForm: 'Änderungen kommen nur aus der App, nicht aus einem Formular in der Doku.',
  serverNotLoggedIn: 'Nicht angemeldet',
  serverOpenFromConsole: 'Nicht angemeldet. Dyadox bitte über die Konsole öffnen (dyadox).',
  serverUnknownProject: 'Unbekanntes Projekt: {id}',
  invalidJson: '{file} ist kein gültiges JSON: {error}',
  prefsNotObject: '{file} muss ein JSON-Objekt enthalten',
  prefsUnknownKind: 'Unbekannte Art: {kind}',
  expectedJsonObject: 'Erwartet wird ein JSON-Objekt',
  expectedList: 'Erwartet wird eine Liste',
  methodNotAllowed: 'Methode nicht erlaubt',
  pathMissing: 'Pfad fehlt',
  fileTooLarge: 'Datei ist zu groß (höchstens {mb} MB)',
  aiOnlyHttp: 'Nur http:// oder https:// ist erlaubt.',
  aiNotConnected: 'Keine KI verbunden. Trage in den Einstellungen des Assistenten eine Adresse ein.',
  aiNoModel: 'Kein Modell eingestellt.',
  aiRefused: 'KI nicht erreichbar (Verbindung abgelehnt). Läuft der Dienst unter der eingetragenen Adresse?',

  // storage/
  storageOutsideSpace: 'Pfad außerhalb des Space: {path}',
  storageNotFound: '{path} nicht gefunden',
  // publish.ts
  publishNeedsHub: 'dyadox publish braucht die Adresse des Hubs: --hub oder DYADOX_HUB.',
  publishNeedsToken: 'dyadox publish braucht das Veröffentlichungs-Token des Space: --token oder DYADOX_TOKEN.',
  publishNeedsSpace: 'dyadox publish braucht den Space: „space:“ in dyadox.yml oder --space.',
  publishNeedsGit: 'dyadox publish braucht ein Git-Repository mit mindestens einem Commit (für Commit und Branch).',
  publishNeedsFolder: 'dyadox publish schickt einen ganzen Doku-Ordner, keine einzelne Datei.',
  publishYmlInvalid: 'dyadox.yml ist kein gültiges YAML: {message}',
  publishYmlSpace: 'dyadox.yml nennt den Space {space}, --space nennt {option}.',
  publishYmlField: 'dyadox.yml: {field} ist ein einzelner Wert.',
  publishYmlVisibility: 'dyadox.yml: visibility ist internal oder restricted, nicht {value}.',
  publishYmlAi: 'dyadox.yml: ai ist true oder false, nicht {value}.',
  publishYmlRole: 'dyadox.yml: access erlaubt read, comment und edit, nicht {role}.',
  publishYmlGroups: 'dyadox.yml: {role} nennt Gruppennamen, z. B. [team-a].',
  publishYmlUnknown: 'dyadox.yml: das Feld {field} ist unbekannt und wird ignoriert.',
  publishYmlDetailSingle: 'dyadox.yml: {field} ist ein einzelner Wert; der Hub lässt die Angabe weg.',
  publishYmlDetailValue: 'dyadox.yml: {field} ist eins von {allowed}, nicht {value}; der Hub lässt die Angabe weg.',
  publishYmlDetailText: 'dyadox.yml: {field} hat höchstens {max} Zeichen in einer Zeile; der Hub lässt die Angabe weg.',
  publishYmlContact: 'dyadox.yml: contact ist eine https-Adresse oder eine E-Mail-Adresse; der Hub lässt die Angabe weg.',
  publishYmlLinks: 'dyadox.yml: links ist eine Liste mit title und url; der Hub lässt die Angabe weg.',
  publishYmlLink: 'dyadox.yml: Link {index} braucht einen title und als url eine http(s)-Adresse oder einen Pfad im Doku-Ordner; der Hub lässt ihn weg.',
  publishYmlLinksMax: 'dyadox.yml: links hat höchstens {max} Einträge; den Rest lässt der Hub weg.',
  publishCheckFailed: '✖ Die Prüfung hat Fehler gefunden, nichts wurde geschickt:',
  publishChecked: '✔ Prüfung ohne Fehler',
  publishSkipped: '⚠ Nicht im Paket (Dateityp nicht erlaubt oder ein Link): {files}',
  publishEmpty: '✖ Der Ordner hat keine Dateien zum Veröffentlichen.',
  publishBuilt: '✔ Paket mit {files} Dateien, {size} gebaut (--dry-run, nichts geschickt) für {space}',
  publishSent: '✔ Paket mit {files} Dateien, {size} geschickt',
  publishPublished: '✔ {space} veröffentlicht: {added} neu, {changed} geändert, {removed} gelöscht',
  publishUnchanged: '✔ {space} unverändert: Der Hub hat diesen Stand schon',
  publishRejected: '✖ Der Hub hat das Paket abgelehnt:',
  publishFailed: '✖ Der Hub antwortet {status}: {title}',
  publishUnreachable: '✖ Der Hub ist nicht erreichbar: {message}',
  storageDeleteSpace: 'Der Space selbst kann nicht gelöscht werden',
  storageExists: '{path} existiert bereits',
  storageOutsideRepo: 'Pfad außerhalb des Repos: {path}',
  storageNotAFile: '{path} ist keine Datei',
  storageTooLarge: '{path} ist zu groß zum Einbinden (über 2 MB)',
};
