// Timeline: shorthand ↔ model, and minimal text edits for the editor.
//
//   == Operations ==                    lane (like sections in the sequence diagram)
//   Call center pilot [done]: Jan–Mar   item with time range and status
//     Ad-hoc support at peaks           indented below: details (one line per point)
//   Campaign: 15 Jun – 15 Jul           day precision works too
//   ◆ Portal go-live: Jun               milestone (also "* Name: Jun")
//   Call center pilot -> Campaign       dependency (chains like "A -> B -> C" too)
//
// The Gantt chart (<gantt>) reads the same shorthand, it only draws it differently (timeline.ts).
//
// Months: 3, 03, Mar, March, 2027-03, Mar 2027, Q2, 2027-Q2 (German aliases from core/i18n/keywords.ts).
// Days: 15 Jun, Jun 15, 15. Jun, 15 June 2027, Jun 15, 2027, 15.06., 15.06.2027, 2026-06-15.
// Ranges: "Jan–Mar", "Jan to Mar", "01-03", "Q1 to Q2", "2026-11 .. 2027-02", "15 Jun – 15 Jul"; a single
// month, day or quarter works too.
//
// Internally a time is a position in months: year*12 + (month-1) + (day-1)/days_in_month.
// An item runs from `start` (inclusive) to `end` (exclusive). Month values lie on whole numbers,
// day values in between.
//
// Keywords (month names, "to", status tags) are accepted in every language. When writing, the
// language the block already uses is kept (RangeStyle.lang, TlModel.lang), otherwise the document language.
import { KEYWORDS, canonicalKeyword, keywordLang, spellKeyword, allKeywordForms, type KeywordGroupName } from '../../core/i18n/keywords';
import { docLang } from '../../core/i18n/docLang';
import { t, translate } from '../../core/i18n';
import { lineNumber } from '../../core/scan';

export interface TlItem {
  kind: 'bar' | 'milestone';
  name: string;
  tags: string[];
  start: number;
  end: number;
  details: string[];
  line: number;         // line of the item in the raw text
  last: number;         // last line that belongs to it (details)
  lane: number;         // index of the lane, -1 = before the first lane (applies to all)
  style: RangeStyle;
  rangeText: string;
}

export interface TlLane { name: string; line: number }

/** Dependency "A -> B" between items (indexes); `late` if B starts before A ends. */
export interface TlDep { from: number; to: number; line: number; late: boolean }

export interface TlModel {
  lanes: TlLane[];
  items: TlItem[];
  deps: TlDep[];
  /** `message` with line prefix for display, `text` without it (for `validate`) */
  errors: { line: number; message: string; text: string }[];
  /** Planning conflicts ("B starts before A ends"): no format error, a warning in `dyadox check` */
  warnings: { line: number; text: string }[];
  baseYear: number;
  /** Keyword language the block uses (month names, "to", status tags), undefined if not recognizable */
  lang?: string;
}

type MonthKind = 'num' | 'name' | 'quarter';
type DayKind = 'day' | 'dnum' | 'diso';
/** How a day with a month name is written: `15. Jun` (dot), `15 Jun` (plain), `Jun 15` (monthFirst) */
export type DayForm = 'dot' | 'plain' | 'monthFirst';
export interface RangeStyle {
  kind: MonthKind | DayKind;
  withYear: boolean;
  sep: string;
  /** keyword language of the written range (month names, "to"); undefined if neutral (e.g. "Jan–Feb", "01-03") */
  lang?: string;
  /** form of days with a month name, if the range has one */
  dayForm?: DayForm;
}

const MONTHS = Object.keys(KEYWORDS.month);
const MONTHS_LONG = Object.keys(KEYWORDS.monthLong);
const EPS = 1e-6;

