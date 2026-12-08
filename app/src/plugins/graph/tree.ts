// Tree layout (mind map, org chart): every subtree gets a band of its own across the tree, the children lie side by
// side in it and the parent is centred over them, so nothing overlaps. Pure computation, so it can be tested.
import type { Rect, P } from './route';

/** down: top to bottom; right: left to right; both: right and left of the root, balanced by height (mind map) */
export type TreeMode = 'down' | 'right' | 'both';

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
const GAP_MAIN: Record<TreeMode, number> = { down: 40, right: 48, both: 40 };
/** Distance between neighbouring subtrees */
const GAP_CROSS: Record<TreeMode, number> = { down: 20, right: 12, both: 6 };

/** Positions (top left corner, from 0/0) for the boxes of `tree` with the given sizes. */
export function layoutTree(tree: Tree, size: Map<string, { w: number; h: number }>, mode: TreeMode): Map<string, Rect> {
  // m: along the tree (parent → child), c: across it
  const across = mode === 'down';
  const sz = (id: string) => { const s = size.get(id)!; return across ? { m: s.h, c: s.w } : { m: s.w, c: s.h }; };
  type Block = { at: { id: string; m: number; c: number }[]; lo: number; hi: number };
  /** The subtree of `id` with the box of `id` at m = 0, centred on c = 0 */
  const block = (id: string): Block => {
    const s = sz(id);
    const b: Block = { at: [{ id, m: 0, c: -s.c / 2 }], lo: -s.c / 2, hi: s.c / 2 };
    const kids = (tree.children.get(id) ?? []).map(block);
    /** Children side by side across the tree, the first and last centred on the parent; dir -1 mirrors them to the left */
    const row = (bs: Block[], dir: number) => {
      if (!bs.length) return;
      let c = 0;
      const offs = bs.map((k) => { const o = c - k.lo; c = o + k.hi + GAP_CROSS[mode]; return o; });
      const shift = -(offs[0] + offs[offs.length - 1]) / 2;
      bs.forEach((k, i) => {
        for (const p of k.at) b.at.push({ id: p.id, c: p.c + offs[i] + shift, m: dir > 0 ? s.m + GAP_MAIN[mode] + p.m : -GAP_MAIN[mode] - p.m - sz(p.id).m });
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
  return new Map(at.map(({ id, m, c }) => {
    const s = size.get(id)!;
    return [id, across ? { x: c, y: m - m0, w: s.w, h: s.h } : { x: m - m0, y: c, w: s.w, h: s.h }];
  }));
}

/**
 * Line from the parent box `a` to the child box `b`: in a mind map a curve from side to side; `text` says whether an
 * end is text on a line (no box), which the curve meets at that line.
 */
export function treeLink(a: Rect, b: Rect, text: [boolean, boolean]): P[] {
  const right = b.x + b.w / 2 > a.x + a.w / 2;
  const s = { x: right ? a.x + a.w : a.x, y: text[0] ? a.y + a.h : a.y + a.h / 2 };
  const e = { x: right ? b.x : b.x + b.w, y: text[1] ? b.y + b.h : b.y + b.h / 2 };
  const mid = (s.x + e.x) / 2;
  return [s, { x: mid, y: s.y }, { x: mid, y: e.y }, e];
}
