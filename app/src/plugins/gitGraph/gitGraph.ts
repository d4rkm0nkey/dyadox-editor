// Drawing of the git graph. The type is in plugin.ts; this part is loaded when the first one is drawn.
//
// Two directions from one layout: along the time axis every commit has a slot, across it every branch has a lane.
//   lr  branches as rows with their name at the left, the message of a commit below its dot
//   tb  branches as narrow columns, one row per commit with the message at the right (like `git log --graph`)
// Without the attribute `direction` the graph runs to the right as long as it fits the column, otherwise down.
//
// Lines between two lanes run along the lanes and change them between two slots, where no text stands: a new branch
// right after its base commit, a merge right before the merge commit, so the two never lie on top of each other.
import { t, translate, type MessageKey, type Params } from '../../core/i18n';
import { docLang } from '../../core/i18n/docLang';
import { lineNumber } from '../../core/scan';
import { wrapLabel, type P } from '../graph/route';
import { textWidth } from '../charts';
import { addStepPlayer } from '../spotlight';
import { colorOf, laneColor, TEXT, TAG } from './look';
import { parseGitGraph, type GitModel } from './model';

/** Text inside the diagram: in the document language, like the rest of the page. */
const dt = (key: MessageKey, params?: Params) => translate(docLang(), key, params);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const slug = (s: string) => s.toLowerCase().replace(/\s+/g, '-');

const LINE = 16, TAG_H = 18;
const DOT = 6, RADIUS = 8;
/** Widest message below a dot (lr), and the room between two slots for the lines that change lanes. */
const SLOT_TEXT = 108, GUTTER = 24, SLOT_MIN = 44;
/** Distance of a changing line from the border of two slots: new branches before it, merges behind it. */
const OFF = 5;
/** Distance of two lanes (tb) */
const LANE = 26;
const NAME_MAX = 190;

/** Path through right-angled points with rounded corners. */
function road(pts: P[]): string {
  const p = pts.filter((q, i) => !i || q.x !== pts[i - 1].x || q.y !== pts[i - 1].y);
  let d = `M${p[0].x} ${p[0].y}`;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], c = p[i + 1];
    if (!c || (a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)) { d += ` L${b.x} ${b.y}`; continue; }
    const ab = Math.hypot(b.x - a.x, b.y - a.y), bc = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(RADIUS, ab / 2, bc / 2);
    d += ` L${b.x - ((b.x - a.x) / ab) * r} ${b.y - ((b.y - a.y) / ab) * r} Q${b.x} ${b.y} ${b.x + ((c.x - b.x) / bc) * r} ${b.y + ((c.y - b.y) / bc) * r}`;
  }
  return d;
}

/** What a commit says, for a merge or cherry-pick without a message the branches ("develop → main"). */
function described(g: GitModel, i: number): { text: string; auto: boolean } {
  const c = g.commits[i];
  if (c.message || c.from === undefined) return { text: c.message, auto: false };
  return { text: `${g.branches[c.from].name} → ${g.branches[c.branch].name}`, auto: true };
}

/** The same for screen readers: one sentence per commit. */
function sentence(g: GitModel, i: number): string {
  const c = g.commits[i], to = g.branches[c.branch], from = c.from !== undefined ? g.branches[c.from].name : '';
  const first = g.commits.findIndex((x) => x.branch === c.branch) === i;
  const base = first && to.base !== null ? ` (${dt('views.gitAriaFrom', { name: g.branches[g.commits[to.base].branch].name })})` : '';
  const what = c.kind === 'merge' ? dt('views.gitAriaMerge', { from, to: to.name }) : c.kind === 'pick' ? dt('views.gitAriaPick', { from, to: to.name }) : to.name + base;
  return [what, c.message, c.tags.join(', ')].filter(Boolean).join(': ');
}

interface Drawn { w: number; h: number; svg: string }