/** Short month name in a language (document language by default), e.g. "Mar" or its German alias. */
export const monthName = (m: number, lang = docLang()) => spellKeyword('month', MONTHS[((Math.floor(m) % 12) + 12) % 12], lang);
export const yearOf = (m: number) => Math.floor(Math.floor(m + EPS) / 12);
export const monthIndex = (year: number, month1: number) => year * 12 + month1 - 1;
/** Days in the month with index m. */
export const daysIn = (m: number) => { const i = Math.floor(m + EPS); return new Date(Date.UTC(Math.floor(i / 12), (i % 12) + 1, 0)).getUTCDate(); };
export const isMonthEdge = (p: number) => Math.abs(p - Math.round(p)) < EPS;
/** Position of the start of a day. */
export const dayPos = (year: number, month1: number, day: number) => { const m = monthIndex(year, month1); return m + (day - 1) / daysIn(m); };
/** Day that starts at position p (or that contains p). */
export function dateAt(p: number): { m: number; d: number } {
  let m = Math.floor(p + EPS);
  let d = Math.floor((p - m) * daysIn(m) + EPS) + 1;
  if (d > daysIn(m)) { m++; d = 1; }
  return { m, d };
}
/** Round to the nearest start of a day. */
export function snapDay(p: number): number {
  const m = Math.floor(p);
  return m + Math.round((p - m) * daysIn(m)) / daysIn(m);
}
/** Position of the following day (end of a one-day item). */
export const nextDay = (p: number) => { const { m, d } = dateAt(p); return m + d / daysIn(m); };
/** Start of the last included day before `end`. */
export function lastDay(end: number): number {
  const m = Math.floor(end - EPS);
  const n = Math.round((end - m) * daysIn(m));
  return m + (n - 1) / daysIn(m);
}
/** Date as YYYY-MM-DD (for date fields). */
export function isoOf(p: number): string {
  const { m, d } = dateAt(p);
  return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Days since 1970 for the day that starts at position p. */
export function toDays(p: number): number { const { m, d } = dateAt(snapDay(p)); return Date.UTC(Math.floor(m / 12), m % 12, d) / 864e5; }
/** Position of day n (days since 1970). */
export function fromDays(n: number): number { const t = new Date(Math.round(n) * 864e5); return dayPos(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
/** Like toDays, but with the part of the day: positions on an axis on which every day is equally wide. */
export function dayNumber(p: number): number { const m = Math.floor(p + EPS); return Date.UTC(Math.floor(m / 12), m % 12, 1) / 864e5 + Math.max(0, p - m) * daysIn(m); }
/** Inverse of dayNumber. */
export function atDayNumber(n: number): number { const d = Math.floor(n + EPS); const t = new Date(d * 864e5); return monthIndex(t.getUTCFullYear(), t.getUTCMonth() + 1) + (t.getUTCDate() - 1 + Math.max(0, n - d)) / daysIn(monthIndex(t.getUTCFullYear(), t.getUTCMonth() + 1)); }
/** Day of the week of day n (days since 1970): 0 = Monday … 6 = Sunday. */
export const weekday = (n: number) => (((n + 3) % 7) + 7) % 7;
/** Position of today. */
export const today = (now = new Date()) => dayPos(now.getFullYear(), now.getMonth() + 1, now.getDate());
/** Position from YYYY-MM-DD; null for an invalid value. */
export function fromIso(v: string): number | null { const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); return r ? dayPos(+r[1], +r[2], +r[3]) : null; }

/**
 * Language a keyword spelling belongs to; undefined if English and German spell it the same
 * (e.g. "Jan", "April"), because then it says nothing about the block.
 */
function wordLang(group: KeywordGroupName, canonical: string, word: string): string | undefined {
  const lang = keywordLang(group, word);
  if (lang === 'en' && spellKeyword(group, canonical, 'de').toLowerCase() === word.toLowerCase()) return undefined;
  return lang;
}

/** Month index 0–11 of a month word (short, long or a prefix of a long name) and its language. */
function monthWord(w: string): { i: number; lang?: string } {
  for (const [group, names] of [['month', MONTHS], ['monthLong', MONTHS_LONG]] as const) {
    const c = canonicalKeyword(group, w);
    if (c) return { i: names.indexOf(c), lang: wordLang(group, c, w) };
  }
  if (w.length >= 3) {
    const full = allKeywordForms('monthLong').find((f) => f.startsWith(w));
    const c = full && canonicalKeyword('monthLong', full);
    if (c) return { i: MONTHS_LONG.indexOf(c), lang: wordLang('monthLong', c, full) };
  }
  return { i: -1 };
}

export interface ParsedPoint { start: number; end: number; kind: RangeStyle['kind']; withYear: boolean; lang?: string; dayForm?: DayForm }

/** Reads a point in time as a span [start, end): a month, a quarter or a day. */
export function parsePoint(s: string, baseYear: number): ParsedPoint | null {
  const t0 = s.trim().toLowerCase();
  let r: RegExpExecArray | null;
  const day = (y: number, mo: number, d: number, kind: DayKind, withYear: boolean, extra: Pick<ParsedPoint, 'lang' | 'dayForm'> = {}) => {
    if (mo < 1 || mo > 12 || d < 1 || d > daysIn(monthIndex(y, mo))) return null;
    const p = dayPos(y, mo, d);
    return { start: p, end: nextDay(p), kind, withYear, ...extra };
  };
  if ((r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t0))) return day(+r[1], +r[2], +r[3], 'diso', true);
  if ((r = /^(\d{1,2})\.(\d{1,2})\.(\d{4})?$/.exec(t0))) return day(r[3] ? +r[3] : baseYear, +r[2], +r[1], 'dnum', !!r[3]);
  // "15. Jun" (German), "15 Jun" (English), optionally with year
  if ((r = /^(\d{1,2})(\.?)\s*(\p{L}+)\.?(?:\s+(\d{4}))?$/u.exec(t0))) {
    const mw = monthWord(r[3]);
    const dayForm: DayForm = r[2] ? 'dot' : 'plain';
    const lang = mw.lang ?? (r[2] ? 'de' : 'en');
    return mw.i < 0 ? null : day(r[4] ? +r[4] : baseYear, mw.i + 1, +r[1], 'day', !!r[4], { lang, dayForm });
  }
  // "Jun 15", "Jun 15, 2027" (English)
  if ((r = /^(\p{L}+)\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/u.exec(t0))) {
    const mw = monthWord(r[1]);
    return mw.i < 0 ? null : day(r[3] ? +r[3] : baseYear, mw.i + 1, +r[2], 'day', !!r[3], { lang: mw.lang ?? 'en', dayForm: 'monthFirst' });
  }
  const t = t0.replace(/\.$/, '');
  const month = (m: number, kind: MonthKind, withYear: boolean, len = 1, lang?: string) => ({ start: m, end: m + len, kind, withYear, lang });
  const q = (y: number, n: number, withYear: boolean) => (n >= 1 && n <= 4 ? month(y * 12 + (n - 1) * 3, 'quarter', withYear, 3) : null);
  if ((r = /^q([1-4])$/.exec(t))) return q(baseYear, +r[1], false);
  if ((r = /^(\d{4})[-/ ]?q([1-4])$/.exec(t)) || (r = /^q([1-4])[ /](\d{4})$/.exec(t))) {
    const [y, n] = r[1].length === 4 ? [+r[1], +r[2]] : [+r[2], +r[1]];
    return q(y, n, true);
  }
  if ((r = /^(\d{1,2})$/.exec(t))) return +r[1] >= 1 && +r[1] <= 12 ? month(monthIndex(baseYear, +r[1]), 'num', false) : null;
  if ((r = /^(\d{4})-(\d{1,2})$/.exec(t))) return +r[2] >= 1 && +r[2] <= 12 ? month(monthIndex(+r[1], +r[2]), 'num', true) : null;
  if ((r = /^(\d{1,2})\/(\d{4})$/.exec(t))) return +r[1] >= 1 && +r[1] <= 12 ? month(monthIndex(+r[2], +r[1]), 'num', true) : null;
  if ((r = /^(\p{L}+)\.?(?:\s+(\d{4}))?$/u.exec(t))) {
    const mw = monthWord(r[1]);
    return mw.i < 0 ? null : month(monthIndex(r[2] ? +r[2] : baseYear, mw.i + 1), 'name', !!r[2], 1, mw.lang);
  }
  return null;
}

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let sepRe: RegExp | null = null;
/** Separators: "–", "—", ".." with or without spaces, " - " and the word "to" in every language (" bis "). */
function sepRegExp(): RegExp {
  sepRe ??= new RegExp(`\\s*(–|—|\\.\\.)\\s*|\\s+(${[...allKeywordForms('rangeTo').map(escRe), '-'].join('|')})\\s+`, 'i');
  return sepRe;
}

/** Is `sep` a word separator like " to " or " bis "? */
const isWordSep = (sep: string) => canonicalKeyword('rangeTo', sep) !== undefined;

export function parseRange(s: string, baseYear: number): { start: number; end: number; style: RangeStyle } | null {
  const t = s.trim();
  let a: string, b: string | undefined, sep = '–';
  let sepLang: string | undefined;
  const short = /^(\d{1,2})-(\d{1,2})$/.exec(t);
  const sm = sepRegExp().exec(t);
  if (short) { a = short[1]; b = short[2]; sep = '-'; }
  else if (sm) {
    a = t.slice(0, sm.index); b = t.slice(sm.index + sm[0].length);
    if (sm[2] && sm[2] !== '-') { sep = ` ${sm[2]} `; sepLang = keywordLang('rangeTo', sm[2]); }
    else sep = sm[0].trim() === '-' ? ' - ' : sm[0].trim() === '–' && /\s/.test(sm[0]) ? ' – ' : sm[0].trim();
  }
  else a = t;
  const styleOf = (p1: ParsedPoint, p2?: ParsedPoint): RangeStyle => {
    const style: RangeStyle = { kind: p1.kind, withYear: p1.withYear || !!p2?.withYear, sep };
    const lang = p1.lang ?? p2?.lang ?? sepLang;
    if (lang) style.lang = lang;
    const dayForm = p1.dayForm ?? p2?.dayForm;
    if (dayForm) style.dayForm = dayForm;
    return style;
  };
  if (b === undefined) {
    const p = parsePoint(a, baseYear);
    return p ? { start: p.start, end: p.end, style: styleOf(p) } : null;
  }
  const bb = b;
  const attempt = (year: number) => {
    const p1 = parsePoint(a, year);
    if (!p1) return null;
    // "Nov 2026 – Feb": an end without year belongs to the year of the start or the one after
    const y1 = yearOf(p1.start);
    let p2 = parsePoint(bb, y1);
    if (p2 && !p2.withYear && p2.end <= p1.start + EPS) p2 = parsePoint(bb, y1 + 1);
    if (!p2 || p2.end <= p1.start + EPS) return null;
    return { p1, p2 };
  };
  // "15 Jun – 10 Jul 2027": if the year is only at the end, it applies to the start too
  const endYear = /(\d{4})\s*$/.exec(b.trim());
  const r = (endYear && !/\d{4}/.test(a) ? attempt(+endYear[1]) : null) ?? attempt(baseYear);
  if (!r) return null;
  const { p1, p2 } = r;
  return { start: p1.start, end: p2.end, style: styleOf(p1, p2) };
}

function fmtMonth(m: number, kind: MonthKind, withYear: boolean, lang: string): string {
  const y = yearOf(m);
  if (kind === 'quarter') {
    const n = Math.floor((m % 12) / 3) + 1;
    return withYear ? `${y}-Q${n}` : `Q${n}`;
  }
  if (kind === 'num') return withYear ? `${y}-${String((m % 12) + 1).padStart(2, '0')}` : String((m % 12) + 1).padStart(2, '0');
  return withYear ? `${monthName(m, lang)} ${y}` : monthName(m, lang);
}

/** Default form of days with a month name in a language: "15. Jun" in German, "15 Jun" otherwise. */
const defaultDayForm = (lang: string): DayForm => (lang === 'de' ? 'dot' : 'plain');

function fmtDay(p: number, kind: DayKind, withYear: boolean, lang: string, form: DayForm = defaultDayForm(lang)): string {
  const { m, d } = dateAt(p);
  const y = Math.floor(m / 12);
  if (kind === 'diso') return isoOf(p);
  if (kind === 'dnum') return `${d}.${String((m % 12) + 1).padStart(2, '0')}.${withYear ? y : ''}`;
  const mon = monthName(m, lang);
  if (form === 'monthFirst') return `${mon} ${d}${withYear ? `, ${y}` : ''}`;
  return `${d}${form === 'dot' ? '.' : ''} ${mon}${withYear ? ` ${y}` : ''}`;
}

const toMonthKind = (k: RangeStyle['kind']): MonthKind => (k === 'diso' || k === 'dnum' ? 'num' : k === 'day' ? 'name' : k);
/** Numeric months become numeric days: "15.06." in German, ISO dates otherwise. */
const toDayKind = (k: RangeStyle['kind'], lang: string): DayKind => (k === 'num' ? (lang === 'de' ? 'dnum' : 'diso') : k === 'name' || k === 'quarter' ? 'day' : k);

/** Writes a range [start, end) in the style of the existing value. If start and end lie on month
 *  edges, months are written, otherwise days. Month names follow `style.lang`, else the document language. */
export function formatRange(start: number, end: number, style: RangeStyle, baseYear: number): string {
  const lang = style.lang ?? docLang();
  if (isMonthEdge(start) && isMonthEdge(end)) {
    const s = Math.round(start), e = Math.round(end) - 1;
    let kind = toMonthKind(style.kind);
    if (kind === 'quarter' && (s % 3 !== 0 || e % 3 !== 2)) kind = 'name';
    const withYear = style.withYear || yearOf(s) !== baseYear || yearOf(e) !== baseYear;
    const one = kind === 'quarter' ? Math.floor(s / 3) === Math.floor(e / 3) : s === e;
    if (one) return fmtMonth(s, kind, withYear, lang);
    let sep = style.sep;
    if (sep === '-' && (withYear || kind !== 'num')) sep = '–';
    // For names with year, the year at the end is enough if both lie in the same year
    const a = kind === 'name' && withYear && yearOf(s) === yearOf(e) ? monthName(s, lang) : fmtMonth(s, kind, withYear, lang);
    return `${a}${sep}${fmtMonth(e, kind, withYear, lang)}`;
  }
  const kind = toDayKind(style.kind, lang);
  const last = lastDay(end);
  const withYear = kind === 'diso' || style.withYear || yearOf(start) !== baseYear || yearOf(last) !== baseYear;
  if (Math.abs(last - start) < EPS) return fmtDay(start, kind, withYear, lang, style.dayForm);
  const sameYear = yearOf(start) === yearOf(last);
  const sep = style.sep === '..' ? ' .. ' : isWordSep(style.sep) ? ` ${style.sep.trim()} ` : ' – ';
  return `${fmtDay(start, kind, withYear && !(sameYear && kind !== 'diso'), lang, style.dayForm)}${sep}${fmtDay(last, kind, withYear, lang, style.dayForm)}`;
}

/** Readable range for tooltips, e.g. "Jan – Mar 2026" or "15 Jun – 14 Jul 2026 (30 days)", in the document language. */
export function describeRange(start: number, end: number, lang = docLang()): string {
  if (isMonthEdge(start) && isMonthEdge(end)) {
    const s = Math.round(start), e = Math.round(end) - 1;
    if (s === e) return `${monthName(s, lang)} ${yearOf(s)}`;
    if (yearOf(s) === yearOf(e)) return `${monthName(s, lang)} – ${monthName(e, lang)} ${yearOf(e)}`;
    return `${monthName(s, lang)} ${yearOf(s)} – ${monthName(e, lang)} ${yearOf(e)}`;
  }
  const last = lastDay(end);
  const days = Math.round((Date.UTC(...ymd(last)) - Date.UTC(...ymd(start))) / 864e5) + 1;
  if (Math.abs(last - start) < EPS) return fmtDay(start, 'day', true, lang);
  const len = ` (${translate(lang, 'views.timelineDays', { n: days })})`;
  return `${fmtDay(start, 'day', yearOf(start) !== yearOf(last), lang)} – ${fmtDay(last, 'day', true, lang)}${len}`;
}

function ymd(p: number): [number, number, number] {
  const { m, d } = dateAt(p);
  return [Math.floor(m / 12), m % 12, d];
}

const TAGS_RE = /\s*\[([^\]]*)\]/g;
function takeTags(s: string): { text: string; tags: string[] } {
  const tags: string[] = [];
  const text = s.replace(TAGS_RE, (_, t: string) => { tags.push(...t.split(',').map((x) => x.trim()).filter(Boolean)); return ''; }).trim();
  return { text, tags };
}

