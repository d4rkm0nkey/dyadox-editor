import assert from 'node:assert/strict';
import * as T from '../src/plugins/timeline/model';
import { setLocale } from '../src/core/i18n/index';
import { setDocLang } from '../src/core/i18n/docLang';

// The German part below is the proof that existing German docs keep working: German document
// language (month names, day format) and German messages.
setDocLang('de');
setLocale('de');

const Y = 2026;
const at = (m: number) => Y * 12 + m - 1;

// Time values (end exclusive)
assert.deepEqual(T.parseRange('Jan–Mär', Y), { start: at(1), end: at(4), style: { kind: 'name', withYear: false, sep: '–', lang: 'de' } });
assert.equal(T.parseRange('01-03', Y)!.end, at(4));
assert.equal(T.parseRange('Q2', Y)!.start, at(4));
assert.equal(T.parseRange('Q2', Y)!.end, at(7));
assert.equal(T.parseRange('Q3 bis Q4', Y)!.end, at(13));
assert.equal(T.parseRange('2026-11 .. 2027-02', Y)!.end, (Y + 1) * 12 + 2);
assert.equal(T.parseRange('Nov – Feb', Y)!.end, (Y + 1) * 12 + 2, 'an end without year after the start lies in the next year');
assert.equal(T.parseRange('Nov – Feb 2027', Y)!.start, at(11));
assert.equal(T.parseRange('März', Y)!.start, at(3));
assert.equal(T.parseRange('Mär 2027', Y)!.start, (Y + 1) * 12 + 2);
assert.equal(T.parseRange('13', Y), null);
assert.equal(T.parseRange('irgendwann', Y), null);

// Days
const jun15 = T.dayPos(Y, 6, 15);
const r1 = T.parseRange('15. Jun – 15. Jul', Y)!;
assert.equal(r1.start, jun15);
assert.equal(r1.end, T.dayPos(Y, 7, 16));
assert.equal(r1.style.kind, 'day');
assert.equal(T.parseRange('15.06. – 15.07.', Y)!.end, T.dayPos(Y, 7, 16));
assert.equal(T.parseRange('2026-06-15 .. 2026-07-15', Y)!.start, jun15);
assert.equal(T.parseRange('15. Juni', Y)!.end, T.dayPos(Y, 6, 16));
assert.equal(T.parseRange('20. Dez – 6. Jan', Y)!.end, T.dayPos(Y + 1, 1, 7), 'across the turn of the year');
assert.equal(T.parseRange('15. Jun – 10. Jul 2027', Y)!.start, T.dayPos(Y + 1, 6, 15), 'a year at the end applies to both');
assert.equal(T.parseRange('31. Feb', Y), null);
assert.equal(T.describeRange(r1.start, r1.end), '15. Jun – 15. Jul 2026 (31 Tage)');
// Helpers
assert.equal(T.snapDay(jun15 + 0.4 / 30), jun15);
assert.equal(T.fromDays(T.toDays(jun15) + 30), T.dayPos(Y, 7, 15));
assert.equal(T.isoOf(jun15), '2026-06-15');
assert.equal(T.lastDay(T.dayPos(Y, 7, 16)), T.dayPos(Y, 7, 15));

// Formatting in the existing style
const name = { kind: 'name' as const, withYear: false, sep: '–' };
assert.equal(T.formatRange(at(2), at(5), name, Y), 'Feb–Apr');
assert.equal(T.formatRange(at(5), at(6), name, Y), 'Mai');
assert.equal(T.formatRange(at(11), (Y + 1) * 12 + 2, name, Y), 'Nov 2026–Feb 2027');
assert.equal(T.formatRange(at(4), at(7), { kind: 'quarter', withYear: false, sep: '–' }, Y), 'Q2');
assert.equal(T.formatRange(at(5), at(7), { kind: 'quarter', withYear: false, sep: '–' }, Y), 'Mai–Jun', 'not a whole quarter → months');
assert.equal(T.formatRange(at(2), at(5), { kind: 'num', withYear: false, sep: '-' }, Y), '02-04');
// Month → days and back
assert.equal(T.formatRange(jun15, T.dayPos(Y, 7, 16), name, Y), '15. Jun – 15. Jul');
assert.equal(T.formatRange(jun15, T.nextDay(jun15), name, Y), '15. Jun');
assert.equal(T.formatRange(jun15, T.dayPos(Y, 7, 16), { kind: 'num', withYear: false, sep: '-' }, Y), '15.06. – 15.07.');
assert.equal(T.formatRange(T.dayPos(Y, 12, 20), T.dayPos(Y + 1, 1, 7), name, Y), '20. Dez 2026 – 6. Jan 2027');
assert.equal(T.formatRange(at(6), at(8), { kind: 'day', withYear: false, sep: ' – ' }, Y), 'Jun – Jul', 'month edges → months');

