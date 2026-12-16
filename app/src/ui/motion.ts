// Motion of the interface (docs/34-gestaltung.md, "Bewegung"): the gliding marker bar, inert leaving elements and
// hints that only show after a delay. Durations and curves live in theme/app.css (--ui-dur-*, --ui-ease-*).
//
// The rule behind all of it: what was asked for is there at once, in the same frame. Motion only runs along with it,
// never before it, and nothing waits for it to end.
import { onBeforeUnmount, ref, watch, type ObjectDirective, type Ref, type WatchSource } from 'vue';

/** A move within this time after the one before (held j, fast Alt+arrow, key repeat) jumps instead of gliding. */
export const GLIDE_REPEAT_MS = 150;
/** Loading and saving hints show only after this time, so fast answers do not flicker. */
export const LATE_HINT_MS = 200;

export interface GlideOptions {
  /** The active item, as a selector inside the list (e.g. `.row.sel`, `[aria-pressed="true"]`). */
  active: string;
  /** `y`: a vertical bar (4 × 16) before the item, at its `--bar-x` (default 2 px); `x`: a horizontal bar (16 × 4) 3 px below it. */
  axis: 'x' | 'y';
}

export interface GlideBar {
  /** Measure again and move the bar (also called on its own on changes in the list and when it resizes). */
  update(): void;
  destroy(): void;
}

const SIZE = { x: { w: 16, h: 4 }, y: { w: 4, h: 16 } };

/**
 * Box of `el` in `host`'s content (scrolling with it), in the host's own pixels: a scale on an ancestor (a dialog
 * growing in) is divided out, so the place is right also when it is measured during that animation.
 */
function boxIn(el: HTMLElement, host: HTMLElement): { x: number; y: number; w: number; h: number } | null {
  const hr = host.getBoundingClientRect(), r = el.getBoundingClientRect();
  if (!host.offsetWidth || !hr.width) return null;
  const s = hr.width / host.offsetWidth;
  return {
    x: (r.left - hr.left) / s - host.clientLeft + host.scrollLeft,
    y: (r.top - hr.top) / s - host.clientTop + host.scrollTop,
    w: r.width / s, h: r.height / s,
  };
}

/**
 * One marker bar for a list: a single element that moves to the active item by `transform` alone, with
 * --ui-dur-flow and --ui-ease-flow. The item itself changes at once (its sheet color jumps); only the bar glides.
 * It jumps when it appears, when the same item only moved (layout), when the move follows the one before within
 * GLIDE_REPEAT_MS, when the way is longer than the visible part of the list, and when the item is out of sight.
 * The host gets `data-glide`, so CSS can drop the bar the item draws itself (::before / ::after) while this one is there.
 */
export function glideBar(host: HTMLElement, o: GlideOptions): GlideBar {
  const bar = document.createElement('span');
  bar.className = `sd-glide-bar sd-glide-${o.axis} sd-glide-off`;
  bar.setAttribute('aria-hidden', 'true');
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.append(bar);
  host.dataset.glide = o.axis;

  let item: Element | null = null;
  let at = { x: NaN, y: NaN };
  let movedAt = -Infinity;

  /** Put the bar at its place without gliding (also when it appears: a list that is new has its bar at once). */
  function place(x: number, y: number) {
    bar.style.transitionProperty = 'none';
    bar.style.transform = `translate(${x}px, ${y}px)`;
    void bar.offsetWidth; // commit the place before the transition comes back
    bar.style.transitionProperty = '';
  }

  function hide() {
    item = null;
    bar.classList.add('sd-glide-off');
  }

  function update() {
    const el = host.querySelector<HTMLElement>(o.active);
    if (!el || !el.getClientRects().length) return hide();
    const b = boxIn(el, host);
    if (!b) return hide();
    const s = SIZE[o.axis];
    const x = o.axis === 'y' ? b.x + (parseFloat(getComputedStyle(el).getPropertyValue('--bar-x')) || 2) : b.x + (b.w - s.w) / 2;
    const y = o.axis === 'y' ? b.y + (b.h - s.h) / 2 : b.y + b.h + 3;
    const appearing = !item || bar.classList.contains('sd-glide-off');
    const other = el !== item;
    item = el;
    if (x === at.x && y === at.y && !appearing) return;
    const now = performance.now();
    const quick = now - movedAt < GLIDE_REPEAT_MS;
    if (other) movedAt = now;
    const far = Math.abs(x - at.x) > host.clientWidth || Math.abs(y - at.y) > host.clientHeight;
    const hidden = b.y + b.h < host.scrollTop || b.y > host.scrollTop + host.clientHeight || b.x + b.w < host.scrollLeft || b.x > host.scrollLeft + host.clientWidth;
    at = { x, y };
    bar.classList.remove('sd-glide-off');
    if (appearing || !other || quick || far || hidden) place(x, y);
    else bar.style.transform = `translate(${x}px, ${y}px)`;
  }

  // Changes of the selection arrive as attribute changes; new rows as child changes. Both before the next frame.
  const mo = new MutationObserver((records) => { if (records.some((r) => r.target !== bar)) update(); });
  mo.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-current', 'aria-pressed', 'aria-checked', 'aria-selected'] });
  const ro = new ResizeObserver(() => update());
  ro.observe(host);
  update();

  return {
    update,
    destroy() {
      mo.disconnect();
      ro.disconnect();
      bar.remove();
      delete host.dataset.glide;
    },
  };
}

const GLIDE = Symbol('glide');
type GlideHost = HTMLElement & { [GLIDE]?: GlideBar };

/**
 * `v-glide-bar="{ active: '.row.sel', axis: 'y' }"`: a gliding marker bar for this list (glideBar). For a switch
 * (`.btn-group.switch`) `v-glide-bar` alone is enough: a horizontal bar under the chosen part.
 */
export const vGlideBar: ObjectDirective<GlideHost, GlideOptions | undefined> = {
  mounted(el, b) { el[GLIDE] = glideBar(el, b.value ?? { active: ':is(.on, [aria-pressed="true"], [aria-checked="true"])', axis: 'x' }); },
  updated(el) { el[GLIDE]?.update(); },
  beforeUnmount(el) { el[GLIDE]?.destroy(); delete el[GLIDE]; },
};

/**
 * For `<Transition @before-leave="leaveInert">`: a leaving element only fades and takes no input any more, so a key
 * or click during its fade already reaches what is behind it.
 */
export function leaveInert(el: Element) {
  (el as HTMLElement).inert = true;
}

/**
 * True once `source` has been true for `ms` (default LATE_HINT_MS), false at once when it turns false: for
 * hints of running work ("saving …", loading) that should not flicker when the work is done quickly.
 */
export function useLate(source: WatchSource<boolean>, ms = LATE_HINT_MS): Ref<boolean> {
  const late = ref(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  watch(source, (on) => {
    clearTimeout(timer);
    if (!on) { late.value = false; return; }
    if (!late.value) timer = setTimeout(() => { late.value = true; }, ms);
  }, { immediate: true });
  onBeforeUnmount(() => clearTimeout(timer));
  return late;
}

/**
 * Highlights `el` briefly where a jump landed (class `sd-landed`, a 600 ms CSS animation); the class goes on
 * animationend. Nothing waits for it.
 */
export function flashLanded(el: Element) {
  el.classList.remove('sd-landed');
  void (el as HTMLElement).offsetWidth; // restart when it lands on the same place again
  el.classList.add('sd-landed');
  el.addEventListener('animationend', () => el.classList.remove('sd-landed'), { once: true });
}