const indentOf = (l: string) => /^\s*/.exec(l)![0].replace(/\t/g, '  ').length;
const MILESTONE_RE = /^(◆|\*|<>)\s+/;
const LANE_RE = /^==+\s*(.*?)\s*=*$/;
/** Time where an item begins or ends; a milestone is a point in the middle of its span. */
const edge = (it: TlItem, end: boolean) => (it.kind === 'milestone' ? (it.start + it.end) / 2 : end ? it.end : it.start);

export function defaultBaseYear(attrs: Record<string, string>, now = new Date()): number {
  const y = attrs.year ?? attrs.from ?? '';
  const m = /(\d{4})/.exec(y);
  return m ? +m[1] : now.getFullYear();
}

export function parseTimeline(raw: string, baseYear: number): TlModel {
  const lines = raw.split('\n');
  const model: TlModel = { lanes: [], items: [], deps: [], errors: [], warnings: [], baseYear };
  const error = (line: number, text: string) => model.errors.push({ line, text, message: t('views.atLine', { line: lineNumber(raw, line), text }) });
  const langs = new Map<string, number>();
  const vote = (lang: string | undefined) => { if (lang) langs.set(lang, (langs.get(lang) ?? 0) + 1); };
  let cur: TlItem | null = null;
  // dependencies may name items further down, so they are resolved after all items are read
  const chains: { names: string[]; line: number }[] = [];
  lines.forEach((l, i) => {
    const tx = l.trim();
    if (!tx || tx.startsWith('#') || tx.startsWith('//')) return;
    if (cur && indentOf(l) > indentOf(lines[cur.line])) {
      cur.details.push(tx.replace(/^[-•]\s+/, ''));
      cur.last = i;
      return;
    }
    cur = null;
    let m: RegExpExecArray | null;
    if ((m = LANE_RE.exec(tx))) { model.lanes.push({ name: m[1], line: i }); return; }
    if (tx.includes('->') && !tx.includes(':')) { chains.push({ names: tx.split(/\s*->\s*/), line: i }); return; }
    const ms = MILESTONE_RE.exec(tx);
    const body = ms ? tx.slice(ms[0].length) : tx;
    const ci = body.lastIndexOf(':');
    if (ci < 0) { error(i, t('views.timelineMissingRange', { name: body })); return; }
    const head = takeTags(body.slice(0, ci));
    const tail = takeTags(body.slice(ci + 1));
    const range = parseRange(tail.text, baseYear);
    if (!range) { error(i, t('views.timelineInvalidRange', { range: tail.text })); return; }
    if (!head.text) { error(i, t('views.timelineMissingName')); return; }
    cur = {
      kind: ms ? 'milestone' : 'bar',
      name: head.text,
      tags: [...head.tags, ...tail.tags],
      start: range.start,
      end: range.end,
      details: [],
      line: i,
      last: i,
      lane: model.lanes.length - 1,
      style: range.style,
      rangeText: tail.text,
    };
    model.items.push(cur);
    vote(range.style.lang);
    for (const tag of cur.tags) { const c = timelineStatus(tag); if (c) vote(wordLang('timelineStatus', c, tag)); }
  });
  for (const { names, line } of chains) {
    const idx = names.map((n) => model.items.findIndex((x) => x.name === n));
    const missing = names.find((_, k) => idx[k] < 0);
    if (missing !== undefined) { error(line, missing ? t('views.timelineUnknownItem', { name: missing }) : t('views.timelineMissingName')); continue; }
    for (let k = 1; k < idx.length; k++) {
      const a = model.items[idx[k - 1]], b = model.items[idx[k]];
      const late = edge(a, true) > edge(b, false) + EPS;
      model.deps.push({ from: idx[k - 1], to: idx[k], line, late });
      if (late) model.warnings.push({ line, text: t('views.timelineLate', { from: a.name, to: b.name }) });
    }
  }
  // the language most keywords of the block are written in
  let best = 0;
  for (const [lang, n] of langs) if (n > best) { best = n; model.lang = lang; }
  return model;
}