// Model
const raw = `
  ◆ Planung steht: Jan

  == Produkt ==
  Neue Suche [fertig]: Jan–Mär
    - Filter nach Marke
    - Vorschläge beim Tippen
  # Kommentar bleibt
  Checkout [läuft]: Mär–Jun

  == Betrieb ==
  Monitoring [geplant]: Q3
`;
const m = T.parseTimeline(raw, Y);
assert.deepEqual(m.errors, []);
assert.deepEqual(m.lanes.map((l) => l.name), ['Produkt', 'Betrieb']);
assert.equal(m.items.length, 4);
assert.equal(m.items[0].kind, 'milestone');
assert.equal(m.items[0].lane, -1);
assert.deepEqual(m.items[1].details, ['Filter nach Marke', 'Vorschläge beim Tippen']);
assert.deepEqual(m.items[1].tags, ['fertig']);
assert.equal(m.items[3].lane, 1);
assert.deepEqual(T.visibleRange(m, {}), { first: at(1), last: at(12) });

const diff = (a: string, b: string) => {
  const x = a.split('\n'), y = b.split('\n');
  return y.filter((l, i) => x[i] !== l);
};

// Moving changes exactly one line, comment and details stay
let r = T.updateItem(raw, m, 2, { start: at(4), end: at(8) });
assert.deepEqual(diff(raw, r), ['  Checkout [läuft]: Apr–Jul']);
assert.ok(r.includes('# Kommentar bleibt'));
r = T.updateItem(raw, m, 3, { start: at(10), end: at(13) });
assert.deepEqual(diff(raw, r), ['  Monitoring [geplant]: Q4']);
r = T.updateItem(raw, m, 2, { start: jun15, end: T.dayPos(Y, 7, 16) });
assert.deepEqual(diff(raw, r), ['  Checkout [läuft]: 15. Jun – 15. Jul']);
assert.equal(T.parseTimeline(r, Y).items[2].start, jun15);
r = T.updateItem(raw, m, 1, { tags: ['läuft', 'SHOP-12'] });
assert.deepEqual(diff(raw, r), ['  Neue Suche [läuft, SHOP-12]: Jan–Mär']);

// Details
r = T.setDetails(raw, m, 1, ['Nur noch ein Punkt']);
assert.ok(r.includes('    - Nur noch ein Punkt\n  # Kommentar'));
assert.equal(T.parseTimeline(r, Y).items[1].details.length, 1);

// Change lane
r = T.moveToLane(raw, m, 2, 1);
let m2 = T.parseTimeline(r, Y);
assert.equal(m2.items.find((x) => x.name === 'Checkout')!.lane, 1);
assert.equal(m2.items.length, 4);
r = T.moveToLane(raw, m, 3, 0);
m2 = T.parseTimeline(r, Y);
assert.equal(m2.items.find((x) => x.name === 'Monitoring')!.lane, 0);

