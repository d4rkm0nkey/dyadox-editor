// Custom icons for diagram types in the style of Lucide: 24×24, strokes only (currentColor), round caps.
// Each icon is a tiny picture of the diagram itself. Icon.vue sets the stroke width (as with Lucide).
// Name = name of the diagram type, so that "icon: erd" in a *.plugin.yaml simply fits.

const DOT = 'fill="currentColor" stroke="none"';

export const DIAGRAM_ICONS: Record<string, string> = {
  // Person and system, connected
  'c4-context': '<circle cx="6" cy="7" r="2.5"/><path d="M2 15a4 4 0 0 1 8 0"/><rect x="13" y="8" width="9" height="8" rx="2"/><path d="M10 12h3"/>',
  // System boundary with two containers
  'c4-container': '<rect x="2" y="3" width="20" height="18" rx="2" stroke-dasharray="3 2.5"/><rect x="5" y="7" width="6" height="5" rx="1"/><rect x="13" y="12" width="6" height="5" rx="1"/><path d="M11 9.5h2.5v2.5"/>',
  // UML component with two tabs
  'c4-component': '<rect x="7" y="3" width="14" height="18" rx="2"/><rect x="4" y="7" width="6" height="3" rx="1"/><rect x="4" y="14" width="6" height="3" rx="1"/>',
  // Server stack
  deployment: '<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.01M7 17.5h.01M12 10v4"/>',
  // Client → service → database
  'system-design': '<circle cx="4.5" cy="12" r="2.5"/><rect x="9" y="8" width="6" height="8" rx="1.5"/><ellipse cx="20" cy="8" rx="2.5" ry="1.2"/><path d="M17.5 8v8c0 1.6 5 1.6 5 0V8M7 12h2M15 12h2.5"/>',
  // Producer → Topic → Consumer
  messaging: '<rect x="2" y="9" width="5" height="6" rx="1"/><rect x="9.5" y="7" width="5" height="10" rx="2.5"/><rect x="17" y="9" width="5" height="6" rx="1"/><path d="M7 12h2.5M14.5 12H17"/>',
  // Two bounded contexts with a relationship
  'context-map': '<circle cx="7" cy="8" r="5"/><circle cx="17" cy="16" r="5"/><path d="M10.5 11.5l3 1"/>',
  // UML class: name, attributes, methods
  classes: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M8 6h8M7 12h6M7 18h8"/>',
  // Two tables with crow's foot
  erd: '<rect x="2" y="3" width="9" height="7" rx="1"/><path d="M2 6h9"/><rect x="13" y="14" width="9" height="7" rx="1"/><path d="M13 17h9M6.5 10v7.5H13M10 17.5l3-2.5M10 17.5l3 2.5"/>',
  // Rule table with result column
  decisions: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M3 15h18M11 4v16"/><path d="M13.5 6.75h4.5m-1.5-1.5 1.5 1.5-1.5 1.5"/>',
  // Decision, a step below
  flow: '<path d="M12 2l5 5-5 5-5-5z"/><path d="M12 12v3M17 7h3v11h-2"/><rect x="6" y="15" width="12" height="6" rx="3"/>',
  // Two lifelines with message and reply
  sequence: '<rect x="3" y="2" width="6" height="4" rx="1"/><rect x="15" y="2" width="6" height="4" rx="1"/><path d="M6 6v16M18 6v16" stroke-dasharray="2 2.5"/><path d="M6 11h12m-2.5-2 2.5 2-2.5 2M18 17H6m2.5-2L6 17l2.5 2"/>',
  // A branch that leaves the line and comes back
  'git-graph': '<path d="M2 17h3M9 17h6M19 17h3"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><circle cx="12" cy="7" r="2"/><path d="M7 15v-4a4 4 0 0 1 3-4M14 7a4 4 0 0 1 3 4v4"/>',
  // Start point, two states, way back
  states: `<circle cx="3.5" cy="7" r="1.5" ${DOT}/><path d="M5 7h2"/><rect x="7" y="4" width="10" height="6" rx="3"/><rect x="7" y="14" width="10" height="6" rx="3"/><path d="M17 7c4 0 4 10 0 10M12 10v4"/>`,
  // Goal, branching into impacts
  'impact-map': '<circle cx="5" cy="12" r="3"/><path d="M5 12h.01"/><path d="M8 12h3M11 6v12M11 6h3M11 18h3"/><rect x="14" y="4" width="7" height="4" rx="1"/><rect x="14" y="16" width="7" height="4" rx="1"/>',
  // Center with four branches
  mindmap: '<rect x="8" y="10" width="8" height="4" rx="2"/><path d="M8 12C6 12 6 6 3 6M8 12c-2 0-2 6-5 6M16 12c2 0 2-6 5-6M16 12c2 0 2 6 5 6"/>',
  // Head at the top, two units below
  'org-chart': '<rect x="8" y="3" width="8" height="5" rx="1"/><path d="M12 8v4M6 12h12M6 12v4M18 12v4"/><rect x="2" y="16" width="8" height="5" rx="1"/><rect x="14" y="16" width="8" height="5" rx="1"/>',
  // Root at the left, branches to the right
  tree: '<rect x="2" y="10" width="6" height="4" rx="1"/><path d="M8 12h3M11 6v12M11 6h3M11 18h3"/><rect x="14" y="4" width="8" height="4" rx="1"/><rect x="14" y="16" width="8" height="4" rx="1"/><rect x="14" y="10" width="8" height="4" rx="1"/><path d="M11 12h3"/>',
  // Folder with indented entries hanging off a line
  'file-tree': '<path d="M3 3h5l1.5 2H13v4H3z"/><path d="M6 9v11M6 14h4M6 20h4"/><rect x="11" y="12" width="9" height="4" rx="1"/><rect x="11" y="18" width="9" height="4" rx="1"/>',
  // Backbone at the top, stories below
  'story-map': '<rect x="2" y="3" width="5" height="4" rx="1"/><rect x="9.5" y="3" width="5" height="4" rx="1"/><rect x="17" y="3" width="5" height="4" rx="1"/><rect x="2" y="10" width="5" height="4" rx="1"/><rect x="2" y="17" width="5" height="4" rx="1"/><rect x="9.5" y="10" width="5" height="4" rx="1"/><rect x="17" y="10" width="5" height="4" rx="1"/><rect x="17" y="17" width="5" height="4" rx="1"/>',
  // Three columns with fewer cards from left to right
  kanban: '<path d="M2 3h5M9.5 3h5M17 3h5"/><rect x="2" y="6" width="5" height="4" rx="1"/><rect x="2" y="12" width="5" height="4" rx="1"/><rect x="2" y="18" width="5" height="4" rx="1"/><rect x="9.5" y="6" width="5" height="4" rx="1"/><rect x="9.5" y="12" width="5" height="4" rx="1"/><rect x="17" y="6" width="5" height="4" rx="1"/>',
  // Mood curve across phases
  journey: `<path d="M2 15c3 0 4-8 7-8s4 11 7 11 3-6 6-6"/><circle cx="9" cy="7" r="1.5" ${DOT}/><circle cx="16" cy="18" r="1.5" ${DOT}/><path d="M2 21h20" stroke-dasharray="2 2.5"/>`,
  // Four quadrants with entries
  matrix: `<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 3v18M3 12h18"/><circle cx="7.5" cy="16.5" r="1.5" ${DOT}/><circle cx="16.5" cy="7.5" r="1.5" ${DOT}/><circle cx="15" cy="16" r="1.5" ${DOT}/>`,
  // 3×3 grid, the risk at the top right
  'risk-matrix': `<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/><path d="M15 3h4a2 2 0 0 1 2 2v4h-6z" ${DOT}/>`,
  // Lanes with header column and a flow across the boundaries
  swimlane: '<rect x="2" y="3" width="20" height="18" rx="2"/><path d="M2 9h20M2 15h20M6.5 3v18"/><path d="M9.5 6h3v6h3.5v6h2.5"/>',
  // Status badge with dot
  status: `<rect x="2" y="7" width="20" height="10" rx="5"/><circle cx="7" cy="12" r="2" ${DOT}/><path d="M12 12h6"/>`,
  // Board with sticky notes
  board: '<rect x="2" y="2" width="20" height="20" rx="2"/><rect x="5" y="5" width="6" height="6" rx="1"/><rect x="13" y="7" width="6" height="5" rx="1"/><rect x="7" y="14" width="7" height="5" rx="1"/>',
  // Time axis with milestones
  // Page list: rows with number and title
  'page-list': '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 8h1.5M11 8h6M7 12h1.5M11 12h6M7 16h1.5M11 16h6"/>',
  timeline: '<path d="M2 12h20"/><circle cx="6" cy="12" r="2"/><circle cx="13" cy="12" r="2"/><path d="M19 9v6M6 6v4M13 14v4"/>',
  // Bars one below the other, each a step later
  gantt: '<path d="M3 3v18h18"/><rect x="6" y="4" width="7" height="3.5" rx="1"/><rect x="10" y="10" width="7" height="3.5" rx="1"/><rect x="15" y="15.5" width="6" height="3.5" rx="1"/>',
  // Events (event storming): notes, offset
  eventstorming: '<rect x="3" y="3" width="9" height="9" rx="1"/><rect x="12" y="12" width="9" height="9" rx="1"/><path d="M12 7.5h3.5V12"/>',
  // Domain story: person → document, with step number
  'domain-story': '<circle cx="5" cy="6" r="2.5"/><path d="M1.5 14a3.5 3.5 0 0 1 7 0"/><path d="M15 4h4l2 2v8h-6z"/><path d="M9 9.5h5"/><circle cx="11.5" cy="18.5" r="2.5"/>',
  // Key figure with trend
  kpi: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 15l4-4 3 2 5-5M15 8h3v3"/>',
};