// ---------------------------------------------------------------------------------------------
// Status tags

/** Status choices offered by the editor, in canonical form (see `timelineStatus` in core/i18n/keywords.ts). */
export const STATUS_CHOICES = ['planned', 'in-progress', 'done', 'risk'] as const;

/** Canonical form of a status tag (`fertig` → `done`), or undefined for other tags. */
export function timelineStatus(tag: string): string | undefined {
  return canonicalKeyword('timelineStatus', tag);
}

/** Language to write new keywords into this block in: the one it already uses, else the document language. */
export function writeLang(model: TlModel): string {
  return model.lang ?? docLang();
}

/** Spelling of a canonical status (`done`) for this block, e.g. `fertig` in a German block. */
export function spellStatus(model: TlModel, canonical: string): string {
  return spellKeyword('timelineStatus', canonical, writeLang(model));
}

/** Visible range: attributes from/to, else the base year or all items (rounded to quarters, to years with scale="year"). */
export function visibleRange(model: TlModel, attrs: Record<string, string>): { first: number; last: number } {
  const by = model.baseYear;
  const unit = canonicalKeyword('timelineScale', attrs.scale ?? '') === 'year' ? 12 : 3;
  const from = attrs.from ? parsePoint(attrs.from, by)?.start : undefined;
  const to = attrs.to ? parsePoint(attrs.to, by)?.end : undefined;
  let first = by * 12, last = by * 12 + 11;
  for (const it of model.items) { first = Math.min(first, Math.floor(it.start + EPS)); last = Math.max(last, Math.ceil(it.end - EPS) - 1); }
  first = from !== undefined ? Math.floor(from + EPS) : first - (((first % unit) + unit) % unit);
  last = to !== undefined ? Math.ceil(to - EPS) - 1 : last + (unit - 1 - (((last % unit) + unit) % unit));
  if (last < first) last = first;
  return { first, last };
}

