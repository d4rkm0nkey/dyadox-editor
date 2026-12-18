// Spotlight: one part of a diagram stands out, the rest is dimmed (host class plus a mark on the lit parts). Two uses, plus a bar of the same make:
// - Step player: plays a diagram with numbered steps (sequence, domain story) step by step. The diagram marks its parts:
//   data-step="3" is step 3 itself (click jumps there), data-steps="1 3" something that takes part in steps 1 and 3 (an
//   actor), data-steps="" something in no step. Under the diagram a bar with start, back, next and end; ← → (also ↑ ↓)
//   step while the bar has the focus (commands steps.*). Space plays a selected diagram in the page and the one in the
//   full screen: it starts, goes on and after the last step shows everything again (md.play, fullscreen.play).
// - Tag filter: chips above a graph diagram, one per free tag; a chip lights the elements with that tag
//   (data-tags="a,b") and the connections between two of them.
// - Variant switch: buttons above a graph diagram with variants (graph/model.ts); every variant is drawn in its own box
//   (data-variant, '' for the base), the switch shows one of them.
// All three also work in the built site (dyadox build): there the bars arrive as HTML and a small script wires them up again.
import { translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';
import type { bindCommand, focusedElement } from '../core/commands';

export const SPOTLIGHT_CSS = `
.sd-play { display: flex; align-items: center; gap: 4px; margin-top: 6px; font: 12px var(--doc-font); color: var(--doc-muted); }
:is(.sd-play, .sd-tags, .sd-variants) button { font: inherit; color: inherit; background: var(--doc-bg); border: 1px solid var(--doc-border); border-radius: 8px; padding: 2px 9px; cursor: pointer; }
:is(.sd-play, .sd-tags, .sd-variants) button:focus-visible { outline: 2px solid var(--doc-primary); outline-offset: 2px; }
:is(.sd-play, .sd-tags, .sd-variants) button:hover, :is(.sd-tags, .sd-variants) [aria-pressed="true"] { color: var(--doc-primary); border-color: var(--doc-primary); }
.sd-play-at { min-width: 44px; text-align: center; font-variant-numeric: tabular-nums; }
:host(:not(.sd-playing)) .sd-play > :not([data-a="start"]), :host(.sd-playing) .sd-play [data-a="start"] { display: none; }
:host(.sd-playing) :is([data-step], [data-steps]):not(.sd-on) { opacity: .18; transition: opacity .15s; }
:host(.sd-playing) [data-step] { pointer-events: auto; cursor: pointer; }
:is(.sd-tags, .sd-variants) { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; font: 12px var(--doc-font); color: var(--doc-muted); }
:host(.sd-filtering) :is(.sd-node, .sd-graph-edges > [data-from]):not(.sd-tag-on) { opacity: .18; transition: opacity .15s; }
/* hidden, but still laid out (a variant is measured while it is drawn) and visible (the arrowheads of every variant are those of the first) */
.sd-variant:not(.sd-variant-on) { height: 0; overflow: hidden; }
@media print { .sd-play, .sd-tags, .sd-variants { display: none; } }
`;

/** Adds the bar under the diagram in `root` if it has two or more steps (again on every drawing). */
export function addStepPlayer(root: ShadowRoot) {
  root.querySelector('.sd-play')?.remove();
  (root.host as HTMLElement).classList.remove('sd-playing');
  if (new Set(Array.from(root.querySelectorAll('[data-step]'), (e) => e.getAttribute('data-step'))).size < 2) return;
  // in the document language, like the diagram: the bar is part of the page, also in the built site
  const dt = (key: 'playStart' | 'playBack' | 'playNext' | 'playEnd' | 'playLabel') => translate(docLang(), `views.${key}`);
  const bar = document.createElement('div');
  bar.className = 'sd-play';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', dt('playLabel'));
  bar.innerHTML = `<button type="button" data-a="start">▶ ${dt('playStart')}</button><button type="button" data-a="back">‹</button>`
    + '<span class="sd-play-at" aria-live="polite"></span><button type="button" data-a="next">›</button><button type="button" data-a="end">✕</button>';
  for (const [a, key] of [['back', 'playBack'], ['next', 'playNext'], ['end', 'playEnd']] as const) {
    const b = bar.querySelector(`[data-a="${a}"]`)!;
    b.setAttribute('title', dt(key));
    b.setAttribute('aria-label', dt(key));
  }
  bar.dataset.scope = 'steps';
  root.append(bar);
  players.set(bar, wireStepPlayer(root));
}

/**
 * Makes the bar in `root` work; returns the step to the next (+1) or previous (-1) step, false when it does not play.
 * With `space` it also starts, and the step after the last one ends.
 * Uses nothing from outside the function: the built site gets its source text (server/build.ts).
 */
export function wireStepPlayer(root: ShadowRoot) {
  const bar = root.querySelector<HTMLElement>('.sd-play')!;
  const steps = [...new Set(Array.from(root.querySelectorAll('[data-step]'), (e) => Number(e.getAttribute('data-step'))))].sort((a, b) => a - b);
  let at = -1;
  const show = (i: number, focus?: string) => {
    at = Math.max(-1, Math.min(i, steps.length - 1));
    const n = String(steps[at]);
    root.host.classList.toggle('sd-playing', at >= 0);
    root.querySelectorAll('[data-step], [data-steps]').forEach((e) => e.classList.toggle('sd-on', at >= 0
      && (e.getAttribute('data-step') === n || (e.getAttribute('data-steps') ?? '').split(' ').includes(n))));
    bar.querySelector('.sd-play-at')!.textContent = at >= 0 ? `${at + 1} / ${steps.length}` : '';
    if (focus) bar.querySelector<HTMLElement>(`[data-a="${focus}"]`)!.focus();
  };
  bar.addEventListener('click', (e) => {
    const a = (e.target as Element).closest('button')?.getAttribute('data-a');
    if (a === 'start') show(0, 'next');
    else if (a === 'back') show(Math.max(0, at - 1));
    else if (a === 'next') show(at + 1);
    else if (a === 'end') show(-1, 'start');
  });
  // the next drawing brings a new bar: this one's listener on the root goes
  const onStep = (e: Event) => {
    if (!bar.isConnected) return root.removeEventListener('click', onStep);
    const step = at >= 0 && (e.target as Element).closest('[data-step]')?.getAttribute('data-step');
    if (step) show(steps.indexOf(Number(step)), 'next');
  };
  root.addEventListener('click', onStep);
  return (d: number, space = false) => {
    if (space && at < 0) show(0);
    else if (space && d > 0 && at === steps.length - 1) show(-1);
    else if (at < 0) return false;
    else show(Math.max(0, at + d));
    return true;
  };
}

/** Adds the tag chips above the diagram in `root` if `tags` has any (again on every drawing). */
export function addTagFilter(root: ShadowRoot, tags: string[]) {
  root.querySelector('.sd-tags')?.remove();
  (root.host as HTMLElement).classList.remove('sd-filtering');
  if (!tags.length) return;
  const bar = document.createElement('div');
  bar.className = 'sd-tags';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', translate(docLang(), 'views.tagFilter'));
  for (const tag of tags) {
    const b = bar.appendChild(document.createElement('button'));
    b.type = 'button';
    b.dataset.tag = b.textContent = tag;
    b.setAttribute('aria-pressed', 'false');
  }
  root.prepend(bar);
  wireTagFilter(root);
}

/** Makes the chips in `root` work: one tag at a time, a second click shows all again. Self-contained like wireStepPlayer. */
export function wireTagFilter(root: ShadowRoot) {
  const bar = root.querySelector<HTMLElement>('.sd-tags')!;
  bar.addEventListener('click', (e) => {
    const chip = (e.target as Element).closest('button');
    if (!chip) return;
    const on = chip.getAttribute('aria-pressed') !== 'true';
    bar.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(on && b === chip)));
    const lit = new Set<string>();
    root.querySelectorAll<HTMLElement>('.sd-node[data-tags]').forEach((n) => {
      const hit = on && n.dataset.tags!.split(',').includes(chip.dataset.tag!);
      n.classList.toggle('sd-tag-on', hit);
      if (hit) lit.add(n.dataset.id!);
    });
    root.querySelectorAll('.sd-graph-edges > [data-from]').forEach((g) => g.classList.toggle('sd-tag-on', lit.has(g.getAttribute('data-from')!) && lit.has(g.getAttribute('data-to')!)));
    root.host.classList.toggle('sd-filtering', on);
  });
}

