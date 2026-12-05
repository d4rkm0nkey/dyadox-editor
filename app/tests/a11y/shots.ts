// One-off: before/after screenshots for the contrast proposal (not a test)
import fs from 'node:fs';
import path from 'node:path';
import { startHarness } from './harness';
const out = process.env.OUT!;
const NEW_LIGHT = ':root { --ui-faint: #696c74 !important; --ui-muted: #676c7b !important; }';
const NEW_DARK = ':root { --ui-faint: #818590 !important; }';
const h = await startHarness(path.resolve('dist'), path.resolve('fixtures/handbuch'));
const shots: Record<string, string> = {};
for (const dark of [false, true]) {
  for (const after of [false, true]) {
    const p = await h.open('#/Darstellungen/Diagramme.md', { dark, scale: 2 });
    await p.mouse.move(700, 600);
    if (after) await p.addStyleTag({ content: dark ? NEW_DARK : NEW_LIGHT });
    await p.waitForTimeout(300);
    const side = await p.screenshot({ clip: { x: 0, y: 0, width: 252, height: 170 }, scale: 'device' });
    const bar = await p.screenshot({ clip: { x: 860, y: 0, width: 540, height: 46 }, scale: 'device' });
    const key = `${dark ? 'dark' : 'light'}-${after ? 'after' : 'before'}`;
    shots[key + '-side'] = side.toString('base64');
    shots[key + '-bar'] = bar.toString('base64');
    await p.context().close();
  }
}
const img = (k: string, w: number) => `<img style="width:${w}px" src="data:image/png;base64,${shots[k]}">`;
const row = (k: string, label: string) => `<div class="row"><div class="lbl">${label}</div>${img(k + '-side', 252 * 1.5)}${img(k + '-bar', 540 * 1.5)}</div>`;
const html = `<!doctype html><meta charset="utf-8"><style>
body { margin: 0; padding: 24px; font: 15px system-ui, sans-serif; background: #fff; color: #222; width: 1330px; }
h1 { font-size: 20px; margin: 0 0 6px; } p { margin: 0 0 14px; color: #444; } h2 { font-size: 16px; margin: 22px 0 8px; }
h2 span { font-weight: 400; color: #555; font-size: 14px; margin-left: 8px; }
.row { display: flex; align-items: flex-start; gap: 12px; margin-bottom: 10px; }
.row img { border: 1px solid #ccc; border-radius: 4px; display: block; }
.lbl { width: 80px; font-weight: 600; padding-top: 6px; }
</style>
<h1>Kontrast: vorher / nachher</h1>
<p>Links die Seitenleiste („SuperDoc“, Suchfeld, Strg+K), rechts die Kopfleiste („Gespeichert“, Ansichtsknöpfe Lesen / Text). Maßstab 1,5×.</p>
<h2>Hell <span>faint #9a9fab → #696c74 (2,5 → 4,9 : 1) · muted #6b7080 → #676c7b (4,3 → 4,6 : 1)</span></h2>
${row('light-before', 'Vorher')}${row('light-after', 'Nachher')}
<h2>Dunkel <span>faint #5f6572 → #818590 (2,9 → 4,6 : 1)</span></h2>
${row('dark-before', 'Vorher')}${row('dark-after', 'Nachher')}`;
const ctx = await h.browser.newContext({ viewport: { width: 1380, height: 600 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.setContent(html);
await page.screenshot({ path: out, fullPage: true });
await h.close();
fs.existsSync(out) && console.log('written', out);
