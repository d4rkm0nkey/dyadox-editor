// Grid views: reading the shorthand without DOM (testable, also for `dyadox check`).
//   <story-map>  activity → step → story, releases as rows
//   <kanban>     cards by status in columns, status and assignees in the text
//   <journey>    phases as columns, any rows, number rows as mood curve
//   <matrix>     items with two values on two axes with four quadrants
//   <decisions>  decision table with a check for overlaps and gaps
// Keywords (story status, journey row names, words in conditions) are accepted in every language,
// see core/i18n/keywords.ts. Messages come in the UI language, labels in the diagram in the document language.
import { t, translate } from '../../core/i18n';
import { docLang, formatNumber, parseNumber } from '../../core/i18n/docLang';
import { canonicalKeyword, allKeywordForms } from '../../core/i18n/keywords';
import type { Change } from '../../core/mdTable';

export interface Line { text: string; indent: number; line: number }
export interface Problem { line: number; message: string }

/** Content lines without blank lines and comments, with indent and line number (from 0 in raw). */
export function contentLines(raw: string): Line[] {
  return raw.split('\n').map((l, i) => ({ text: l.trim(), indent: /^\s*/.exec(l)![0].replace(/\t/g, '  ').length, line: i }))
    .filter((l) => l.text && !l.text.startsWith('#') && !l.text.startsWith('//'));
}

const TAGS_RE = /\s*\[([^\]]*)\]\s*$/;
export function splitTags(s: string): { text: string; tags: string[] } {
  const m = TAGS_RE.exec(s);
  if (!m) return { text: s.trim(), tags: [] };
  return { text: s.slice(0, m.index).trim(), tags: m[1].split(',').map((t) => t.trim()).filter(Boolean) };
}

/**
 * Swaps the tag `from` for `to` in the last tag list `[…]` before the colon of a line ('' as `from` adds `to` in
 * front, '' as `to` removes `from`); without a list one is added. The rest of the line stays as written.
 */
function retag(line: string, from: string, to: string): string {
  const ci = line.indexOf(':');
  const head = ci >= 0 ? line.slice(0, ci) : line;
  const m = [...head.matchAll(/\s*\[([^\]]*)\]/g)].pop();
  const tags = m ? m[1].split(',').map((x) => x.trim()).filter(Boolean) : [];
  const i = from ? tags.indexOf(from) : -1;
  if (i >= 0) { if (to) tags[i] = to; else tags.splice(i, 1); } else if (to) tags.unshift(to);
  const list = tags.length ? ` [${tags.join(', ')}]` : '';
  return (m ? head.slice(0, m.index) + list + head.slice(m.index! + m[0].length) : head.trimEnd() + list) + (ci >= 0 ? line.slice(ci) : '');
}

/** "Name [tags]: description" */
export function splitEntry(t: string): { name: string; tags: string[]; desc: string } {
  const ci = t.indexOf(':');
  const head = splitTags(ci >= 0 ? t.slice(0, ci) : t);
  return { name: head.text, tags: head.tags, desc: ci >= 0 ? t.slice(ci + 1).trim() : '' };
}

/** Indent levels 0, 1, 2 … from the indents actually used. */
function levels(lines: Line[]): Map<number, number> {
  const ind = [...new Set(lines.map((l) => l.indent))].sort((a, b) => a - b);
  return new Map(ind.map((v, i) => [v, i]));
}

/** "a=Text, b=Text" or "a, b" → ordered list of key and label */
export function parseKeyList(s: string | undefined): { key: string; label: string }[] {
  if (!s) return [];
  return s.split(',').map((p) => p.trim()).filter(Boolean).map((p) => {
    const eq = p.indexOf('=');
    return eq >= 0 ? { key: p.slice(0, eq).trim(), label: p.slice(eq + 1).trim() } : { key: p, label: p.toUpperCase() === p ? p : p.charAt(0).toUpperCase() + p.slice(1) };
  });
}

// ---------------------------------------------------------------------------------------------
// Story Map

/** Status tags of a story in canonical form; German aliases in core/i18n/keywords.ts (`storyStatus`). */
export const STORY_STATUS = ['done', 'in-progress', 'risk'] as const;
/** Canonical status of a story tag (`fertig` → `done`), or undefined. */
export const storyStatus = (tag: string) => canonicalKeyword('storyStatus', tag);
export interface Story { name: string; desc: string; tags: string[]; release: string; line: number }
export interface StoryStep { name: string; desc: string; stories: Story[]; line: number }
export interface StoryActivity { name: string; desc: string; steps: StoryStep[]; line: number }
export interface StoryMap { activities: StoryActivity[]; releases: { key: string; label: string }[]; errors: Problem[] }