// Add, remove, lanes
r = T.addItem(raw, m, 1, { kind: 'bar', name: 'Backups', start: at(5), end: at(7) }).raw;
m2 = T.parseTimeline(r, Y);
assert.equal(m2.items.at(-1)!.name, 'Backups');
assert.equal(m2.items.at(-1)!.lane, 1);
r = T.addItem(raw, m, 0, { kind: 'milestone', name: 'Beta', start: at(5), end: at(6) }).raw;
m2 = T.parseTimeline(r, Y);
assert.equal(m2.items.find((x) => x.name === 'Beta')!.lane, 0);
r = T.removeItem(raw, m, 1);
assert.ok(!r.includes('Filter nach Marke'));
assert.equal(T.parseTimeline(r, Y).items.length, 3);
r = T.addLane(raw, m, 'Daten');
assert.deepEqual(T.parseTimeline(r, Y).lanes.map((l) => l.name), ['Produkt', 'Betrieb', 'Daten']);
r = T.renameLane(raw, m, 1, 'Plattform');
assert.deepEqual(diff(raw, r), ['  == Plattform ==']);

// Empty content
r = T.addItem('\n', T.parseTimeline('\n', Y), -1, { kind: 'bar', name: 'Erstes', start: at(1), end: at(3) }).raw;
assert.equal(T.parseTimeline(r, Y).items[0].name, 'Erstes');

// Errors with line number
const bad = T.parseTimeline('\n  Ohne Zeitraum\n  Kaputt: Sommer\n', Y);
assert.equal(bad.errors.length, 2);
assert.match(bad.errors[0].message, /^Zeile 1:/);

assert.equal(bad.errors[0].text, 'Zeitraum fehlt, z. B. „Ohne Zeitraum: Jan–Mär“'); // i18n-ok
assert.equal(m.lang, 'de', 'German status tags and month names → German block');

// --- English canonical forms -------------------------------------------------------------------
setDocLang('en');
setLocale('en');

assert.deepEqual(T.parseRange('Jan–Mar', Y), { start: at(1), end: at(4), style: { kind: 'name', withYear: false, sep: '–', lang: 'en' } });
assert.equal(T.parseRange('Jan to Mar', Y)!.end, at(4));
assert.equal(T.parseRange('jan TO mar', Y)!.end, at(4), 'case does not matter');
assert.equal(T.parseRange('Q1 to Q2', Y)!.end, at(7));
assert.equal(T.parseRange('March', Y)!.start, at(3));
assert.equal(T.parseRange('Sept', Y)!.start, at(9), 'prefix of a long name');
assert.equal(T.parseRange('October 2027', Y)!.start, (Y + 1) * 12 + 9);
assert.equal(T.parseRange('May', Y)!.start, at(5));
assert.equal(T.parseRange('Dec', Y)!.start, at(12));
assert.equal(T.parseRange('15 Jun', Y)!.start, jun15);
assert.equal(T.parseRange('Jun 15', Y)!.start, jun15);
assert.equal(T.parseRange('Jun 15, 2027', Y)!.start, T.dayPos(Y + 1, 6, 15));
assert.equal(T.parseRange('15 Jun – 15 Jul', Y)!.end, T.dayPos(Y, 7, 16));
assert.equal(T.parseRange('Jun 15 to Jul 15', Y)!.end, T.dayPos(Y, 7, 16));
assert.equal(T.parseRange('Jan–Feb', Y)!.style.lang, undefined, 'names that are the same in both languages say nothing');
// German aliases keep working with English document language and UI
assert.equal(T.parseRange('Jan bis Mär', Y)!.end, at(4)); // i18n-ok
assert.equal(T.parseRange('15. Juni', Y)!.start, jun15); // i18n-ok
assert.equal(T.parseRange('Okt–Dez', Y)!.start, at(10)); // i18n-ok
assert.equal(T.parseRange('Maerz', Y)!.start, at(3));

