// Addresses of other servers in CSS from elsewhere (core/external.ts, cleanCss and cleanTree): what is left loads nothing
// in a real browser. Every case, and random pieces of CSS put together with a fixed seed, is applied twice, as it is and
// cleaned; the first shows that the case means something, the second must stay silent.
import assert from 'node:assert/strict';
import * as esbuild from 'esbuild';
import { chromium } from 'playwright-core';
import { findRenderBrowser } from '../server/browser';

const exe = findRenderBrowser();
if (!exe) {
  console.log('cssClean: skipped (no Chromium)');
  process.exit(0);
}
const built = await esbuild.build({ entryPoints: ['src/core/external.ts'], bundle: true, write: false, format: 'iife', globalName: 'X' });
const code = built.outputFiles[0].text;

/** `@` stands for the address of the case. The value of `background` unless it starts with `{`: then all declarations. */
const cases: [css: string, loads: boolean][] = [
  ['url(@)', true], ['url( "@" )', true], ["url('@')", true], ['URL(@)', true], ['\\75 rl(@)', true], ['u\\72\r\nl(@)', true], ['\\000075\\000052L( @ )', true],
  ['image-set("@" 1x)', true], ['image-set(\'@\' 1x)', true], ['-webkit-image-set(url(@) 1x)', true], ['image-set("@', true], ['url("@', true], ['url(@', true],
  ['url("\\68 ttps:\\2f/evil.example/@@")', true], ['url("ht\\\ntps://evil.example/@@")', true], ['url("ht\\\r\ntps://evil.example/@@")', true], ['url(//evil.example/@@)', true], ['url("ht\ttps://evil.example/@@")', true],
  // A bracket in a string does not end the function around it
  ['{ --x: f(a ")" ); background: url(@)', true], ['{ --x: f(a \')\' ); background: image-set("@" 1x)', true], ['{ --x: url(a\\)b "); background: url(@)', true],
  // Quotes in comments, comments in strings and in addresses
  ['{ /* " */ background: url(@) /* " */', true], ['{ --x: "/*"; background: url(@); --y: "*/"', true], ['{ --x: url(/*); background: url(@); --y: url(*/)', true], ['url/**/(@)', false],
  // No url(: a number with a unit, a name after # or @
  ['{ --x: 1url(a " ) " ; background: url(@)', false], ['{ --x: 1url(a " ) "); background: url(@)', true], ['{ --x: #url(a " ) "); background: url(@)', true], ['{ --x: @url(a " ) "); background: url(@)', true],
  ['{ --x: 1e3url(a " ) "); background: url(@)', true], ['{ --x: 1e-url(a " ) "); background: url(@)', true], ['{ --x: .5url(a " ) "); background: url(@)', true], ['{ --x: 1.url(a " ); background: url(@); --y: ")', true],
  ['{ --x: -url(a " ) "); background: url(@)', true], ['{ --x: +url(a " ); background: url(@); --y: ")', true], ['{ --x: <!--url(a " ); background: url(@); --y: ")', true], ['{ --x: -->url(a " ); background: url(@); --y: ")', true],
  // A string that a line end cuts off, and one that an escaped line end continues
  ['{ --y: 1; color: "\n; background: url(@); --x: "', true], ['{ --x: "\\\n"; background: url(@); --y: ""', true], ['{ color: "\\"; background: url(@); --y: "', false],
  // Letters that are none for every browser
  ['{ --x: \u00a0url(a " ) "); background: url(@)', true], ['{ --x: \u00d7url(a " ) "); background: url(@)', true], ['{ --x: \u2028url(a " ) "); background: url(@)', true], ['{ --x: \ud83d\ude00url(a " ) "); background: url(@)', true],
  ['{ --x: \0url(a " ) "); background: url(@)', true], ['{ --x: \\\0url(a " ) "); background: url(@)', true],
  ['{ --x: \u00e4url(a " ) "); background: url(@)', true], ['{ --x: \\\u00a0url(a " ) "); background: url(@)', true],
  ['{ --a: "@"; background: image-set(var(--a) 1x)', true], ['{ --a: url(@); background: var(--a)', true], ['{ --a: @@; background: url(var(--a))', false], ['src("@")', false],
  ['{ mask-image: url(@)', true], ['{ filter: url(@#a)', false], ['{ cursor: url(@), auto', true], ['{ border-image: url(@) 1', true], ['cross-fade(url(@) 50%, red)', false],
];
const PIECES = ['"', "'", '\\', '\n', '\r\n', '\f', ' ', '(', ')', '/*', '*/', '<!--', '-->', ';', ':', ',', '{', '}', '[', ']', '1', '-', '+', '.', '#', '@', 'e', 'u', 'url(', 'url("', "url('", 'URL(', '\\75 rl(', 'image-set("', 'src("', 'f(', 'var(--a)',
  '--x:', 'background:', 'background:url(', 'background:url("', 'background:image-set("', '%', '%', '%', ' 1x)', '")', "')", '\u00a0', '\u00e4', '\ud83d\ude00', '\0', '!important', '\\\n', 'a'];

