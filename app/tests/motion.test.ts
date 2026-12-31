// Motion of the interface (docs/34-gestaltung.md, "Bewegung", ui/motion.ts): opening a page is never slowed (the new
// content and the sheet color of the active tree row are there in the first frame, nothing fades or slides them in),
// the marker bar of the tree glides to the new row but jumps when the next move follows within 150 ms, and with
// `prefers-reduced-motion: reduce` nothing in the chrome travels (bar, palette, dialog, toast): only fades are left.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`motion: skipped (${skip})`);
  process.exit(0);
}

interface Landed {
  /** ms between the click and the row becoming active */
  after: number;
  /** In the first frame after the row became active: */
  crumb: string;
  contentHasTitle: boolean;
  rowBg: string;
  sheetBg: string;
  /** Opacity of the editor and its ancestors, multiplied */
  opacity: number;
  /** Running animations and transitions in the editor (name or property) */
  editorMotion: string[];
  /** Distance of the bar from where it belongs next to the new row, and its running transitions */
  barOff: number;
  barMotion: string[];
}

/**
 * Clicks the tree row of `key` (after clicking `first`, if given, and waiting until that one is active) and
 * reports what the first frame after the activation shows. Everything runs inside the page, so the times are real.
 */
function clickRows(page: Page, keys: string[], title: string): Promise<Landed> {
  return page.evaluate(([keys, title]) => new Promise<Landed>((resolve, reject) => {
    const tree = document.querySelector<HTMLElement>('.tree')!;
    const row = (k: string) => tree.querySelector<HTMLElement>(`.row[data-key="${CSS.escape(k)}"]`)!;
    // (not counted: the blinking text cursor and hover affordances such as the heading link button, which are feedback)
    const motion = (el: Element, subtree: boolean) => el.getAnimations({ subtree }).filter((a) => a.playState === 'running'
      && !((a.effect as KeyframeEffect).target as Element | null)?.closest('button, .cm-cursorLayer'))
      .map((a) => `${(a.effect as KeyframeEffect).target?.className}: ${(a as CSSTransition).transitionProperty ?? (a as CSSAnimation).animationName ?? '?'}`);
    let i = 0, clickedAt = 0;
    const next = () => { clickedAt = performance.now(); row(keys[i]).click(); };
    const mo = new MutationObserver(() => {
      if (!row(keys[i])?.classList.contains('sel')) return;
      const after = performance.now() - clickedAt;
      if (++i < keys.length) { next(); return; }
      mo.disconnect();
      const r = row(keys[i - 1]);
      const rowBg = getComputedStyle(r).backgroundColor;
      requestAnimationFrame(() => {
        const editor = document.querySelector<HTMLElement>('.editor');
        if (!editor) return reject(new Error('no editor'));
        let opacity = 1;
        for (let e: HTMLElement | null = editor; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
        const bar = tree.querySelector<HTMLElement>('.sd-glide-bar')!;
        // The bar's place when it has arrived: its transform at the end, i.e. where it would be without a running transition
        const rr = r.getBoundingClientRect(), br = bar.getBoundingClientRect();
        const want = rr.top + (rr.height - 16) / 2;
        resolve({
          after,
          crumb: document.querySelector('.crumbs .crumb.cur')?.textContent?.trim() ?? '',
          contentHasTitle: (editor.querySelector('.cm-content')?.textContent ?? '').includes(title),
          rowBg, sheetBg: getComputedStyle(editor).backgroundColor, opacity,
          editorMotion: motion(editor, true),
          barOff: Math.abs(br.top - want),
          barMotion: motion(bar, false),
        });
      });
    });
    mo.observe(tree, { subtree: true, attributes: true, attributeFilter: ['class'] });
    next();
    setTimeout(() => reject(new Error(`row ${keys[i]} never became active`)), 8000);
  }), [keys, title] as const);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/Einstieg.md');
  // tsx names the helper functions inside page.evaluate with esbuild's __name, which the page does not have
  await page.evaluate('globalThis.__name = (f) => f');
  const bar = page.locator('.tree > .sd-glide-bar');
  assert.equal(await bar.count(), 1, 'the tree has one gliding bar');
  assert.equal(await page.locator('.tree .row.sel').evaluate((r) => getComputedStyle(r, '::before').content), 'none', 'the row draws no bar of its own beside it');

  // ------------------------------------------------------------------------------------------- (a) never slowed
  await page.waitForTimeout(400);
  const a = await clickRows(page, ['KI.md'], 'KI');
  assert.match(a.crumb, /KI/, 'the new page is open in the first frame');
  assert.ok(a.contentHasTitle, 'its text is in the editor in the first frame');
  assert.equal(a.opacity, 1, 'the page is not faded in');
  assert.deepEqual(a.editorMotion, [], 'nothing in the page moves or fades when it opens');
  assert.equal(a.rowBg, a.sheetBg, 'the active row has the sheet color at once');
  assert.deepEqual(a.barMotion, ['sd-glide-bar sd-glide-y: transform'], 'the bar glides to the new row (a move after a pause)');

  // ------------------------------------------------------------------------------------------- (b) quick moves jump
  // Two moves within 150 ms (as with a held key): the second one jumps. The pages are short, so opening one takes
  // far less than 150 ms; a slow machine gets a few tries.
  await page.waitForTimeout(400);
  let quick: Landed | null = null;
  for (let i = 0; i < 4 && !quick; i++) {
    const pair = i % 2 ? ['KI.md', 'Schreiben.md'] : ['Schreiben.md', 'KI.md'];
    const b = await clickRows(page, pair, pair[1] === 'KI.md' ? 'KI' : 'Schreiben');
    if (b.after < 150) quick = b;
    else console.log(`motion: opening took ${Math.round(b.after)} ms, trying again`);
    await page.waitForTimeout(400);
  }
  assert.ok(quick, 'a page opened within 150 ms of the one before');
  assert.deepEqual(quick.barMotion, [], 'a quick second move does not glide');
  assert.ok(quick.barOff < 1, `the bar is at its row at once (off by ${quick.barOff} px)`);
  // The bar sits at the row in both axes, also after gliding
  await page.waitForTimeout(400);
  const place = await page.evaluate(() => {
    const r = document.querySelector('.tree .row.sel')!.getBoundingClientRect();
    const b = document.querySelector('.tree > .sd-glide-bar')!.getBoundingClientRect();
    return { dx: b.left - r.left, dy: b.top - r.top - (r.height - 16) / 2, w: b.width, h: b.height };
  });
  assert.deepEqual({ ...place, dy: Math.round(place.dy) }, { dx: 2, dy: 0, w: 4, h: 16 }, 'the bar is 4 × 16, 2 px into the row, centered');

  // The mode switch: a horizontal bar under the chosen part, joined corners unchanged
  const sw = await page.evaluate(() => {
    const g = document.querySelector<HTMLElement>('.modes.btn-group')!;
    const parts = [...g.querySelectorAll<HTMLElement>(':scope > :not(.sd-glide-bar)')];
    const on = g.querySelector<HTMLElement>('[aria-pressed="true"]')!.getBoundingClientRect();
    const b = g.querySelector<HTMLElement>(':scope > .sd-glide-bar')!.getBoundingClientRect();
    return {
      bar: { w: b.width, h: b.height, dx: Math.round(b.left + b.width / 2 - (on.left + on.width / 2)), dy: Math.round(b.top - on.bottom) },
      lastRight: getComputedStyle(parts[parts.length - 1]).borderTopRightRadius,
      firstRight: getComputedStyle(parts[0]).borderTopRightRadius,
    };
  });
  assert.deepEqual(sw.bar, { w: 16, h: 4, dx: 0, dy: 3 }, 'the switch bar is 16 × 4, centered 3 px below the chosen part');
  assert.equal(sw.lastRight, '8px', 'the last part keeps its outer corner');
  assert.equal(sw.firstRight, '3px', 'inner corners are joined');

  // With motion: the palette rises from 4 px, a dialog grows, a toast rises
  // (their names are noted as they start and the keyframes read from the styles: on a busy computer a short animation is
  // over before the test could ask the element for it)
  await page.evaluate(() => {
    const started: { el: Element; name: string }[] = [];
    Object.assign(window, { started });
    document.addEventListener('animationstart', (e) => started.push({ el: e.target as Element, name: e.animationName }), true);
  });
  const keyframeProps = async (sel: string) => {
    const props = () => page.locator(sel).first().evaluate((el) => {
      const names = (window as unknown as { started: { el: Element; name: string }[] }).started.filter((s) => el.contains(s.el)).map((s) => s.name);
      return [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules])
        .filter((rule): rule is CSSKeyframesRule => rule instanceof CSSKeyframesRule && names.includes(rule.name))
        .flatMap((rule) => [...rule.cssRules]).flatMap((k) => [...(k as CSSKeyframeRule).style]);
    });
    for (let i = 0; i < 40 && !(await props()).length; i++) await page.waitForTimeout(50);
    return props();
  };
  await page.keyboard.press('Control+k');
  await page.locator('.pal').waitFor();
  assert.ok(await page.locator('.pal input').evaluate((i) => i === document.activeElement), 'the palette input has the focus at once');
  assert.ok((await keyframeProps('.pal')).includes('transform'), 'the palette moves as it appears');
  await page.keyboard.press('Escape');
  await page.locator('.pal').waitFor({ state: 'detached' });

  // ------------------------------------------------------------------------------------------- (c) little motion
  await page.emulateMedia({ reducedMotion: 'reduce' });
  /** Transitions of transform-like properties with a duration (also on ::before / ::after) */
  const travels = (sel: string) => page.locator(sel).first().evaluate((el) => {
    const out: string[] = [];
    for (const e of [el, ...el.querySelectorAll('*')]) {
      for (const pseudo of [null, '::before', '::after']) {
        const cs = getComputedStyle(e, pseudo);
        const props = cs.transitionProperty.split(',').map((s) => s.trim());
        const durs = cs.transitionDuration.split(',').map((s) => parseFloat(s));
        props.forEach((p, i) => { if (/^(all|transform|translate|scale|rotate|left|top|width|height)$/.test(p) && durs[i % durs.length] > 0) out.push(`${e.className}${pseudo ?? ''}: ${p}`); });
      }
    }
    for (const a of el.getAnimations({ subtree: true })) {
      if ((a.effect as KeyframeEffect).getKeyframes().some((k) => 'transform' in k || 'translate' in k || 'scale' in k)) out.push(`animation ${(a as CSSAnimation).animationName}`);
    }
    return out;
  });
  assert.deepEqual(await travels('.tree > .sd-glide-bar'), [], 'the tree bar jumps');
  assert.deepEqual(await travels('.modes > .sd-glide-bar'), [], 'the switch bar jumps');
  await page.keyboard.press('Control+k');
  await page.locator('.pal').waitFor();
  assert.deepEqual(await travels('.sd-overlay'), [], 'the palette only fades');
  assert.ok((await keyframeProps('.pal')).includes('opacity'), 'but it does fade');
  await page.keyboard.press('Escape');
  await page.locator('.pal').waitFor({ state: 'detached' });
  await page.keyboard.press('Control+,');
  await page.locator('.st').waitFor();
  assert.deepEqual(await travels('.st'), [], 'the settings dialog and its switches only fade or jump');
  await page.keyboard.press('Escape');
  await page.locator('.st').waitFor({ state: 'detached' });
  // A toast: cutting a tree entry tells so
  await page.locator('.tree .row[data-key="KI.md"]').focus();
  await page.keyboard.press('Control+x');
  await page.locator('.toasts .toast').waitFor();
  assert.deepEqual(await travels('.toasts'), [], 'the toast only fades in');
  await page.keyboard.press('Escape');
  await page.context().close();
} finally {
  await h.close();
}
console.log('motion: ok');