export type TlScale = 'day' | 'week' | 'month' | 'quarter' | 'year';
/** The drawn period [start, end) and its division. `daily`: every day is equally wide (day, week), otherwise every month. */
export interface TlAxis { scale: TlScale; daily: boolean; start: number; end: number }

/** Width in px from which a division has room for its texts. */
const DAY_MIN = 16, WEEK_MIN = 24, MONTH_MIN = 34, QUARTER_MIN = 8;

/**
 * Period and division for a track of `trackW` px. A Gantt chart (`fit`) and the divisions day and week only show the time
 * the items take, in whole weeks or months, otherwise it is visibleRange(). Without the attribute `scale` the division is
 * the finest one with room for its texts; only a Gantt chart gets as fine as weeks and days by itself.
 * `margin`: room before and after the items to add more (editor), only where the period follows the items.
 */
export function axisOf(model: TlModel, attrs: Record<string, string>, trackW: number, opts: { fit?: boolean; margin?: boolean; now?: Date } = {}): TlAxis {
  const wanted = canonicalKeyword('timelineScale', attrs.scale ?? '') as TlScale | undefined;
  const byWidth = (months: number): TlScale => { const px = trackW / months; return px >= MONTH_MIN ? 'month' : px >= QUARTER_MIN ? 'quarter' : 'year'; };
  if (!opts.fit && wanted !== 'day' && wanted !== 'week') {
    const { first, last } = visibleRange(model, attrs);
    return { scale: wanted ?? byWidth(last + 1 - first), daily: false, start: first, end: last + 1 };
  }
  const from = attrs.from ? parsePoint(attrs.from, model.baseYear)?.start : undefined;
  const to = attrs.to ? parsePoint(attrs.to, model.baseYear)?.end : undefined;
  // without items: four weeks from today, or from the start of the given year
  const now = today(opts.now);
  const empty = yearOf(now) === model.baseYear ? now : model.baseYear * 12;
  const a = from ?? (model.items.length ? Math.min(...model.items.map((x) => x.start)) : to !== undefined ? Math.min(empty, to - 1) : empty);
  const b = Math.max(nextDay(a), to ?? (model.items.length ? Math.max(...model.items.map((x) => x.end)) : atDayNumber(dayNumber(a) + 28)));
  let d0 = Math.round(dayNumber(a)), d1 = Math.round(dayNumber(b));
  if (from === undefined) d0 -= weekday(d0);
  if (to === undefined) d1 += (7 - weekday(d1)) % 7;
  const px = trackW / (d1 - d0);
  let m0 = Math.floor(a + EPS), m1 = Math.ceil(b - EPS);
  const scale = wanted ?? (px >= DAY_MIN ? 'day' : px * 7 >= WEEK_MIN ? 'week' : byWidth(m1 - m0));
  if (scale === 'day' || scale === 'week') {
    if (opts.margin) { if (from === undefined) d0 -= 7; if (to === undefined) d1 += 7; }
    return { scale, daily: true, start: atDayNumber(d0), end: atDayNumber(d1) };
  }
  const unit = scale === 'month' ? 1 : scale === 'quarter' ? 3 : 12;
  if (opts.margin) { if (from === undefined) m0 -= unit; if (to === undefined) m1 += unit; }
  if (from === undefined) m0 -= ((m0 % unit) + unit) % unit;
  if (to === undefined) m1 += (unit - (m1 % unit)) % unit;
  return { scale, daily: false, start: m0, end: m1 };
}