const browser = await chromium.launch({ executablePath: exe });
try {
  const page = await browser.newPage();
  const seen = new Set<string>();
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.host === 'own.example') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><body>' });
    seen.add(u.pathname.slice(1));
    return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
  });
  await page.addInitScript('globalThis.__name = (f) => f');
  await page.goto('https://own.example/');
  await page.addScriptTag({ content: code });
  await page.evaluate(() => (window as unknown as { X: { setExternalAsk(on: boolean, own: string[]): void } }).X.setExternalAsk(true, [location.href]));

  /** Applies each piece as a rule and as a style attribute, raw and cleaned. */
  const apply = (list: { id: string; css: string }[]) => page.evaluate((list) => {
    const { X } = window as unknown as { X: { cleanCss(s: string): string; cleanTree(n: ParentNode): boolean } };
    document.body.replaceChildren(...list.map(({ id, css }) => {
      const host = document.createElement('div');
      const root = host.attachShadow({ mode: 'open' });
      const fill = (s: string, how: string) => s.replaceAll('%HOW%', `${id}-${how}`);
      const add = (how: string, clean: boolean) => {
        const style = document.createElement('style');
        const text = `.${how} { width: 9px; height: 9px; ${fill(css, how)}`;
        style.textContent = clean ? X.cleanCss(text) : text;
        const div = document.createElement('div');
        div.className = how;
        const tpl = document.createElement('template');
        for (const tag of ['p', 'a-b']) {
          const el = document.createElement(tag);
          el.setAttribute('style', `display: block; width: 9px; height: 9px; ${fill(css, `${how}-${tag}`)}`);
          tpl.content.append(el);
        }
        if (clean) X.cleanTree(tpl.content);
        root.append(style, div, tpl.content);
      };
      add('raw', false);
      add('clean', true);
      return host;
    }));
  }, list);
  const full = (css: string) => {
    const s = css.replaceAll('@@', '%HOW%').replace(/@(?!url)/g, 'https://evil.example/%HOW%');
    return s.startsWith('{') ? s.slice(1) : `background: ${s}`;
  };

  const wrong: string[] = [];
  await apply(cases.map(([css], i) => ({ id: `c${i}`, css: full(css) })));
  await page.waitForTimeout(1200);
  cases.forEach(([css, loads], i) => {
    for (const how of ['raw', 'raw-p', 'raw-a-b']) if (seen.has(`c${i}-${how}`) !== loads) wrong.push(`${JSON.stringify(css)} ${how} ${loads ? 'loads nothing even as it is' : 'loads'}`);
    for (const how of ['clean', 'clean-p', 'clean-a-b']) if (seen.has(`c${i}-${how}`)) wrong.push(`${JSON.stringify(css)} still loads (${how})`);
  });

  let seed = 20261224;
  const int = (n: number) => { seed = (seed * 1664525 + 1013904223) >>> 0; return Math.floor(seed / 2 ** 32 * n); };
  let loading = 0;
  const ROUNDS = Number(process.env.ROUNDS ?? 6);
  for (let round = 0; round < ROUNDS; round++) {
    const list = Array.from({ length: 400 }, (_, i) => {
      const some = (n: number) => Array.from({ length: int(n) }, () => PIECES[int(PIECES.length)]).join('');
      return { id: `r${round}x${i}`, css: `${some(9)};background:${['url(', 'url("', 'image-set("', ''][int(4)]}%${some(5)}`.replaceAll('%', 'https://evil.example/%HOW%').replaceAll('%%HOW%HOW%%', '%HOW%') };
    });
    await apply(list);
    await page.waitForTimeout(700);
    for (const { id, css } of list) {
      const hit = (h: string) => [...seen].some((s) => s.startsWith(`${id}-${h}`));
      if (hit('raw')) loading++;
      if (hit('clean')) wrong.push(`random ${JSON.stringify(css)} still loads`);
    }
  }
  assert.ok(loading > ROUNDS * 20, `too few random pieces load anything (${loading})`);

  // What names no other server stays as it is, to the character
  const same = ['a { background: url(img/a.png) "x" \'y\' 1.5em }', 'url(data:image/png;base64,AA==)', '.s-\u00e4 { content: "\\201c" }', '/* https://evil.example/ */ a{}', 'b { content: "see https://x.example" }'];
  assert.deepEqual(await page.evaluate((l) => l.map((s) => (window as unknown as { X: { cleanCss(s: string): string } }).X.cleanCss(s)), same), same);

  // Animations in an SVG set addresses, too
  const svg = await page.evaluate(() => {
    const tpl = document.createElement('template');
    tpl.innerHTML = '<svg><image><set attributeName="href" to="https://evil.example/a"/><animate attributeName="href" values="x;https://evil.example/b"/><animate attributeName="x" from="0" to="9"/></image></svg>';
    (window as unknown as { X: { cleanTree(n: ParentNode): boolean } }).X.cleanTree(tpl.content);
    return tpl.innerHTML;
  });
  assert.doesNotMatch(svg, /evil/);
  assert.match(svg, /from="0" to="9"/);

  // Only CSS is read as CSS: links, descriptions and data keep every character
  const texts = await page.evaluate(() => {
    const X = (window as unknown as { X: { cleanTree(n: ParentNode): boolean } }).X;
    const values = ['Curl\u2013Guide.md', 'https://ok.example/?url=a\u2013b', 'a "url" \u2013 \ud83d\ude00 \'b\' \\ c', 'url(https://evil.example/x)', '"https://evil.example/x"'];
    const changed: string[] = [];
    for (const [tag, ...names] of [['a', 'href', 'title', 'data-x', 'aria-label', 'download'], ['img', 'alt', 'title', 'data-url'], ['p', 'title', 'class', 'id', 'data-x', 'to', 'values'], ['area', 'href', 'alt'], ['td', 'abbr'], ['x-y', 'title', 'label', 'data-x']]) {
      for (const name of names) for (const v of values) {
        const tpl = document.createElement('template');
        const el = document.createElement(tag);
        el.setAttribute(name, v);
        tpl.content.append(el);
        if (X.cleanTree(tpl.content) || el.getAttribute(name) !== v) changed.push(`${tag} ${name}: ${v} became ${el.getAttribute(name)}`);
      }
    }
    return changed;
  });
  assert.deepEqual(texts, []);
  const drawn = await page.evaluate(() => {
    const tpl = document.createElement('template');
    tpl.innerHTML = `<svg>${['fill', 'stroke', 'filter', 'mask', 'clip-path', 'marker', 'marker-start', 'marker-mid', 'marker-end', 'cursor'].map((n) => `<g ${n}="url(https://evil.example/${n}#a)"/><g ${n}="url(#own)"/>`).join('')}`
      + '<rect><animate attributeName="fill" values="red;url(https://evil.example/v#a)"/><set attributeName="mask" to="url(https://evil.example/t#a)"/></rect></svg>';
    (window as unknown as { X: { cleanTree(n: ParentNode): boolean } }).X.cleanTree(tpl.content);
    return tpl.innerHTML;
  });
  assert.doesNotMatch(drawn, /evil/);
  assert.equal(drawn.match(/url\(#own\)/g)?.length, 10);

  if (wrong.length) console.log(wrong.slice(0, 25).join('\n'));
  assert.equal(wrong.length, 0);
  console.log(`cssClean: ok (${cases.length} cases, ${ROUNDS * 400} random ones, ${loading} of them load as they are)`);
} finally {
  await browser.close();
}