/** Stories without a release kind end up here (last row). */
export const NO_RELEASE = '';

export function parseStoryMap(raw: string, attrs: Record<string, string> = {}): StoryMap {
  const lines = contentLines(raw);
  const lv = levels(lines);
  const declared = parseKeyList(attrs.releases);
  const known = new Set(declared.map((r) => r.key));
  const seen: string[] = [];
  const map: StoryMap = { activities: [], releases: [], errors: [] };
  for (const l of lines) {
    const level = lv.get(l.indent)!;
    const e = splitEntry(l.text);
    if (level === 0) { map.activities.push({ name: e.name, desc: e.desc, steps: [], line: l.line }); continue; }
    const act = map.activities[map.activities.length - 1];
    if (!act) { map.errors.push({ line: l.line, message: t('views.storyMapNeedsActivity') }); continue; }
    if (level === 1) { act.steps.push({ name: e.name, desc: e.desc, stories: [], line: l.line }); continue; }
    const step = act.steps[act.steps.length - 1];
    if (!step) { map.errors.push({ line: l.line, message: t('views.storyMapNeedsStep', { name: e.name }) }); continue; }
    if (level > 2) { map.errors.push({ line: l.line, message: t('views.storyMapTooDeep') }); continue; }
    // release = first kind that is no status (or that is listed in releases="…")
    const release = e.tags.find((x) => (known.size ? known.has(x) : !storyStatus(x))) ?? NO_RELEASE;
    if (release && !known.has(release) && !seen.includes(release)) seen.push(release);
    step.stories.push({ name: e.name, desc: e.desc, tags: e.tags, release, line: l.line });
  }
  map.releases = [...declared, ...seen.filter((k) => !known.has(k)).map((k) => parseKeyList(k)[0])];
  if (map.activities.some((a) => a.steps.some((s) => s.stories.some((st) => st.release === NO_RELEASE)))) map.releases.push({ key: NO_RELEASE, label: translate(docLang(), 'views.storyMapNoRelease') });
  return map;
}

/**
 * Moves the story in `line` to the step in `stepLine` and into `release`: its release tag changes and, for another
 * step, the line moves behind the last story of that step.
 */