// ---------------------------------------------------------------------------------------------
// Text edits. Each function gets the raw text and returns the new raw text; only the affected
// lines change.

function lineIndent(lines: string[], model: TlModel): string {
  const any = model.items[0]?.line ?? model.lanes[0]?.line;
  return any !== undefined ? /^\s*/.exec(lines[any])![0] : '  ';
}

function itemLine(indent: string, it: Pick<TlItem, 'kind' | 'name' | 'tags'>, range: string) {
  const tags = it.tags.length ? ` [${it.tags.join(', ')}]` : '';
  return `${indent}${it.kind === 'milestone' ? '◆ ' : ''}${it.name}${tags}: ${range}`;
}

/**
 * Rewrites name, status tags and range of an item (only its line changes). The range keeps the item's
 * style (separator, month names, language); a range without language uses the block's language.
 */
export function updateItem(raw: string, model: TlModel, idx: number, patch: Partial<Pick<TlItem, 'name' | 'tags' | 'start' | 'end'>>): string {
  const it = model.items[idx];
  const lines = raw.split('\n');
  const next = { ...it, ...patch };
  if (next.end <= next.start + EPS) next.end = isMonthEdge(next.start) ? next.start + 1 : nextDay(next.start);
  const sameRange = Math.abs(next.start - it.start) < EPS && Math.abs(next.end - it.end) < EPS;
  const range = sameRange ? it.rangeText : formatRange(next.start, next.end, { ...it.style, lang: it.style.lang ?? writeLang(model) }, model.baseYear);
  const indent = /^\s*/.exec(lines[it.line])![0];
  const sameHead = next.name === it.name && next.tags.join('|') === it.tags.join('|');
  if (sameHead) {
    // only swap the range after the last colon, the rest of the line stays
    const l = lines[it.line];
    const ci = l.lastIndexOf(':');
    const after = l.slice(ci + 1);
    const pos = after.indexOf(it.rangeText);
    lines[it.line] = pos >= 0 ? l.slice(0, ci + 1) + after.slice(0, pos) + range + after.slice(pos + it.rangeText.length) : itemLine(indent, next, range);
  } else {
    lines[it.line] = itemLine(indent, next, range);
  }
  // a new name also in the dependency lines "A -> B"
  if (next.name !== it.name) {
    for (const d of model.deps) {
      if (d.from !== idx && d.to !== idx) continue;
      lines[d.line] = lines[d.line].split('->').map((part) => (part.trim() === it.name ? part.replace(it.name, next.name) : part)).join('->');
    }
  }
  return lines.join('\n');
}

