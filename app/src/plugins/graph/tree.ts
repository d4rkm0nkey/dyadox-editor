// Tree layout (mind map, org chart): every subtree gets a band of its own across the tree, the children lie side by
// side in it and the parent is centred over them, so nothing overlaps. Pure computation, so it can be tested.
import type { Rect, P } from './route';

/** down: top to bottom; right: left to right; both: right and left of the root, balanced by height (mind map);
 *  list: one element per row, indented by depth (file tree) */
export type TreeMode = 'down' | 'right' | 'both' | 'list';

export interface Tree {
  roots: string[];
  children: Map<string, string[]>;
  parent: Map<string, string>;
  depth: Map<string, number>;
  /** Index of the main branch (child of a root) a node belongs to; roots have none */
  branch: Map<string, number>;
}

/**
 * Tree of `ids` along `edges` (in the order of the text): roots are the elements without an incoming edge, every
 * other element hangs below the first parent that reaches it. An element in a cycle without a root becomes a root.
 */
export function buildTree(ids: string[], edges: { from: string; to: string }[]): Tree {
  const t: Tree = { roots: [], children: new Map(), parent: new Map(), depth: new Map(), branch: new Map() };
  const targets = new Set(edges.filter((e) => e.from !== e.to).map((e) => e.to));
  const visit = (root: string) => {
    t.roots.push(root);
    t.depth.set(root, 0);
    for (const queue = [root]; queue.length;) {
      const id = queue.shift()!;
      for (const e of edges) if (e.from === id && ids.includes(e.to) && !t.depth.has(e.to)) {
        t.parent.set(e.to, id);
        t.depth.set(e.to, t.depth.get(id)! + 1);
        t.children.set(id, [...t.children.get(id) ?? [], e.to]);
        if (id === root) t.branch.set(e.to, t.children.get(id)!.length - 1);
        else if (t.branch.has(id)) t.branch.set(e.to, t.branch.get(id)!);
        queue.push(e.to);
      }
    }
  };
  for (const id of ids) if (!targets.has(id)) visit(id);
  for (const id of ids) if (!t.depth.has(id)) visit(id);
  return t;
}

/** Distance between a parent and its children */
const GAP_MAIN: Record<TreeMode, number> = { down: 40, right: 48, both: 40, list: 24 };
/** Distance between neighbouring subtrees */
const GAP_CROSS: Record<TreeMode, number> = { down: 20, right: 12, both: 6, list: 0 };
/** Distance of a box beside the stem from the stem, and between the rows there */
const STEM = 20, ROW = 12;
/** Most leaves side by side under one parent (top to bottom); more are stacked in pairs beside the stem */
export const MAX_ROW = 5;

/**
 * Positions (top left corner, from 0/0) for the boxes of `tree` with the given sizes. Leaves in `side` (staff
 * positions) stand in pairs left and right of the stem below their parent, before its other children, and so do
 * more than MAX_ROW leaves of one parent top to bottom; `beside` lists them.
 */
