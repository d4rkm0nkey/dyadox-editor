// Format keywords: words users write into their files (status, month names, row types …).
//
// The format is language neutral: every keyword has an English canonical form and aliases in other
// languages. Parsers accept all forms, always, whatever the UI or document language (case-insensitive).
// Editors write the form the block already uses; a new block gets the form of the document language.
//
// Each group maps the canonical form to its aliases per language. The first alias of a language is
// the form written for that language.

export type KeywordGroup = Record<string, Partial<Record<string, readonly string[]>>>;

export const KEYWORDS = {
  /** Story map: status of a story, written as a tag `[done]` */
  storyStatus: {
    done: { de: ['fertig'] },
    'in-progress': { de: ['in-arbeit'] },
    risk: { de: ['risiko'] },
  },
  /** Timeline: status tags with their own look `Item [done]: Jan–Mar`. Other tags only show in the tooltip. */
  timelineStatus: {
    planned: { de: ['geplant'] },
    'in-progress': { de: ['läuft', 'laeuft', 'in-arbeit'] },
    done: { de: ['fertig', 'erledigt'] },
    risk: { de: ['risiko'] },
    critical: { de: ['kritisch'] },
    blocked: { de: ['blockiert'] },
    idea: { de: ['idee'] },
    open: { de: ['offen'] },
  },
  /** Timeline: attribute `scale`, the division of the axis. */
  timelineScale: {
    day: { de: ['tag'] },
    week: { de: ['woche'] },
    month: { de: ['monat'] },
    quarter: { de: ['quartal'] },
    year: { de: ['jahr'] },
  },
  /** Timeline: short month names. Identical forms (Jan, Feb …) have no alias. */
  month: {
    Jan: {}, Feb: {}, Mar: { de: ['Mär', 'Mrz'] }, Apr: {}, May: { de: ['Mai'] }, Jun: {},
    Jul: {}, Aug: {}, Sep: { en: ['Sep', 'Sept'] }, Oct: { de: ['Okt'] }, Nov: {}, Dec: { de: ['Dez'] },
  },
  /** Timeline: long month names. Prefixes of at least three letters are accepted too (`Sept`, `Janu`). */
  monthLong: {
    January: { de: ['Januar'] }, February: { de: ['Februar'] }, March: { de: ['März', 'Maerz'] }, April: {},
    May: { de: ['Mai'] }, June: { de: ['Juni'] }, July: { de: ['Juli'] }, August: {}, September: {},
    October: { de: ['Oktober'] }, November: {}, December: { de: ['Dezember'] },
  },
  /** Word between the start and end of a range: `Jan to Mar`, also in decision tables `50 to 100`. */
  rangeTo: {
    to: { de: ['bis'] },
  },
  /** Switch values in attributes, e.g. `today="off"`, `numbered="yes"`. */
  yesNo: {
    yes: { en: ['yes', 'on', 'true'], de: ['ja'] },
    no: { en: ['no', 'off', 'false'], de: ['nein', 'aus'] },
  },
  /** Look of a graph diagram, `look="mono"`: clear (default), mono for print, sketch for a draft that wants feedback */
  graphLook: {
    clear: { de: ['klar'] },
    mono: { de: ['einfarbig'] },
    sketch: { de: ['skizze'] },
  },
  /** Graph diagrams: a line `variant: To-be` starts a variant of the diagram (model.ts, variantSections). */
  graphVariant: {
    variant: { de: ['variante'] },
  },
  /** Vertical alignment of columns of different height, `<columns align="center">` */
  columnsAlign: {
    top: { de: ['oben'] },
    center: { de: ['mittig', 'mitte'] },
    bottom: { de: ['unten'] },
  },
  /**
   * Customer journey: row names that color a row. A row matches if its name contains one of the forms
   * (`Pain points`, `Schmerzpunkte`).
   */
  journeyRow: {
    pain: { en: ['pain', 'problem', 'frustration', 'hurdle'], de: ['schmerz', 'problem', 'ärger', 'frust', 'hürde'] },
    opportunity: { en: ['opportunity', 'opportunities', 'idea', 'solution', 'potential'], de: ['chance', 'idee', 'lösung', 'potenzial'] },
  },
  /** Decision table: words in condition cells (`-`, `*` and `!=` work in every language). */
  decisionWord: {
    any: { de: ['egal'] },
    not: { de: ['nicht'] },
    or: { de: ['oder'] },
  },
  /** Flow: kinds a Mermaid flowchart has a shape for (core/mermaid.ts), `Name [decision]`. */
  flowKind: {
    start: {}, end: { de: ['ende'] }, decision: { de: ['frage'] }, db: {}, document: { de: ['dokument'] }, person: {},
  },
  /** Sequence diagram: note line `note A: text`. */
  sequenceNote: {
    note: { de: ['notiz'] },
  },
  /** Sequence diagram: kinds of participants `Name [external]`. */
  sequenceKind: {
    person: {}, external: { de: ['extern'] }, queue: {}, db: {},
  },
  /** Sequence diagram: frames `alt: label` … `else: label` … `end`; the frame shows the UML operator (alt, opt, loop, par). */
  sequenceBlock: {
    alt: { de: ['alternative'] }, opt: { de: ['optional'] }, loop: { de: ['schleife'] }, par: { de: ['parallel'] },
    else: { de: ['sonst'] }, end: { de: ['ende'] },
  },
  /** Pipeline: kinds of steps with an icon `Step [ai]`. */
  pipelineTag: {
    external: { de: ['extern'] },
    ai: { de: ['ki'] },
    check: { de: ['pruefung', 'prüfung'] },
    new: { de: ['neu'] },
    legacy: { de: ['alt'] },
  },
  /** Bar chart: attribute `form`. */
  barsForm: {
    bars: { de: ['balken'] },
    columns: { de: ['säulen', 'saeulen'] },
    line: { de: ['linie'] },
    area: { de: ['fläche', 'flaeche'] },
  },
  /** Bar chart: attribute `scale`. */
  barsScale: {
    absolute: { de: ['absolut'] },
    share: { de: ['anteil'] },
  },
  /** Page list: fixed columns besides the keys from the front matter (`columns="number, title, status"`). */
  pageListColumn: {
    number: { de: ['nummer'] },
    title: { de: ['titel'] },
    path: { de: ['pfad'] },
    links: {},
  },
  /** Description files: `kind: block` marks a block (attributes + HTML) instead of a graph diagram. */
  specKind: {
    block: { de: ['baustein'] },
  },
  /** Block HTML: placeholder for the content between the tags, `{{content}}`. */
  blockPlaceholder: {
    content: { de: ['inhalt'] },
  },
  /** Filters in placeholders `{{value|filter}}` (blocks and page templates). */
  filter: {
    direction: { de: ['richtung'] },
    arrow: { de: ['pfeil'] },
    lower: { de: ['klein'] },
    upper: { de: ['gross'] },
    sparkline: { de: ['verlauf'] },
    number: { de: ['zahl'] },
    slug: {},
  },
  /** Words the filter `direction` returns for a trend (also CSS classes). */
  trendDirection: {
    up: { de: ['steigt'] },
    down: { de: ['fällt', 'faellt'] },
    same: { de: ['gleich'] },
  },
  /** Values of block attributes with their own look, e.g. `<kpi status="good">`, `<card tone="warning">` (also CSS classes). */
  tone: {
    good: { de: ['gut'] },
    warning: { de: ['warnung'] },
    bad: { de: ['schlecht'] },
    danger: { de: ['gefahr'] },
    success: { de: ['erfolg'] },
  },
  /** Page templates: placeholders `{{title}}`, `{{number}}`, `{{date}}`, `{{author}}`. */
  templatePlaceholder: {
    title: { de: ['titel'] },
    number: { de: ['nummer'] },
    date: { de: ['datum'] },
    author: { de: ['autor'] },
  },
  /** Status of pages (`status:` in the front matter). Only the first word counts (`Superseded by 3`). */
  status: {
    proposed: { de: ['vorgeschlagen'] },
    draft: { de: ['entwurf'] },
    open: { de: ['offen'] },
    idea: { de: ['idee'] },
    accepted: { de: ['angenommen', 'akzeptiert'] },
    active: { de: ['aktiv', 'gilt'] },
    rejected: { de: ['abgelehnt'] },
    deprecated: { de: ['veraltet'] },
    superseded: { de: ['abgelöst', 'abgeloest'] },
    obsolete: {},
    closed: { de: ['abgeschlossen'] },
  },
  /** Front matter keys with a label in the properties bar (keys without aliases are not listed here). */
  frontmatterKey: {
    date: { de: ['datum'] },
    participants: { de: ['teilnehmende'] },
    author: { de: ['autor'] },
  },
  /** Front matter `width:` of a page; wins over the setting editor.pageWidth */
  pageWidth: {
    readable: { de: ['lesbar'] },
    wide: { de: ['breit'] },
    full: { de: ['voll'] },
  },
} satisfies Record<string, KeywordGroup>;

