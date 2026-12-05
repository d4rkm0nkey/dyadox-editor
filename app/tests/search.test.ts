// Full-text search: query language, filters, excerpt, diagrams, updating the index, find & replace, measurement.
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  SearchIndex, parseQuery, findRanges, excerptAt, inSubtree, makePattern, findMatches, applyReplacements,
  type Doc, type DiagramElement, type IndexOptions,
} from '../src/core/search';
import { setLocale } from '../src/core/i18n/index';
import { parseGraph } from '../src/plugins/graph/model';

// Diagram reader like in liveSearch.ts, but without registry: c4-context and flow are graph diagrams
const GRAPH = new Set(['c4-context', 'flow']);
const readDiagram = (tag: string, inner: string): DiagramElement[] | null => {
  if (!GRAPH.has(tag)) return null;
  const m = parseGraph(inner, { arrows: ['->', '-->'] });
  return [
    ...[...m.nodes.values()].map((n) => ({ kind: 'node' as const, id: n.id, name: n.label, text: n.desc, line: n.declLine ?? m.edges.find((e) => e.from === n.id || e.to === n.id)?.line ?? 0 })),
    ...m.edges.filter((e) => e.label).map((e) => ({ kind: 'edge' as const, id: '', name: e.label, text: `${e.from} → ${e.to}`, line: e.line })),
  ];
};
const OPTS: IndexOptions = { isPlugin: (t) => GRAPH.has(t) || t === 'card', readDiagram };

const docs: Doc[] = [
  { path: 'Retoure.md', text: '# Retoure\n\nAllgemeines zur Rücknahme.\n\n## Gutschrift\n\nDie Gutschrift wird nach Prüfung gebucht.\nDanach Mail an die Kundin.\n' },
  { path: 'Logistik.md', text: '# Logistik\n\nDas Lager versendet Pakete.\n' },
  { path: 'Logistik/Lager.md', text: '# Lager\n\nIm Lager werden Waren eingelagert.\n\n## Retouren\n\nRetouren kommen ins Lager zurück.\n' },
  { path: 'Logistik/Versand.md', text: '# Versand\n\nDas Lager übergibt an den Paketdienst. Zahlung per Rechnung.\n' },
  { path: 'Einkauf.md', text: '# Einkauf\n\nDas Lager meldet Bedarf. Lieferant und Bestellung.\n' },
  { path: 'Architektur/kontext.viz', text: '<c4-context>\n  Kundin [person]: kauft im Shop\n  Zahlungsanbieter [extern]: wickelt Kartenzahlung ab\n  Shop -> Zahlungsanbieter: autorisiert Zahlung\n</c4-context>\n\n<p>Legende</p>\n' },
  { path: 'Ablauf.md', text: '# Ablauf\n\nText davor.\n\n## Prozess\n\n<flow>\n  Angemeldet -> Eingegangen\n  Eingegangen -> Gutschrift: Ware in Ordnung\n</flow>\n\n<card title="Frist">\n  Spätestens nach **14 Tagen** buchen.\n</card>\n' },
];

// --- Query language ---------------------------------------------------------------------------
{
  const q = parseQuery('"genaue Folge" Lager OR Versand -Retoure in:Logistik/ typ:md Gutsch');
  assert.equal(q.groups.length, 3);
  assert.equal(q.groups[0][0].phrase, true);
  assert.equal(q.groups[0][0].raw, 'genaue folge');
  assert.deepEqual(q.groups[1].map((w) => w.raw), ['lager', 'versand']);
  assert.equal(q.groups[2][0].prefix, true);
  assert.deepEqual(q.exclude.map((w) => w.raw), ['retoure']);
  assert.deepEqual(q.within, ['Logistik/']);
  assert.equal(q.type, 'md');
  // With a space at the end the last word is fully typed
  assert.equal(parseQuery('Gutsch ').groups[0][0].prefix, false);
  // The subtree includes the page itself
  assert.ok(inSubtree('Logistik.md', 'Logistik/'));
  assert.ok(inSubtree('Logistik/Lager.md', 'logistik'));
  assert.ok(!inSubtree('Logistikzentrum.md', 'Logistik/'));
}

