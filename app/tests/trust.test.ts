// Trust per folder (src/core/trust.ts): without approval HTML from the docs must not execute anything.
// Runs in a real Chromium: trust.ts is bundled into an empty page, then it is checked whether
// known attack patterns actually execute code (window.__hit), not only whether attributes are missing.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Cdp } from '../server/cdp';
import { findRenderBrowser } from '../server/browser';

const exe = findRenderBrowser();
if (!exe) {
  console.log('trust: skipped (no Chromium)');
  process.exit(0);
}

// trust.ts has no dependencies; without setTrustState: not trusted
const bundle = await build({
  stdin: { contents: "import * as T from './src/core/trust'; window.__trust = T;", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, write: false, format: 'iife', platform: 'browser', logLevel: 'silent',
});
const code = bundle.outputFiles[0].text;

const cdp = await Cdp.launch(exe);
try {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const ev = async (expression: string) => {
    const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  await ev(code);
  assert.equal(await ev('window.__trust.isTrusted()'), false, 'not trusted without approval');

  const ATTACKS = [
    '<img src="x" onerror="window.__hit=1">',
    '<svg onload="window.__hit=1"></svg>',
    '<svg><animate attributeName="href" to="javascript:window.__hit=1"/><a><text>x</text></a></svg>',
    '<iframe srcdoc="<script>parent.__hit=1</script>"></iframe>',
    '<iframe src="javascript:parent.__hit=1"></iframe>',
    '<object data="data:text/html,<script>parent.__hit=1</script>"></object>',
    '<embed src="data:image/svg+xml,<svg onload=parent.__hit=1>">',
    '<details open ontoggle="window.__hit=1"><summary>x</summary></details>',
    '<script>window.__hit=1</script>',
    '<div><template><img src=x onerror="window.__hit=1"></template></div>',
    '<math><mtext><table><mglyph><style><img src=x onerror="window.__hit=1">',
    '<input autofocus onfocus="window.__hit=1">',
    '<meta http-equiv="refresh" content="0;url=javascript:window.__hit=1">',
  ];
  for (const html of ATTACKS) {
    const hit = await ev(`(async () => {
      window.__hit = 0;
      const host = document.createElement('div');
      document.body.replaceChildren(host);
      window.__trust.setHtml(host, ${JSON.stringify(html)});
      // click links that are still there after sanitizing
      host.querySelectorAll('a').forEach((a) => a.click?.());
      await new Promise((r) => setTimeout(r, 150));
      return window.__hit;
    })()`);
    assert.equal(hit, 0, `executes code: ${html}`);
  }

  // Addresses: javascript: also with control characters and upper case, normal links stay
  const links = await ev(`(() => {
    const host = document.createElement('div');
    window.__trust.setHtml(host, '<a id="a" href=" JaVa\\tScRiPt:alert(1)">x</a><a id="b" href="https://example.org">y</a><a id="c" href="#abschnitt">z</a><img id="d" src="data:image/png;base64,AAAA">');
    return ['a', 'b', 'c'].map((i) => host.querySelector('#' + i).getAttribute('href')).concat(host.querySelector('#d').getAttribute('src'));
  })()`);
  assert.deepEqual(links, [null, 'https://example.org', '#abschnitt', 'data:image/png;base64,AAAA']);

  // What rendering needs stays: shorthand of the components, style, classes, data-*, custom tags
  const kept = await ev(`(() => {
    const host = document.createElement('div');
    window.__trust.setHtml(host, '<style>.x{color:red}</style><flow-x class="k" data-sd-start="3"><script type="text/x-sd">A -> B</script></flow-x><iframe src="https://example.org"></iframe>');
    return [host.querySelector('style') !== null, host.querySelector('script[type="text/x-sd"]')?.textContent, host.querySelector('flow-x').dataset.sdStart, host.querySelector('iframe').getAttribute('sandbox')];
  })()`);
  assert.deepEqual(kept, [true, 'A -> B', '3', '']);

  // Inline HTML in the editor (livePreview.ts): shown only what sanitizing keeps unchanged, also when trusted
  const inline = await ev(`(() => {
    window.__trust.forceTrust(true);
    const r = ['<mark>', '<span style="color:red" class="x">', '<SUB>', '<kbd>', '<a href="https://example.org">',
      '<span onclick="x()">', '<script>', '<a href="javascript:x()">', '<iframe src="https://example.org">', 'text', '<b><i>']
      .map((h) => window.__trust.sanitizedTag(h));
    window.__trust.forceTrust(null);
    return r;
  })()`);
  assert.deepEqual(inline, [
    { tagName: 'mark', attributes: {} },
    { tagName: 'span', attributes: { style: 'color:red', class: 'x' } },
    { tagName: 'sub', attributes: {} },
    { tagName: 'kbd', attributes: {} },
    { tagName: 'a', attributes: { href: 'https://example.org' } },
    null, null, null, null, null, null,
  ]);

  // With approval: unchanged like innerHTML
  const trusted = await ev(`(() => {
    window.__trust.forceTrust(true);
    const host = document.createElement('div');
    window.__trust.setHtml(host, '<button onclick="x()">b</button>');
    window.__trust.forceTrust(null);
    return host.querySelector('button').getAttribute('onclick');
  })()`);
  assert.equal(trusted, 'x()');
} finally {
  cdp.close();
}
console.log('trust: ok');