/** Adds the variant buttons above the diagram in `root` if `names` has a variant besides the base ''; keeps the shown variant (again on every drawing). */
export function addVariantSwitch(root: ShadowRoot, names: string[]) {
  const old = root.querySelector('.sd-variants');
  const shown = old?.querySelector<HTMLElement>('[aria-pressed="true"]')?.dataset.variant;
  old?.remove();
  if (names.length < 2) return;
  const bar = document.createElement('div');
  bar.className = 'sd-variants';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', translate(docLang(), 'views.variantLabel'));
  for (const name of names) {
    const b = bar.appendChild(document.createElement('button'));
    b.type = 'button';
    b.dataset.variant = name;
    b.textContent = name || translate(docLang(), 'views.variantBase');
    b.setAttribute('aria-pressed', String(name === (names.includes(shown!) ? shown : names[0])));
  }
  root.prepend(bar);
  wireVariantSwitch(root);
}

/** Makes the variant buttons in `root` work: shows the variant of the pressed button. Self-contained like wireStepPlayer. */
export function wireVariantSwitch(root: ShadowRoot) {
  const bar = root.querySelector<HTMLElement>('.sd-variants')!;
  const show = (b: HTMLElement) => {
    bar.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    root.querySelectorAll<HTMLElement>('.sd-variant').forEach((v) => {
      v.classList.toggle('sd-variant-on', v.dataset.variant === b.dataset.variant);
      v.inert = v.dataset.variant !== b.dataset.variant;
    });
  };
  bar.addEventListener('click', (e) => {
    const b = (e.target as Element).closest('button');
    if (b) show(b);
  });
  show(bar.querySelector<HTMLElement>('[aria-pressed="true"]')!);
}