const idx = new SearchIndex(docs, OPTS);
const paths = (q: string) => [...new Set(idx.search(q, 50, { mode: 'all' }).map((h) => h.path))].sort();

// --- Acceptance: a compound word finds the section, the line is right --------------------------
{
  const h = idx.search('Retourengutschrift', 5, { mode: 'all' })[0];
  assert.equal(h.path, 'Retoure.md');
  assert.deepEqual(h.headings, ['Retoure', 'Gutschrift']);
  assert.equal(h.match!.line, 5);   // "## Gutschrift"
  const g = idx.search('Gutschrift gebucht', 5, { mode: 'all' })[0];
  assert.equal(g.match!.line, 7);   // line with the first match in the prose
  assert.ok(g.match!.marks.length >= 1);
  const [a, b] = g.match!.marks[0];
  assert.equal(g.match!.excerpt.slice(a, b), 'Gutschrift');
}

// --- Acceptance: Lager -Retoure in:Logistik/ ---------------------------------------------------
assert.deepEqual(paths('Lager -Retoure in:Logistik/'), ['Logistik.md', 'Logistik/Versand.md']);
assert.deepEqual(paths('Lager'), ['Einkauf.md', 'Logistik.md', 'Logistik/Lager.md', 'Logistik/Versand.md']);

// AND, OR, phrase, word prefix, type
assert.deepEqual(paths('Lager Rechnung '), ['Logistik/Versand.md']);
assert.deepEqual(paths('Lager Paketdienst '), ['Logistik.md', 'Logistik/Versand.md']);   // compound word: "Pakete" counts as a partial word
assert.deepEqual(paths('Lieferant OR Rechnung '), ['Einkauf.md', 'Logistik/Versand.md']);
assert.deepEqual(paths('"übergibt an den Paketdienst"'), ['Logistik/Versand.md']);
assert.deepEqual(paths('"Paketdienst übergibt"'), []);
assert.deepEqual(paths('Paketdi'), ['Logistik/Versand.md']);              // last word as a word prefix
assert.deepEqual(paths('Lager die'), paths('Lager'));                     // a started filler word does no harm
assert.deepEqual(paths('Zahlung typ:viz'), ['Architektur/kontext.viz']);
assert.deepEqual(paths('Zahlung typ:md'), ['Logistik/Versand.md']);
assert.deepEqual(paths('Zahlung type:md'), ['Logistik/Versand.md']);
assert.deepEqual(paths('xyzzy'), []);
assert.deepEqual(paths('Lager xyzzy'), []);

// --- Diagrams: element names, not raw text -----------------------------------------------------
{
  const h = idx.search('Zahlungsanbieter', 5, { mode: 'all' })[0];
  assert.equal(h.path, 'Architektur/kontext.viz');
  assert.equal(h.element?.name, 'Zahlungsanbieter');
  assert.equal(h.element?.kind, 'node');
  assert.equal(h.block?.tag, 'c4-context');
  assert.equal(h.match!.line, 3);   // declaration in the block
  // Arrows and brackets are no search terms
  assert.ok(!h.text.includes('->'));
  // Element in the Markdown block, with heading path and line
  const f = idx.search('Eingegangen', 5, { mode: 'all' })[0];
  assert.equal(f.path, 'Ablauf.md');
  assert.deepEqual(f.headings, ['Ablauf', 'Prozess']);
  assert.equal(f.element?.name, 'Eingegangen');
  assert.equal(f.block?.start, docs[6].text.indexOf('<flow>'));
  assert.equal(f.match!.line, 8);
  // Labeled edge
  const e = idx.search('Ware in Ordnung', 5, { mode: 'all' })[0];
  assert.equal(e.element?.kind, 'edge');
  // Non-graph plugin (card): text and title count
  assert.equal(idx.search('Frist spätestens', 5, { mode: 'all' })[0]?.path, 'Ablauf.md');
}