export function setDetails(raw: string, model: TlModel, idx: number, details: string[]): string {
  const it = model.items[idx];
  const lines = raw.split('\n');
  const indent = /^\s*/.exec(lines[it.line])![0] + '  ';
  const dash = it.details.length > 0 && lines.slice(it.line + 1, it.last + 1).every((l) => !l.trim() || /^\s*[-•]\s/.test(l));
  const out = details.map((d) => d.trim()).filter(Boolean).map((d) => `${indent}${dash ? '- ' : ''}${d}`);
  lines.splice(it.line + 1, it.last - it.line, ...out);
  return lines.join('\n');
}

export function removeItem(raw: string, model: TlModel, idx: number): string {
  const it = model.items[idx];
  const lines = raw.split('\n');
  lines.splice(it.line, it.last - it.line + 1);
  return lines.join('\n');
}

/** Line after which a new item goes into a lane. */
function insertPoint(lines: string[], model: TlModel, lane: number, kind: TlItem['kind']): number {
  const inLane = model.items.filter((x) => x.lane === lane);
  if (kind === 'milestone') {
    // milestones are at the top of the lane, after the existing milestones
    const ms = inLane.filter((x) => x.kind === 'milestone');
    if (ms.length) return ms[ms.length - 1].last + 1;
    if (lane >= 0) return model.lanes[lane].line + 1;
    return model.lanes.length ? firstContentLine(lines, model) : endOfContent(lines);
  }
  if (inLane.length) return inLane[inLane.length - 1].last + 1;
  if (lane >= 0) return model.lanes[lane].line + 1;
  return model.lanes.length ? firstContentLine(lines, model) : endOfContent(lines);
}