export function drawGitGraph(g: GitModel, direction: 'lr' | 'tb', width: number, measure: (s: string, size: number, weight: number) => number): Drawn {
  const lr = direction === 'lr';
  const text = (s: string) => measure(s, TEXT, 400);
  const n = g.commits.length;
  const lane = (b: number) => `b${colorOf(b)}`;
  const firstOf = g.branches.map((_, b) => g.commits.findIndex((c) => c.branch === b));
  const names = g.branches.map((b) => {
    let s = b.name;
    while (s.length > 4 && measure(s, TEXT, 650) > NAME_MAX) s = `${s.replace(/…$/, '').slice(0, -1)}…`;
    return { s, w: Math.ceil(measure(s, TEXT, 650)) + 18 };
  });
  const tagW = (tag: string) => Math.ceil(measure(tag, TAG, 650)) + 12;
  const tagsW = (i: number) => g.commits[i].tags.reduce((s, x) => s + tagW(x) + 4, 0);

  const out: string[] = [], dots: string[] = [], texts: string[][] = g.commits.map(() => []);
  const nameBox = (b: number, x: number, y: number) => `<g class="${lane(b)}"><title>${esc(g.branches[b].name)}</title><rect class="name-box" x="${x}" y="${y - 11}" width="${names[b].w}" height="22" rx="5"/>`
    + `<text class="name" x="${x + names[b].w / 2}" y="${y + 4.5}" text-anchor="middle">${esc(names[b].s)}</text></g>`;
  const tagBoxes = (i: number, x: number, y: number) => {
    let at = x;
    return g.commits[i].tags.map((tag) => {
      const w = tagW(tag), s = `<rect class="tag-box" x="${at}" y="${y}" width="${w}" height="${TAG_H}" rx="4"/><text class="tag" x="${at + w / 2}" y="${y + 13}" text-anchor="middle">${esc(tag)}</text>`;
      at += w + 4;
      return s;
    }).join('');
  };
  const lines = (ls: string[], x: number, y: number, anchor: string, cls = '') => ls.map((l, k) => `<text class="msg${cls}" x="${x}" y="${y + k * LINE}"${anchor}>${esc(l)}</text>`).join('');

  /** Middle and half size of every slot along the time axis; middle of every lane across it */
  const at: number[] = [], half: number[] = [], across: number[] = [];
  /** Border between a lane and the one before it */
  const top: number[] = [];
  /** Left edge of the texts (tb) */
  const textX = DOT + 4 + (g.branches.length - 1) * LANE + DOT + 14;
  let w: number, h: number;
  if (lr) {
    const left = Math.max(...names.map((x) => x.w)) + 14;
    const wrapped = g.commits.map((c) => (c.message ? wrapLabel(c.message, text, Math.max(SLOT_TEXT, Math.min(160, text(c.message) / 4))) : []));
    let x = left;
    for (let i = 0; i < n; i++) {
      half[i] = Math.max(SLOT_MIN, Math.ceil(Math.max(0, ...wrapped[i].map(text), tagsW(i))) + GUTTER) / 2;
      at[i] = x + half[i];
      x += 2 * half[i];
    }
    w = Math.ceil(x);
    let y = 0;
    g.branches.forEach((_, b) => {
      const own = g.commits.map((c, i) => (c.branch === b ? i : -1)).filter((i) => i >= 0);
      const above = own.some((i) => g.commits[i].tags.length) ? TAG_H + 18 : 18;
      top[b] = y;
      across[b] = y + above;
      y = across[b] + 20 + Math.max(0, ...own.map((i) => wrapped[i].length)) * LINE;
    });
    h = y;
    g.branches.forEach((_, b) => {
      out.push(nameBox(b, 1, across[b]));
      const from = g.branches[b].base !== null ? at[g.branches[b].base!] + half[g.branches[b].base!] - OFF : at[firstOf[b]];
      if (from > names[b].w + 8) out.push(`<line class="guide" x1="${names[b].w + 6}" x2="${from}" y1="${across[b]}" y2="${across[b]}"/>`);
    });
    for (let i = 0; i < n; i++) {
      const c = g.commits[i], y0 = across[c.branch];
      texts[i].push(lines(wrapped[i], at[i], y0 + 23, ' text-anchor="middle"'));
      if (c.tags.length) texts[i].push(tagBoxes(i, at[i] - (tagsW(i) - 4) / 2, y0 - 12 - TAG_H));
    }
  } else {
    g.branches.forEach((_, b) => { across[b] = DOT + 4 + b * LANE; top[b] = across[b] - LANE / 2; });
    const x0 = textX;
    let y = 0, right = 0;
    for (let i = 0; i < n; i++) {
      const c = g.commits[i], d = described(g, i);
      const label = firstOf[c.branch] === i;
      const x = x0 + (label ? names[c.branch].w + 8 : 0), tw = tagsW(i);
      const ls = d.text ? wrapLabel(d.text, text, Math.max(120, width - x - tw - 8)) : [];
      const th = Math.max(1, ls.length) * LINE;
      half[i] = (th + 16) / 2;
      // dot, name and tags stand beside the first line
      at[i] = y + 8 + LINE / 2;
      if (label) texts[i].push(nameBox(c.branch, x0, at[i]));
      texts[i].push(lines(ls, x, at[i] + 4.5, '', d.auto ? ' auto' : ''));
      const mw = Math.max(0, ...ls.map(text));
      if (c.tags.length) texts[i].push(tagBoxes(i, x + mw + (mw ? 8 : 0), at[i] - TAG_H / 2));
      right = Math.max(right, x + mw + 8 + tw);
      y += 2 * half[i];
    }
    w = Math.ceil(right);
    h = y;
  }
  /** Border between slot i and the next one. In tb a slot is as high as its text and the dot is not in its middle. */
  const ends = lr ? at.map((a, i) => a + half[i]) : half.reduce<number[]>((s, x) => [...s, (s.at(-1) ?? 0) + 2 * x], []);
  const pt = (time: number, cross: number): P => (lr ? { x: time, y: cross } : { x: cross, y: time });
  const cx = (i: number) => across[g.commits[i].branch];

  /** From commit `a` to the first commit `b` of a new branch: changes lanes right after a */
  const branchOff = (a: number, b: number) => road([pt(at[a], cx(a)), pt(ends[a] - OFF, cx(a)), pt(ends[a] - OFF, cx(b)), pt(at[b], cx(b))]);
  /**
   * From commit `a` into commit `b` on another lane: stays on its lane until right before b. With other commits on the
   * way it would seem to come from the last one of them, so then it leaves right after a and runs between the lanes.
   */
  const into = (a: number, b: number) => {
    const turn = ends[b - 1] + OFF, from = g.commits[a].branch, to = g.commits[b].branch;
    if (!g.commits.some((c, i) => i > a && i < b && c.branch === from)) return road([pt(at[a], cx(a)), pt(turn, cx(a)), pt(turn, cx(b)), pt(at[b], cx(b))]);
    const gap = top[to > from ? to : to + 1];
    return road([pt(at[a], cx(a)), pt(ends[a], cx(a)), pt(ends[a], gap), pt(turn, gap), pt(turn, cx(b)), pt(at[b], cx(b))]);
  };
  const roads: string[] = [], lanes: string[] = [];
  const lastOn: (number | undefined)[] = [];
  g.commits.forEach((c, i) => {
    const step = ` data-step="${i + 1}"`, prev = lastOn[c.branch], base = g.branches[c.branch].base;
    if (prev !== undefined) lanes.push(`<path class="road ${lane(c.branch)}"${step} d="${road([pt(at[prev], cx(i)), pt(at[i], cx(i))])}"/>`);
    else if (base !== null) roads.push(`<path class="road ${lane(c.branch)}"${step} d="${branchOff(base, i)}"/>`);
    const other = c.kind === 'merge' ? c.parents.at(-1) : c.picked;
    if (other !== undefined && g.commits[other].branch !== c.branch) {
      roads.push(`<path class="road ${c.kind} ${lane(g.commits[other].branch)}"${step} d="${into(other, i)}"/>`);
    }
    lastOn[c.branch] = i;
    const p = pt(at[i], cx(i));
    const cls = [c.kind, lane(c.branch), ...c.tags.map((x) => `t-${slug(x)}`)].join(' ');
    dots.push(`<g class="${esc(cls)}"${step} data-i="${i}"><circle class="dot" cx="${p.x}" cy="${p.y}" r="${c.kind === 'commit' ? DOT + 1 : DOT - 0.5}"${c.kind === 'pick' ? ` style="fill:${laneColor(colorOf(g.commits[c.picked!].branch))}"` : ''}/>${texts[i].join('')}</g>`);
  });
  // a branch without commits: a piece of its lane with an open end, in tb down to a row with its name
  g.branches.forEach((b, k) => {
    if (firstOf[k] >= 0 || b.base === null) return;
    const turn = ends[b.base] - OFF;
    let end = turn + 40;
    if (lr) w = Math.max(w, end + 2);
    else {
      end = h + 8 + LINE / 2;
      h += 32;
      w = Math.max(w, textX + names[k].w + 2);
      dots.push(nameBox(k, textX, end));
    }
    roads.push(`<path class="road ${lane(k)}" d="${road([pt(at[b.base], cx(b.base)), pt(turn, cx(b.base)), pt(turn, across[k]), pt(end, across[k])])}"/>`);
  });
  return { w, h, svg: out.join('') + roads.join('') + lanes.join('') + dots.join('') };
}