// --- Marking in the page ----------------------------------------------------------------------
{
  const spec = idx.highlight('Retourengutschrift');
  const text = 'Die Gutschriften und die Retoure.';
  const r = findRanges(text, spec).map(([a, b]) => text.slice(a, b));
  assert.deepEqual(r, ['Gutschriften', 'Retoure']);
  const p = findRanges('Er übergibt  an den Paketdienst.', { terms: [], prefixes: [], phrases: ['übergibt an den paketdienst'] });
  assert.equal(p.length, 1);
  const pre = findRanges('Paketdienst und Paket', { terms: [], prefixes: ['paketd'], phrases: [] });
  assert.deepEqual(pre, [[0, 11]]);
  // Excerpt: cleaned up, marking on the word
  const src = '# Titel\n\n**Wichtig**: die   Gutschrift kommt.';
  const at = src.indexOf('Gutschrift');
  const ex = excerptAt(src, [[at, at + 10]]);
  assert.equal(ex.excerpt, 'Titel Wichtig: die Gutschrift kommt.');
  assert.equal(ex.excerpt.slice(...ex.marks[0]), 'Gutschrift');
}

// --- Updating the index: same result as rebuilt -----------------------------------------------
{
  const inc = new SearchIndex([], OPTS);
  for (const d of docs) inc.set(d.path, 'alt ' + d.text.slice(0, 20));
  for (const d of docs) inc.set(d.path, d.text);
  inc.set('Weg.md', '# Weg\n\nLager Lager Lager');
  inc.remove('Weg.md');
  assert.equal(inc.set(docs[0].path, docs[0].text), false);   // unchanged → nothing to do
  assert.equal(inc.size, idx.size);
  for (const q of ['Lager', 'Retourengutschrift', 'Zahlung', 'Lager -Retoure in:Logistik/']) {
    assert.deepEqual(inc.search(q, 20, { mode: 'all' }).map((h) => [h.path, h.line, h.score.toFixed(6)]),
      idx.search(q, 20, { mode: 'all' }).map((h) => [h.path, h.line, h.score.toFixed(6)]), q);
  }
  // A change to a file takes effect at once
  inc.set('Einkauf.md', '# Einkauf\n\nNur noch Lieferanten.');
  assert.ok(!inc.search('Lager', 20, { mode: 'all' }).some((h) => h.path === 'Einkauf.md'));
}

// --- Find & replace ---------------------------------------------------------------------------
{
  const text = 'Lager und lager.\nDas Lagerhaus.\nLager $1';
  const re = makePattern('lager', {})!;
  const m = findMatches(text, re, 'Depot');
  assert.deepEqual(m.map((x) => [x.line, x.col]), [[1, 0], [1, 10], [2, 4], [3, 0]]);
  assert.equal(m[2].lineText, 'Das Lagerhaus.');
  assert.equal(applyReplacements(text, m), 'Depot und Depot.\nDas Depothaus.\nDepot $1');
  // only selected matches
  assert.equal(applyReplacements(text, m, (x) => x.line === 2), 'Lager und lager.\nDas Depothaus.\nLager $1');
  // whole words, case
  const w = makePattern('Lager', { wholeWord: true, caseSensitive: true })!;
  assert.equal(findMatches(text, w).length, 2);
  // Umlauts count as letters
  assert.equal(findMatches('Läger Lager', makePattern('ger', { wholeWord: true })!).length, 0);
  // Literal replacement: $1 stays
  assert.equal(applyReplacements('a', findMatches('a', makePattern('a')!, '$1$&')), '$1$&');
  // Regular expression with groups
  const r = makePattern('(\\w+)haus', { regex: true })!;
  assert.equal(applyReplacements(text, findMatches(text, r, '$1-Haus', true)), 'Lager und lager.\nDas Lager-Haus.\nLager $1');
  setLocale('de');
  assert.throws(() => makePattern('(', { regex: true }), /Ungültiger Ausdruck/); // i18n-ok
  setLocale('en');
  assert.throws(() => makePattern('(', { regex: true }), /Invalid expression/);
  assert.equal(makePattern(''), null);
}