function firstContentLine(lines: string[], model: TlModel) {
  const first = Math.min(...[...model.lanes.map((l) => l.line), ...model.items.map((x) => x.line)]);
  return Number.isFinite(first) ? first : endOfContent(lines);
}

function endOfContent(lines: string[]) {
  let i = lines.length;
  while (i > 0 && !lines[i - 1].trim()) i--;
  return i;
}

export function addItem(raw: string, model: TlModel, lane: number, item: { kind: TlItem['kind']; name: string; tags?: string[]; start: number; end: number; details?: string[] }): { raw: string; line: number } {
  const lines = raw.split('\n');
  const indent = lineIndent(lines, model);
  const at = insertPoint(lines, model, lane, item.kind);
  const found: RangeStyle = model.items.find((x) => x.kind === 'bar')?.style ?? { kind: 'name', withYear: false, sep: '–' };
  const style: RangeStyle = { ...found, lang: found.lang ?? writeLang(model) };
  const text = itemLine(indent, { kind: item.kind, name: item.name, tags: item.tags ?? [] }, formatRange(item.start, item.end, style, model.baseYear));
  const block = [text, ...(item.details ?? []).map((d) => `${indent}  ${d}`)];
  if (lines.length === 1 && !lines[0].trim()) return { raw: `\n${block.join('\n')}\n`, line: 1 };
  lines.splice(at, 0, ...block);
  return { raw: lines.join('\n'), line: at };
}

/** Moves an item (with details) to another lane. */
export function moveToLane(raw: string, model: TlModel, idx: number, lane: number): string {
  const it = model.items[idx];
  if (it.lane === lane) return raw;
  const lines = raw.split('\n');
  const block = lines.slice(it.line, it.last + 1);
  const at = insertPoint(lines, model, lane, it.kind);
  const count = it.last - it.line + 1;
  if (at > it.line) {
    lines.splice(at, 0, ...block);
    lines.splice(it.line, count);
  } else {
    lines.splice(it.line, count);
    lines.splice(at, 0, ...block);
  }
  return lines.join('\n');
}

export function addLane(raw: string, model: TlModel, name: string): string {
  const lines = raw.split('\n');
  const indent = lineIndent(lines, model);
  const at = endOfContent(lines);
  const blank = at > 0 && lines[at - 1].trim() && model.items.length ? [''] : [];
  lines.splice(at, 0, ...blank, `${indent}== ${name} ==`);
  if (lines.length === at + blank.length + 1) lines.push('');
  return lines.join('\n');
}

export function renameLane(raw: string, model: TlModel, lane: number, name: string): string {
  const lines = raw.split('\n');
  const l = model.lanes[lane];
  const indent = /^\s*/.exec(lines[l.line])![0];
  lines[l.line] = `${indent}== ${name} ==`;
  return lines.join('\n');
}

/** Removes only the heading; the items then belong to the previous lane. */
export function removeLane(raw: string, model: TlModel, lane: number): string {
  const lines = raw.split('\n');
  lines.splice(model.lanes[lane].line, 1);
  return lines.join('\n');
}