// Lucide icons for symbols inside diagrams that are built as HTML strings (no Vue there, also loaded by `dyadox check`)
const FACE = '<circle cx="12" cy="12" r="10"/><path d="M9 9h.01M15 9h.01"/>';
const SYMBOLS = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  'triangle-alert': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  contrast: `<circle cx="12" cy="12" r="10"/><path d="M12 18a6 6 0 0 0 0-12v12z" ${DOT}/>`,
  'arrow-up-right': '<path d="M7 7h10v10M7 17 17 7"/>',
  sparkles: '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/><path d="M20 2v4M22 4h-4"/><circle cx="4" cy="20" r="2"/>',
  star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
  hourglass: '<path d="M5 22h14M5 2h14M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/>',
  angry: '<circle cx="12" cy="12" r="10"/><path d="M16 16s-1.5-2-4-2-4 2-4 2M7.5 8 10 9M14 9l2.5-1M9 10h.01M15 10h.01"/>',
  frown: `${FACE}<path d="M16 16s-1.5-2-4-2-4 2-4 2"/>`,
  meh: `${FACE}<path d="M8 15h8"/>`,
  smile: `${FACE}<path d="M8 14s1.5 2 4 2 4-2 4-2"/>`,
  laugh: `${FACE}<path d="M18 13a6 6 0 0 1-6 5 6 6 0 0 1-6-5h12Z"/>`,
};

/** Inline SVG of a symbol, drawn like Icon.vue (1.75 stroke), sized by the font (1em). */
export const symbolSvg = (name: keyof typeof SYMBOLS) => '<svg class="sym" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
  + ` stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SYMBOLS[name]}</svg>`;