/** Step function of every bar, for the arrow keys (commands steps.* and fullscreen.step*). */
const players = new WeakMap<Element, (d: number, space?: boolean) => boolean>();

/** Step function of the first diagram with a step player in `el`, also in diagrams inside diagrams. */
function playerIn(el: Element): ((d: number, space?: boolean) => boolean) | undefined {
  const walk = (r: ParentNode): Element | null => {
    for (const e of r.querySelectorAll('*')) {
      if (!e.shadowRoot) continue;
      const bar = e.shadowRoot.querySelector('.sd-play') ?? walk(e.shadowRoot);
      if (bar) return bar;
    }
    return null;
  };
  const bar = walk(el);
  return bar ? players.get(bar) : undefined;
}

/** Does `el` hold a diagram that plays step by step? */
export function hasPlayer(el: Element | null | undefined): boolean {
  return !!el && !!playerIn(el);
}

/** Space on a diagram: start, next step (`d` = 1) or previous (-1); after the last step everything again. */
export function playIn(el: Element, d: 1 | -1): boolean {
  return playerIn(el)?.(d, true) ?? false;
}

/** The arrow keys step the diagram whose bar has the focus. Commands come as parameters: this file also runs in the CLI. */
export function bindStepCommands(bind: typeof bindCommand, focus: typeof focusedElement) {
  const focused = () => {
    const bar = focus()?.closest('.sd-play');
    return bar && bar.getRootNode() instanceof ShadowRoot && (bar.getRootNode() as ShadowRoot).host.classList.contains('sd-playing') ? players.get(bar) : undefined;
  };
  for (const [id, d] of [['steps.next', 1], ['steps.back', -1], ['fullscreen.stepNext', 1], ['fullscreen.stepBack', -1]] as const) {
    bind(id, () => focused()?.(d), () => !!focused());
  }
}