export type KeywordGroupName = keyof typeof KEYWORDS;

const index = new Map<KeywordGroupName, Map<string, string>>();
function lookup(group: KeywordGroupName): Map<string, string> {
  let m = index.get(group);
  if (!m) {
    m = new Map();
    for (const [canon, langs] of Object.entries(KEYWORDS[group] as KeywordGroup)) {
      m.set(canon.toLowerCase(), canon);
      for (const aliases of Object.values(langs)) for (const a of aliases ?? []) m.set(a.toLowerCase(), canon);
    }
    index.set(group, m);
  }
  return m;
}

/** Canonical form of `word` in `group`, or undefined if it is no keyword of that group. */
export function canonicalKeyword(group: KeywordGroupName, word: string): string | undefined {
  return lookup(group).get(word.trim().toLowerCase());
}

/** Language whose spelling `word` uses ('en' for the canonical form), or undefined. */
export function keywordLang(group: KeywordGroupName, word: string): string | undefined {
  const w = word.trim().toLowerCase();
  for (const [canon, langs] of Object.entries(KEYWORDS[group] as KeywordGroup)) {
    if (canon.toLowerCase() === w) return 'en';
    for (const [lang, aliases] of Object.entries(langs)) if (aliases?.some((a) => a.toLowerCase() === w)) return lang;
  }
  return undefined;
}

/** Form of a canonical keyword to write in `lang` (falls back to the canonical English form). */
export function spellKeyword(group: KeywordGroupName, canonical: string, lang: string): string {
  const langs = (KEYWORDS[group] as KeywordGroup)[canonical];
  return langs?.[lang]?.[0] ?? canonical;
}

/** All accepted forms of a group (canonical and aliases), e.g. for completion or regular expressions. */
export function allKeywordForms(group: KeywordGroupName): string[] {
  return [...lookup(group).keys()];
}

/** Canonical form and all aliases of one keyword (empty if `canonical` is no keyword of `group`). */
export function keywordForms(group: KeywordGroupName, canonical: string): string[] {
  const langs = (KEYWORDS[group] as KeywordGroup)[canonical];
  if (!langs) return [];
  return [...new Set([canonical, ...Object.values(langs).flatMap((a) => [...(a ?? [])])])];
}