// --- English documentation: stop words of every language, partial words work as in German ----
{
  const en = new SearchIndex([
    { path: 'Returns.md', text: '# Returns\n\nThe warehouse checks every return.\n\n## Credit note\n\nThen the credit note is booked by accounting.\n' },
    { path: 'Shipping.md', text: '# Shipping\n\nThe warehouse hands the parcels to the carrier. Use the backorderqueue for missing items.\n' },
  ], OPTS);
  const top = (q: string, mode: 'all' | 'any' = 'all') => en.search(q, 5, { mode })[0];
  // A whole question: stop words ("how", "is", "the", "by") do not count, the content words find the section
  const h = top('How is the credit note booked by accounting?', 'any');
  assert.equal(h.path, 'Returns.md');
  assert.deepEqual(h.headings, ['Returns', 'Credit note']);
  // "the" alone is no search term, so it does not exclude anything in mode all
  assert.deepEqual(en.search('the warehouse', 5, { mode: 'all' }).map((x) => x.path).sort(), ['Returns.md', 'Shipping.md']);
  // Partial word in a compound word
  assert.equal(top('backorder').path, 'Shipping.md');
  // Word prefix while typing
  assert.equal(top('accoun').path, 'Returns.md');
}

console.log('search ok');

// --- Measurement: 2,000 synthetic pages -------------------------------------------------------
{
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const SYL = ['la', 'ger', 'ver', 'sand', 'ret', 'ou', 'gut', 'schrift', 'be', 'stel', 'lung', 'kun', 'de', 'pa', 'ket', 'zah', 'lung', 'an', 'bie', 'ter',
    'lie', 'fe', 'rant', 'wa', 're', 'prü', 'fung', 'ein', 'kauf', 'buch', 'hal', 'tung', 'sys', 'tem', 'dienst', 'ser', 'vice', 'ab', 'lauf', 'mel', 'dung'];
  const vocab = Array.from({ length: 6000 }, () => {
    const n = 2 + Math.floor(rnd() * 3);
    let w = '';
    for (let i = 0; i < n; i++) w += SYL[Math.floor(rnd() * SYL.length)];
    return w[0].toUpperCase() + w.slice(1);
  });
  const pick = () => vocab[Math.floor(Math.pow(rnd(), 2) * vocab.length)];
  const sentence = () => Array.from({ length: 6 + Math.floor(rnd() * 10) }, pick).join(' ') + '.';
  const big: Doc[] = [];
  for (let p = 0; p < 2000; p++) {
    const lines = [`# ${pick()} ${pick()}`, ''];
    for (let s = 0; s < 5; s++) {
      lines.push(`## ${pick()}`, '');
      for (let k = 0; k < 4; k++) lines.push(Array.from({ length: 4 }, sentence).join(' '), '');
      if (s === 2 && p % 5 === 0) lines.push('<flow>', `  ${pick()} -> ${pick()}: ${pick()}`, `  ${pick()}: ${sentence()}`, '</flow>', '');
    }
    big.push({ path: `Bereich${p % 20}/Seite${p}.md`, text: lines.join('\n') });
  }
  const chars = big.reduce((s, d) => s + d.text.length, 0);
  let t0 = performance.now();
  const bi = new SearchIndex(big, OPTS);
  const build = performance.now() - t0;

  // Typing: every key a query (palette), in between a page changes (editor)
  const typed = 'Lagerverservice Buchhaltung -Paket in:Bereich3/';
  const times: number[] = [];
  for (let i = 1; i <= typed.length; i++) {
    const doc = big[i * 37 % big.length];
    doc.text += ` ${pick()}`;
    t0 = performance.now();
    bi.set(doc.path, doc.text);
    bi.searchPages(typed.slice(0, i), 15, 3, { mode: 'all' });
    times.push(performance.now() - t0);
    if (process.env.SD_BENCH) console.log(JSON.stringify(typed.slice(0, i)), (performance.now() - t0).toFixed(1));
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  const max = times[times.length - 1];
  console.log(`Measurement: ${big.length} pages (${(chars / 1e6).toFixed(1)} MB, ${bi.size} sections), build ${build.toFixed(0)} ms, per key press median ${median.toFixed(1)} ms, maximum ${max.toFixed(1)} ms`);
  // generous, so that slower machines do not fail; the goal is < 30 ms
  assert.ok(median < 60, `Search too slow: ${median.toFixed(1)} ms`);
}