export function renderGitGraph(root: ShadowRoot, raw: string, attrs: Record<string, string>, width: number) {
  const g = parseGitGraph(raw);
  const wrap = document.createElement('div');
  wrap.className = 'gg';
  // other children stay: the buttons of the page are there before this part has loaded
  root.querySelector('.gg')?.remove();
  root.prepend(wrap);
  const errors = g.errors.map((e) => `<div class="sd-err">${esc(t('views.atLine', { line: lineNumber(raw, e.line), text: e.message }))}</div>`).join('');
  if (!g.commits.length) { wrap.innerHTML = errors || `<div class="sd-err">${esc(t('views.gitEmpty'))}</div>`; return; }
  const family = getComputedStyle(wrap).fontFamily;
  const measure = (s: string, size: number, weight: number) => textWidth(s, size, weight, family);
  const wanted = (attrs.direction ?? '').trim().toLowerCase();
  let direction: 'lr' | 'tb' = wanted === 'tb' ? 'tb' : 'lr';
  let d = drawGitGraph(g, direction, width, measure);
  if (wanted !== 'lr' && direction === 'lr' && d.w > width) d = drawGitGraph(g, direction = 'tb', width, measure);
  wrap.classList.add(direction);
  wrap.style.setProperty('--sd-w', `${d.w}px`);
  wrap.style.setProperty('--sd-h', `${d.h}px`);
  wrap.setAttribute('role', 'figure');
  wrap.setAttribute('aria-label', dt('views.gitTitle'));
  wrap.innerHTML = `<svg width="${d.w}" height="${d.h}" viewBox="0 0 ${d.w} ${d.h}" aria-hidden="true">${d.svg}</svg>`
    + `<ol class="sr">${g.commits.map((_, i) => `<li>${esc(sentence(g, i))}</li>`).join('')}</ol>${errors}`;
  addStepPlayer(root);
}