// writing English
const en = { kind: 'name' as const, withYear: false, sep: '–', lang: 'en' };
assert.equal(T.formatRange(at(2), at(5), en, Y), 'Feb–Apr');
assert.equal(T.formatRange(at(5), at(6), en, Y), 'May');
assert.equal(T.formatRange(at(3), at(6), { ...en, sep: ' to ' }, Y), 'Mar to May');
assert.equal(T.formatRange(jun15, T.dayPos(Y, 7, 16), en, Y), '15 Jun – 15 Jul');
assert.equal(T.formatRange(jun15, T.dayPos(Y, 7, 16), { ...en, kind: 'day', dayForm: 'monthFirst', sep: ' to ' }, Y), 'Jun 15 to Jul 15');
assert.equal(T.formatRange(at(5), at(6), { kind: 'name', withYear: false, sep: '–' }, Y), 'May', 'no language in the style → document language');
assert.equal(T.describeRange(jun15, T.dayPos(Y, 7, 16)), '15 Jun – 15 Jul 2026 (31 days)');
assert.equal(T.monthName(at(10)), 'Oct');
assert.equal(T.monthName(at(10), 'de'), 'Okt'); // i18n-ok

// an English block stays English, a German block stays German, also with the other document language
const rawEn = `
  == Product ==
  New search [done]: Jan–Mar
  Checkout [in-progress]: Mar to Jun
`;
const mEn = T.parseTimeline(rawEn, Y);
assert.deepEqual(mEn.errors, []);
assert.equal(mEn.lang, 'en');
assert.deepEqual(diff(rawEn, T.updateItem(rawEn, mEn, 1, { start: at(4), end: at(6) })), ['  Checkout [in-progress]: Apr to May']);
assert.equal(T.spellStatus(mEn, 'planned'), 'planned');
setDocLang('de');
assert.deepEqual(diff(rawEn, T.updateItem(rawEn, mEn, 0, { start: at(3), end: at(6) })), ['  New search [done]: Mar–May'], 'block language wins over document language');
setDocLang('en');
assert.deepEqual(diff(raw, T.updateItem(raw, m, 2, { start: at(5), end: at(6) })), ['  Checkout [läuft]: Mai']); // i18n-ok
assert.equal(T.spellStatus(m, 'planned'), 'geplant'); // i18n-ok
// a neutral block ("Jan–Feb", no status) uses the document language
const rawN = '\n  Search: Jan–Feb\n';
const mN = T.parseTimeline(rawN, Y);
assert.equal(mN.lang, undefined);
assert.deepEqual(diff(rawN, T.updateItem(rawN, mN, 0, { start: at(10), end: at(13) })), ['  Search: Oct–Dec']);
setDocLang('de');
assert.deepEqual(diff(rawN, T.updateItem(rawN, mN, 0, { start: at(10), end: at(13) })), ['  Search: Okt–Dez']); // i18n-ok
setDocLang('en');
// new items take the block's language
const added = T.addItem(rawEn, mEn, 0, { kind: 'bar', name: 'Backups', start: at(10), end: at(11) }).raw;
assert.ok(added.includes('  Backups: Oct'));

// mixed block: German and English forms side by side
const mixed = T.parseTimeline('\n  A [fertig]: Jan–Mar\n  B [done]: Okt bis Dez\n  C [risk]: Jun 1 – Jun 15\n', Y); // i18n-ok
assert.deepEqual(mixed.errors, []);
assert.deepEqual(mixed.items.map((x) => T.timelineStatus(x.tags[0])), ['done', 'done', 'risk']);

// Dependencies "A -> B" (chains too); red when B starts before A ends; scale="year" rounds to whole years
const depsRaw = '\n  Design: Jan–Feb\n  Build: Mar–May\n  Test: May\n  ◆ Launch: Jun\n  Design -> Build -> Test\n  Build -> Launch\n  Test -> Nope\n';
const deps = T.parseTimeline(depsRaw, Y);
assert.deepEqual(deps.items.length, 4, 'a dependency line is not an item');
assert.deepEqual(deps.deps.map((d) => [d.from, d.to, d.late]), [[0, 1, false], [1, 2, true], [1, 3, false]]);
assert.deepEqual(deps.errors.map((e) => e.message), ['Line 7: no item named "Nope"'], 'only the unknown name is a format error');
assert.deepEqual(deps.warnings, [{ line: 5, text: '"Test" starts before "Build" ends' }], 'a planning conflict is a warning');
const renamed = T.updateItem(depsRaw, deps, 1, { name: 'Code' });
assert.deepEqual(renamed.split('\n').slice(2, 7), ['  Code: Mar–May', '  Test: May', '  ◆ Launch: Jun', '  Design -> Code -> Test', '  Code -> Launch'], 'renaming carries the dependency lines along');
assert.deepEqual(T.visibleRange(deps, { scale: 'jahr' }), { first: at(1), last: at(12) }); // i18n-ok
assert.deepEqual(T.visibleRange(T.parseTimeline('\n  A: Nov–Feb\n', Y), { scale: 'year' }), { first: at(1), last: at(24) });