export function layoutTree(tree: Tree, size: Map<string, { w: number; h: number }>, mode: TreeMode, side = new Set<string>()): { rects: Map<string, Rect>; beside: Set<string> } {
  if (mode === 'list') {
    // rows in reading order, each indented by GAP_MAIN per level
    const rects = new Map<string, Rect>();
    let y = 0;
    const row = (id: string) => {
      const s = size.get(id)!;
      rects.set(id, { x: tree.depth.get(id)! * GAP_MAIN.list, y, w: s.w, h: s.h });
      y += s.h + GAP_CROSS.list;
      for (const k of tree.children.get(id) ?? []) row(k);
    };
    tree.roots.forEach(row);
    return { rects, beside: new Set() };
  }
  // m: along the tree (parent → child), c: across it
  const across = mode === 'down';
  const sz = (id: string) => { const s = size.get(id)!; return across ? { m: s.h, c: s.w } : { m: s.w, c: s.h }; };
  type Block = { at: { id: string; m: number; c: number }[]; lo: number; hi: number };
  const beside = new Set<string>();
  /** The subtree of `id` with the box of `id` at m = 0, centred on c = 0 */
  const block = (id: string): Block => {
    const s = sz(id);
    const b: Block = { at: [{ id, m: 0, c: -s.c / 2 }], lo: -s.c / 2, hi: s.c / 2 };
    const all = tree.children.get(id) ?? [], leaf = (k: string) => !tree.children.has(k);
    const stack = across && all.length > MAX_ROW && all.every(leaf);
    const pairs = all.filter((k) => leaf(k) && (stack || side.has(k)));
    let end = s.m;
    for (let i = 0; i < pairs.length; i += 2) {
      const two = pairs.slice(i, i + 2), start = end + (i ? ROW : GAP_MAIN[mode] / 2);
      two.forEach((k, j) => {
        const c = j ? STEM : -STEM - sz(k).c;
        b.at.push({ id: k, m: start, c });
        b.lo = Math.min(b.lo, c);
        b.hi = Math.max(b.hi, c + sz(k).c);
        beside.add(k);
      });
      end = start + Math.max(...two.map((k) => sz(k).m));
    }
    const kids = all.filter((k) => !pairs.includes(k)).map(block);
    /** Children side by side across the tree, the first and last centred on the parent; dir -1 mirrors them to the left */
    const row = (bs: Block[], dir: number) => {
      if (!bs.length) return;
      let c = 0;
      const offs = bs.map((k) => { const o = c - k.lo; c = o + k.hi + GAP_CROSS[mode]; return o; });
      const shift = -(offs[0] + offs[offs.length - 1]) / 2;
      bs.forEach((k, i) => {
        for (const p of k.at) b.at.push({ id: p.id, c: p.c + offs[i] + shift, m: dir > 0 ? end + GAP_MAIN[mode] + p.m : -GAP_MAIN[mode] - p.m - sz(p.id).m });
        b.lo = Math.min(b.lo, offs[i] + shift + k.lo);
        b.hi = Math.max(b.hi, offs[i] + shift + k.hi);
      });
    };
    if (mode === 'both' && !tree.parent.has(id)) {
      // Clockwise like a mind map read: the first branches to the right, downwards, the rest to the left, upwards
      const total = kids.reduce((n, k) => n + k.hi - k.lo, 0);
      let before = 0;
      const right = kids.filter((k) => { const half = before + (k.hi - k.lo) / 2; before += k.hi - k.lo; return half <= total / 2; });
      row(right, 1);
      row(kids.filter((k) => !right.includes(k)).reverse(), -1);
    } else row(kids, 1);
    return b;
  };
  const at: Block['at'] = [];
  let c = 0;
  for (const r of tree.roots) {
    const b = block(r);
    for (const p of b.at) at.push({ ...p, c: p.c + c - b.lo });
    c += b.hi - b.lo + 2 * GAP_CROSS[mode];
  }
  const m0 = Math.min(...at.map((p) => p.m));
  const rects = new Map(at.map(({ id, m, c }) => {
    const s = size.get(id)!;
    return [id, across ? { x: c, y: m - m0, w: s.w, h: s.h } : { x: m - m0, y: c, w: s.w, h: s.h }];
  }));
  return { rects, beside };
}

const T = (r: Rect): Rect => ({ x: r.y, y: r.x, w: r.h, h: r.w });

/** Width of a mind map's lines in px: the curves and the line under a twig's text, which continue each other. */
export const MIND_LINE = 2;

/**
 * Line from the parent box `a` to the child box `b`. In a mind map a curve from side to side; `text` says whether an
 * end is text on a line (no box), which the curve meets in the middle of that line. Otherwise right angles: a stem out of the
 * parent, a cross line shared with the siblings and a short drop into the child, or for a box `beside` the stem a
 * branch off it. undefined where the child does not lie below the parent (moved by hand): then it is routed around.
 */
export function treeLink(a: Rect, b: Rect, mode: TreeMode, beside: boolean, text: [boolean, boolean] = [false, false]): P[] | undefined {
  if (mode === 'right') return treeLink(T(a), T(b), 'down', beside)?.map((p) => ({ x: p.y, y: p.x }));
  if (mode === 'list') {
    // down from below the parent's start, then across to the child: siblings share the line like ├ and └
    const x = a.x + GAP_MAIN.list / 2, y = b.y + b.h / 2;
    return b.x > x && b.y >= a.y + a.h ? [{ x, y: a.y + a.h }, { x, y }, { x: b.x, y }] : undefined;
  }
  if (mode === 'down') {
    const x = a.x + a.w / 2, y = a.y + a.h, cy = b.y + b.h / 2, bx = b.x + b.w / 2, left = b.x + b.w <= x;
    if (beside) return cy > y && (left || b.x >= x) ? [{ x, y }, { x, y: cy }, { x: left ? b.x + b.w : b.x, y: cy }] : undefined;
    if (b.y < y + 8) return undefined;
    const bus = Math.max((y + b.y) / 2, b.y - GAP_MAIN.down / 2);
    return Math.abs(bx - x) < 1 ? [{ x, y }, { x, y: b.y }] : [{ x, y }, { x, y: bus }, { x: bx, y: bus }, { x: bx, y: b.y }];
  }
  const right = b.x + b.w / 2 > a.x + a.w / 2;
  const s = { x: right ? a.x + a.w : a.x, y: text[0] ? a.y + a.h - MIND_LINE / 2 : a.y + a.h / 2 };
  const e = { x: right ? b.x : b.x + b.w, y: text[1] ? b.y + b.h - MIND_LINE / 2 : b.y + b.h / 2 };
  const mid = (s.x + e.x) / 2;
  return [s, { x: mid, y: s.y }, { x: mid, y: e.y }, e];
}