export function moveStory(raw: string, attrs: Record<string, string>, line: number, stepLine: number, release: string): string {
  const steps = parseStoryMap(raw, attrs).activities.flatMap((a) => a.steps);
  const story = steps.flatMap((s) => s.stories).find((s) => s.line === line);
  const step = steps.find((s) => s.line === stepLine);
  if (!story || !step) return raw;
  const lines = raw.split('\n');
  const text = retag(lines[line], story.release, release);
  if (step.stories.includes(story)) { lines[line] = text; return lines.join('\n'); }
  const after = (step.stories[step.stories.length - 1] ?? step).line;
  lines.splice(after + 1, 0, text);
  lines.splice(line > after ? line + 1 : line, 1);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Kanban

export interface KanbanCard { name: string; desc: string; tags: string[]; who: string[]; column: string; line: number }
export interface KanbanColumn { key: string; label: string; cards: KanbanCard[] }

const WHO_RE = /(?:^|\s)@([^\s@[\]:,]+)/gu;

/**
 * One card per line: "Card [status] @who: description". The status picks the column, so moving a card changes
 * only its tag. `columns="…"` sets order and names; without it the columns follow the text. Cards without a
 * known status go to the first column.
 */
export function parseKanban(raw: string, attrs: Record<string, string> = {}): KanbanColumn[] {
  const declared = parseKeyList(attrs.columns);
  const known = new Set(declared.map((c) => c.key));
  const cards: KanbanCard[] = [];
  for (const l of contentLines(raw)) {
    const ci = l.text.indexOf(':');
    const head = ci >= 0 ? l.text.slice(0, ci) : l.text;
    const who = [...head.matchAll(WHO_RE)].map((m) => m[1]);
    const e = splitTags(head.replace(WHO_RE, ''));
    const column = e.tags.find((x) => !known.size || known.has(x)) ?? '';
    cards.push({ name: e.text, desc: ci >= 0 ? l.text.slice(ci + 1).trim() : '', tags: e.tags, who, column, line: l.line });
  }
  const seen = [...new Set(cards.map((c) => c.column))].filter((k) => k && !known.has(k));
  const columns: KanbanColumn[] = [...declared, ...seen.map((k) => parseKeyList(k)[0])].map((c) => ({ ...c, cards: [] }));
  if (!columns.length) columns.push({ key: '', label: '', cards: [] });
  for (const c of cards) (columns.find((x) => x.key === c.column) ?? columns[0]).cards.push(c);
  return columns;
}

/** Moves the card in `line` to the column `column`: only its status tag changes. */
export function moveKanbanCard(raw: string, attrs: Record<string, string>, line: number, column: string): string {
  const card = parseKanban(raw, attrs).flatMap((c) => c.cards).find((c) => c.line === line);
  if (!card) return raw;
  const lines = raw.split('\n');
  lines[line] = retag(lines[line], card.column, column);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Customer Journey

export interface JourneyPhase { name: string; desc: string; cells: Map<string, string[]>; line: number }
export interface JourneyRow { name: string; numeric: boolean; tone: 'neutral' | 'good' | 'bad' }
export interface Journey { phases: JourneyPhase[]; rows: JourneyRow[]; errors: Problem[] }

/** Does a row name contain one of the forms of a journey row keyword (`Pain points`, `Schmerz`)? */
const rowIs = (name: string, canonical: string) => {
  const n = name.toLowerCase();
  return allKeywordForms('journeyRow').some((f) => n.includes(f) && canonicalKeyword('journeyRow', f) === canonical);
};
/** Tone of a row from its name: pain/problem → bad, opportunity/idea → good. */
export const rowTone = (name: string): JourneyRow['tone'] => (rowIs(name, 'pain') ? 'bad' : rowIs(name, 'opportunity') ? 'good' : 'neutral');

export function parseJourney(raw: string): Journey {
  const lines = contentLines(raw);
  const lv = levels(lines);
  const j: Journey = { phases: [], rows: [], errors: [] };
  const rowNames: string[] = [];
  for (const l of lines) {
    const level = lv.get(l.indent)!;
    if (level === 0) { const e = splitEntry(l.text); j.phases.push({ name: e.name, desc: e.desc, cells: new Map(), line: l.line }); continue; }
    const ph = j.phases[j.phases.length - 1];
    if (!ph) { j.errors.push({ line: l.line, message: t('views.journeyNeedsPhase') }); continue; }
    const ci = l.text.indexOf(':');
    if (ci < 0) { j.errors.push({ line: l.line, message: t('views.journeyNeedsColon', { text: l.text }) }); continue; }
    const row = l.text.slice(0, ci).trim(), val = l.text.slice(ci + 1).trim();
    if (!rowNames.includes(row)) rowNames.push(row);
    ph.cells.set(row, [...(ph.cells.get(row) ?? []), val]);
  }
  j.rows = rowNames.map((name) => {
    const vals = j.phases.flatMap((p) => p.cells.get(name) ?? []);
    const numeric = vals.length > 0 && vals.every((v) => parseNumber(v) !== null);
    return { name, numeric, tone: rowTone(name) };
  });
  return j;
}

// ---------------------------------------------------------------------------------------------
// 2×2 matrix

export interface MatrixItem { name: string; x: number; y: number; tags: string[]; note: string; line: number }
export interface Matrix { items: MatrixItem[]; max: number; errors: Problem[] }

export function parseMatrix(raw: string, attrs: Record<string, string> = {}): Matrix {
  const max = parseNumber(attrs.max ?? '') ?? 10;
  const m: Matrix = { items: [], max, errors: [] };
  for (const l of contentLines(raw)) {
    const ci = l.text.lastIndexOf(':');
    if (ci < 0) { m.errors.push({ line: l.line, message: t('views.matrixMissingValues', { text: l.text }) }); continue; }
    const head = splitTags(l.text.slice(0, ci));
    const rest = splitTags(l.text.slice(ci + 1));
    const tags = [...head.tags, ...rest.tags];
    const mm = /^([-+−]?[\d.,]+)\s*[;/]\s*([-+−]?[\d.,]+)\s*(?:[–\-·]\s*(.*))?$/.exec(rest.text.replace(/(\d),\s+(?=[-+−]?\d)/, '$1; '));
    const x = mm ? parseNumber(mm[1]) : null, y = mm ? parseNumber(mm[2]) : null;
    if (x === null || y === null) { m.errors.push({ line: l.line, message: t('views.matrixTwoNumbers', { name: head.text }) }); continue; }
    if (x < 0 || y < 0 || x > max || y > max) m.errors.push({ line: l.line, message: t('views.matrixOutOfRange', { name: head.text, max }) });
    m.items.push({ name: head.text, x: Math.max(0, Math.min(max, x)), y: Math.max(0, Math.min(max, y)), tags, note: mm?.[3]?.trim() ?? '', line: l.line });
  }
  return m;
}

/** Writes new values into the line of an entry: only the two numbers change, separator, note and kinds stay. */
export function setMatrixValues(raw: string, line: number, x: number, y: number): string {
  const lines = raw.split('\n');
  const l = lines[line], ci = l.lastIndexOf(':');
  const f = (v: number) => formatNumber(v, { maximumFractionDigits: 3, useGrouping: false });
  lines[line] = l.slice(0, ci + 1) + l.slice(ci + 1).replace(/^(\s*)[-+−]?[\d.,]*\d(\s*(?:[;/]|,\s)\s*)[-+−]?\d(?:[\d.,]*\d)?/, (_, a, sep) => a + f(x) + sep + f(y));
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Decision table

/** Condition of an input cell: any, list of values (also negated) or number range. */
export type Cond =
  | { kind: 'any' }
  | { kind: 'set'; values: string[]; negate: boolean }
  | { kind: 'range'; lo: number; loInc: boolean; hi: number; hiInc: boolean };

export interface DecisionRule { cells: string[]; conds: Cond[]; outputs: string[]; line: number; no: number }
export interface DecisionTable {
  /** line of the header row (-1 without a table) */
  headLine: number;
  inputs: string[]; outputs: string[]; numeric: boolean[];
  rules: DecisionRule[];
  errors: Problem[];
  /** overlaps and gaps (no syntax errors) */
  findings: { kind: 'conflict' | 'duplicate' | 'gap'; message: string; line: number; rules: number[] }[];
  policy: 'unique' | 'first';
}

const OUT_RE = /^(→|->|=>)\s*/;
const num = (s: string) => parseNumber(s.replace(/[^\d.,+\-−]+$/, '').trim());
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Alternation of all forms of a keyword (`egal|any`), for regular expressions. */
const forms = (group: 'decisionWord' | 'rangeTo', canonical?: string) =>
  allKeywordForms(group).filter((f) => !canonical || canonicalKeyword(group, f) === canonical).map(escRe).join('|');
const isAny = (c: string) => !c || c === '-' || c === '–' || c === '*' || canonicalKeyword('decisionWord', c) === 'any';

export function parseCond(cell: string, numeric: boolean): Cond | null {
  const c = cell.trim();
  if (isAny(c)) return { kind: 'any' };
  if (numeric) {
    const cmp = /^(<=|>=|≤|≥|<|>|=)\s*(.+)$/.exec(c);
    if (cmp) {
      const v = num(cmp[2]);
      if (v === null) return null;
      switch (cmp[1]) {
        case '<': return { kind: 'range', lo: -Infinity, loInc: false, hi: v, hiInc: false };
        case '<=': case '≤': return { kind: 'range', lo: -Infinity, loInc: false, hi: v, hiInc: true };
        case '>': return { kind: 'range', lo: v, loInc: false, hi: Infinity, hiInc: false };
        case '>=': case '≥': return { kind: 'range', lo: v, loInc: true, hi: Infinity, hiInc: false };
        default: return { kind: 'range', lo: v, loInc: true, hi: v, hiInc: true };
      }
    }
    const rg = new RegExp(`^(.+?)\\s*(?:\\.\\.|–|${forms('rangeTo')})\\s*(.+)$`, 'i').exec(c);
    if (rg) {
      const a = num(rg[1]), b = num(rg[2]);
      if (a === null || b === null || a > b) return null;
      return { kind: 'range', lo: a, loInc: true, hi: b, hiInc: true };
    }
    const v = num(c);
    return v === null ? null : { kind: 'range', lo: v, loInc: true, hi: v, hiInc: true };
  }
  const neg = new RegExp(`^(${forms('decisionWord', 'not')}|!=|≠)\\s*(.+)$`, 'i').exec(c);
  const list = (neg ? neg[2] : c).split(new RegExp(`\\s*(?:,|\\b(?:${forms('decisionWord', 'or')})\\b)\\s*`, 'i')).map((v) => v.trim()).filter(Boolean);
  return { kind: 'set', values: list, negate: !!neg };
}

/** Does the cell look like a number condition? (decides whether a column is numeric) */
const looksNumeric = (cell: string) => {
  const c = cell.trim();
  if (isAny(c)) return null;
  return /^(<=|>=|≤|≥|<|>|=)\s*[-+−]?\d/.test(c) || new RegExp(`^[-+−]?[\\d.,]+\\s*\\S{0,3}\\s*(\\.\\.|–|${forms('rangeTo')})\\s*[-+−]?[\\d.,]+`, 'i').test(c) || /^[-+−]?\d[\d.,]*\s*\S{0,3}$/.test(c);
};

function matches(c: Cond, v: string | number): boolean {
  if (c.kind === 'any') return true;
  if (c.kind === 'set') { const hit = c.values.some((x) => x.toLowerCase() === String(v).toLowerCase()); return c.negate ? !hit : hit; }
  const n = v as number;
  return (c.loInc ? n >= c.lo : n > c.lo) && (c.hiInc ? n <= c.hi : n < c.hi);
}

/** Representative values per column: all named values (text) or bounds and points in between (numbers). */
function samples(conds: Cond[], numeric: boolean): (string | number)[] {
  if (!numeric) {
    const vals = new Set<string>();
    for (const c of conds) if (c.kind === 'set') c.values.forEach((v) => vals.add(v));
    // "not X" needs a value that is named nowhere
    if (conds.some((c) => c.kind === 'set' && c.negate)) vals.add(OTHER_VALUE);
    return vals.size ? [...vals] : [ANY_VALUE];
  }
  const b = [...new Set(conds.flatMap((c) => (c.kind === 'range' ? [c.lo, c.hi] : [])).filter(Number.isFinite))].sort((x, y) => x - y);
  if (!b.length) return [0];
  const out: number[] = [b[0] - 1];
  b.forEach((v, i) => { out.push(v); if (i < b.length - 1) out.push((v + b[i + 1]) / 2); });
  out.push(b[b.length - 1] + 1);
  return out;
}

/** Placeholders for sample values that are not in the table (named in messages). */
const OTHER_VALUE = '\u0000other';
const ANY_VALUE = '\u0000any';

function describe(col: string, v: string | number, numeric: boolean, all: (string | number)[]): string {
  if (v === OTHER_VALUE) return `${col} = ${t('views.decisionsOtherValue')}`;
  if (v === ANY_VALUE) return `${col} = ${t('views.decisionsAnyValue')}`;
  if (!numeric) return `${col} = ${v}`;
  // number in words via the neighboring bounds: "amount between 50 and 100"
  const bounds = all.filter((x, i) => i % 2 === 1) as number[];
  const n = v as number;
  const f = (x: number) => formatNumber(x);
  if (bounds.includes(n)) return `${col} = ${f(n)}`;
  const lower = bounds.filter((x) => x < n).pop(), upper = bounds.find((x) => x > n);
  if (lower === undefined) return `${col} < ${f(upper!)}`;
  if (upper === undefined) return `${col} > ${f(lower)}`;
  return t('views.decisionsBetween', { col, lower: f(lower), upper: f(upper) });
}

const MAX_COMBOS = 20000;

export function parseDecisions(raw: string, attrs: Record<string, string> = {}): DecisionTable {
  const rows = contentLines(raw).filter((l) => l.text.startsWith('|'));
  const cellsOf = (t: string) => t.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());
  const policy = attrs.policy === 'first' ? 'first' : 'unique';
  const tbl: DecisionTable = { headLine: rows[0]?.line ?? -1, inputs: [], outputs: [], numeric: [], rules: [], errors: [], findings: [], policy };
  if (!rows.length) { tbl.errors.push({ line: 0, message: t('views.decisionsEmpty') }); return tbl; }
  const head = cellsOf(rows[0].text);
  const outAt = head.findIndex((h) => OUT_RE.test(h));
  if (outAt < 0) { tbl.errors.push({ line: rows[0].line, message: t('views.decisionsNoOutput') }); return tbl; }
  if (head.slice(outAt).some((h) => !OUT_RE.test(h))) tbl.errors.push({ line: rows[0].line, message: t('views.decisionsOrder') });
  tbl.inputs = head.slice(0, outAt);
  tbl.outputs = head.slice(outAt).map((h) => h.replace(OUT_RE, ''));
  // skip the separator row |---| under the header (a later row of only "-" and spaces is a rule)
  const body = rows.slice(/^\|[\s:|-]+\|?$/.test(rows[1]?.text ?? '') ? 2 : 1);
  const cells = body.map((r) => cellsOf(r.text));
  body.forEach((r, i) => { if (cells[i].length !== head.length) tbl.errors.push({ line: r.line, message: t('views.decisionsColumnCount', { found: cells[i].length, expected: head.length }) }); });
  // a column is numeric if all filled cells look like numbers
  tbl.numeric = tbl.inputs.map((_, c) => {
    const v = cells.map((row) => looksNumeric(row[c] ?? '')).filter((x) => x !== null);
    return v.length > 0 && v.every(Boolean);
  });
  body.forEach((r, i) => {
    if (cells[i].length !== head.length) return;
    const conds: Cond[] = [];
    for (let c = 0; c < tbl.inputs.length; c++) {
      const cond = parseCond(cells[i][c], tbl.numeric[c]);
      if (!cond) { tbl.errors.push({ line: r.line, message: t('views.decisionsInvalidCondition', { cell: cells[i][c], column: tbl.inputs[c] }) }); return; }
      conds.push(cond);
    }
    tbl.rules.push({ cells: cells[i], conds, outputs: cells[i].slice(outAt), line: r.line, no: tbl.rules.length + 1 });
  });
  if (!tbl.errors.length) check(tbl);
  return tbl;
}

/**
 * Changes the table of a decision table with steps of core/mdTable. Rows are counted as lines from the header; other
 * lines in between (comments) are left out of the steps and stay where they are, like the text around the table.
 */
export function editDecisions(raw: string, ...steps: ((table: string) => Change[])[]): string {
  const rows = contentLines(raw).filter((l) => l.text.startsWith('|'));
  if (!rows.length) return raw;
  const lines = raw.split('\n'), first = rows[0].line, n = rows[rows.length - 1].line - first + 1;
  const other = new Map<number, string>();
  const table = lines.slice(first, first + n).map((l, i) => (l.trim().startsWith('|') ? l : (other.set(i, l), ''))).join('\n');
  const out = steps.reduce((tb, step) => step(tb).sort((x, y) => y.from - x.from).reduce((acc, c) => acc.slice(0, c.from) + c.insert + acc.slice(c.to), tb), table);
  lines.splice(first, n, ...out.split('\n').map((l, i) => other.get(i) ?? l));
  return lines.join('\n');
}

function check(tbl: DecisionTable) {
  if (!tbl.rules.length || !tbl.inputs.length) return;
  const cols = tbl.inputs.map((_, c) => samples(tbl.rules.map((r) => r.conds[c]), tbl.numeric[c]));
  const combos = cols.reduce((n, c) => n * c.length, 1);
  if (combos > MAX_COMBOS) {
    tbl.findings.push({ kind: 'gap', line: tbl.rules[0].line, rules: [], message: t('views.decisionsTooMany', { count: formatNumber(combos) }) });
    return;
  }
  const gaps: string[] = [];
  const pairs = new Map<string, { a: DecisionRule; b: DecisionRule; same: boolean; example: string }>();
  const idx = cols.map(() => 0);
  for (let k = 0; k < combos; k++) {
    const point = idx.map((i, c) => cols[c][i]);
    const hit = tbl.rules.filter((r) => r.conds.every((cond, c) => matches(cond, point[c])));
    const text = () => point.map((v, c) => describe(tbl.inputs[c], v, tbl.numeric[c], cols[c])).join(', ');
    if (!hit.length && gaps.length < 5) gaps.push(text());
    if (tbl.policy === 'unique') {
      for (let a = 0; a < hit.length; a++) for (let b = a + 1; b < hit.length; b++) {
        const key = `${hit[a].no}-${hit[b].no}`;
        if (!pairs.has(key)) pairs.set(key, { a: hit[a], b: hit[b], same: hit[a].outputs.join('|') === hit[b].outputs.join('|'), example: text() });
      }
    }
    for (let c = idx.length - 1; c >= 0; c--) { if (++idx[c] < cols[c].length) break; idx[c] = 0; }
  }
  for (const { a, b, same, example } of pairs.values()) {
    tbl.findings.push(same
      ? { kind: 'duplicate', line: b.line, rules: [a.no, b.no], message: t('views.decisionsDuplicate', { a: a.no, b: b.no, example }) }
      : { kind: 'conflict', line: b.line, rules: [a.no, b.no], message: t('views.decisionsConflict', { a: a.no, b: b.no, example }) });
  }
  for (const g of gaps) tbl.findings.push({ kind: 'gap', line: tbl.rules[tbl.rules.length - 1].line, rules: [], message: t('views.decisionsGap', { example: g }) });
}