// Axis: days and weeks are equally wide, a Gantt chart (`fit`) only shows the time its items take
{
  const day = (mo: number, d: number, y = 2027) => T.dayPos(y, mo, d);
  const near = (a: number, b: number, msg: string) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${T.isoOf(a)} instead of ${T.isoOf(b)}`);
  for (const p of [day(1, 1), day(2, 28), day(3, 1), day(12, 31), day(2, 29, 2028), day(3, 1) + 0.5 / 31]) near(T.atDayNumber(T.dayNumber(p)), p, 'there and back');
  assert.equal(T.dayNumber(day(3, 1)) - T.dayNumber(day(2, 1)), 28);
  assert.equal(T.weekday(T.toDays(day(3, 1))), 0, '1 March 2027 is a Monday');
  assert.equal(T.weekday(T.toDays(day(3, 7))), 6);

  const plan = T.parseTimeline('  Design: 3 Mar – 5 Mar\n  Build: 8 Mar – 18 Mar\n', 2027);
  const fit = (w: number, attrs: Record<string, string> = {}, m = plan, margin = false) => T.axisOf(m, attrs, w, { fit: true, margin });
  const wide = fit(600);
  assert.deepEqual([wide.scale, wide.daily], ['day', true], '21 days on 600 px: days');
  near(wide.start, day(3, 1), 'from the Monday before the first item');
  near(wide.end, day(3, 22), 'to the end of the week of the last item');
  assert.equal(fit(200).scale, 'week', 'no room for days: weeks');
  const margin = fit(900, {}, plan, true);
  near(margin.start, day(2, 22), 'the editor has a week of room before');
  near(margin.end, day(3, 29), 'and after');
  const cut = fit(600, { from: '2027-03-04', to: '2027-03-10' });
  near(cut.start, day(3, 4), 'from as given');
  near(cut.end, day(3, 11), 'to as given, last day included');
  assert.equal(fit(600, { scale: 'woche' }).scale, 'week', 'German alias'); // i18n-ok
  const long = T.parseTimeline('  A: Jan–Dec\n  B: Mar 2028\n', 2027);
  assert.deepEqual([fit(700, {}, long).scale, fit(300, {}, long).scale], ['month', 'quarter'], 'the longer, the coarser');
  const empty = T.axisOf(T.parseTimeline('', 2027), {}, 700, { fit: true, now: new Date(2027, 2, 3) });
  near(empty.start, day(3, 1), 'without items: from this week');
  near(empty.end, day(4, 5), 'four weeks and the rest of the last one');

  // A timeline only gets weeks and days when asked to; without `scale` it stays as it was
  const tl = (w: number, attrs: Record<string, string> = {}) => T.axisOf(plan, attrs, w);
  assert.deepEqual(tl(900), { scale: 'month', daily: false, start: 2027 * 12, end: 2028 * 12 });
  assert.equal(tl(300).scale, 'quarter');
  assert.deepEqual([tl(900, { scale: 'week' }).daily, tl(900, { scale: 'day' }).scale], [true, 'day']);
}

// English messages
const badEn = T.parseTimeline('\n  No range\n  Broken: summer\n', Y);
assert.equal(badEn.errors[0].message, 'Line 1: time range missing, e.g. "No range: Jan–Mar"');
assert.match(badEn.errors[1].message, /^Line 2: "summer" is not a time range/);

console.log('timeline ok');
