// Tree layout of mind maps and org charts (tree.ts): no overlaps, children in the order of the text, a mind map
// balanced on both sides of its root, staff positions and many leaves beside the stem, right-angled lines.
import assert from 'node:assert/strict';
import { buildTree, layoutTree, treeLink, MAX_ROW, type TreeMode } from '../src/plugins/graph/tree';
import type { Rect } from '../src/plugins/graph/route';
import { parseGraph } from '../src/plugins/graph/model';
import { renameNode, setEdge } from '../src/plugins/graph/edit';

/** Lays out "A -- B" lines with boxes of 100 × 30 (wider for longer names). */
function lay(src: string, mode: TreeMode, side: string[] = []) {
  const edges = src.trim().split('\n').map((l) => { const [from, to] = l.split(' -- ').map((s) => s.trim()); return { from, to }; });
  const ids = [...new Set(edges.flatMap((e) => [e.from, e.to]))];
  const tree = buildTree(ids, edges);
  const { rects, beside } = layoutTree(tree, new Map(ids.map((id) => [id, { w: 60 + 8 * id.length, h: 30 }])), mode, new Set(side));
  const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const all = [...rects];
  for (const [i, [p, a]] of all.entries()) for (const [q, b] of all.slice(i + 1)) assert.ok(!overlap(a, b), `${p} overlaps ${q} (${mode})`);
  return { tree, rects, beside, cx: (id: string) => rects.get(id)!.x + rects.get(id)!.w / 2, cy: (id: string) => rects.get(id)!.y + rects.get(id)!.h / 2 };
}

const MIND = `
Root -- Customers
Root -- Market
Root -- Product
Root -- Team
Customers -- Interviews
Customers -- Personas
Customers -- Churn
Market -- Competitors
Market -- Prices
Product -- Mobile app
Product -- Search
Product -- Interfaces
Interfaces -- REST
Interfaces -- Webhooks
Team -- Hiring
Team -- Training`;

// Mind map: the first branches to the right, the rest to the left; each side about as high as the other
{
  const { tree, rects, cx, cy } = lay(MIND, 'both');
  assert.deepEqual(tree.roots, ['Root']);
  assert.equal(tree.branch.get('Webhooks'), 2, 'a twig belongs to the branch of its ancestor');
  const right = tree.children.get('Root')!.filter((id) => cx(id) > cx('Root'));
  assert.deepEqual(right, ['Customers', 'Market']);
  const isBelow = (id: string, b: string): boolean => { const p = tree.parent.get(id); return !!p && (p === b || isBelow(p, b)); };
  const height = (ids: string[]) => { const rs = [...rects].filter(([id]) => ids.some((b) => id === b || isBelow(id, b))).map(([, r]) => r); return Math.max(...rs.map((r) => r.y + r.h)) - Math.min(...rs.map((r) => r.y)); };
  const left = ['Product', 'Team'];
  assert.ok(Math.abs(height(right) - height(left)) <= 60, `${height(right)} / ${height(left)}`);
  for (const id of left) assert.ok(cx(id) < cx('Root'));
  // children beyond their parent, read clockwise: right side downwards, left side upwards
  assert.ok(cx('Interviews') > cx('Customers') && cx('REST') < cx('Interfaces'));
  assert.ok(cy('Interviews') < cy('Personas') && cy('Personas') < cy('Churn'));
  assert.ok(cy('Customers') < cy('Market') && cy('Team') < cy('Product'));
  // the root in the middle of its children
  assert.ok(Math.abs(cy('Root') - (cy('Customers') + cy('Market')) / 2) < 1);
}

// Top to bottom: levels below each other, siblings from left to right, the parent centred over its children
{
  const { cx, cy } = lay(MIND, 'down');
  assert.ok(cy('Customers') > cy('Root') && cy('Interviews') > cy('Customers'));
  assert.ok(cx('Customers') < cx('Market') && cx('Market') < cx('Product') && cx('Product') < cx('Team'));
  assert.ok(Math.abs(cx('Root') - (cx('Customers') + cx('Team')) / 2) < 1);
}

// Org chart: the staff position beside the stem between the lead and the departments; more than MAX_ROW leaves
// stacked in pairs left and right of the stem
{
  const teams = Array.from({ length: MAX_ROW + 1 }, (_, i) => `Engineering -- Team ${i + 1}`).join('\n');
  const { rects, beside, cx, cy } = lay(`CEO -- Assistant\nCEO -- Sales\nCEO -- Engineering\nSales -- Inside\nSales -- Key account\n${teams}`, 'down', ['Assistant']);
  assert.deepEqual([...beside], ['Assistant', ...Array.from({ length: MAX_ROW + 1 }, (_, i) => `Team ${i + 1}`)]);
  const a = rects.get('Assistant')!, ceo = rects.get('CEO')!;
  assert.ok(a.x + a.w < cx('CEO') && a.y > ceo.y + ceo.h && cy('Assistant') < cy('Sales'));
  assert.ok(cx('Inside') < cx('Key account'), 'two leaves stay side by side');
  assert.ok(cx('Team 1') < cx('Engineering') && cx('Team 2') > cx('Engineering') && cy('Team 1') === cy('Team 2') && cy('Team 3') > cy('Team 1'));
  // Lines: a branch off the stem to the staff position, a stem, cross line and drop to a department
  const stem = cx('CEO');
  assert.deepEqual(treeLink(ceo, a, 'down', true), [{ x: stem, y: ceo.y + ceo.h }, { x: stem, y: cy('Assistant') }, { x: a.x + a.w, y: cy('Assistant') }]);
  const s = rects.get('Sales')!, line = treeLink(ceo, s, 'down', false)!;
  assert.equal(line.length, 4);
  assert.ok(line[1].y === line[2].y && line[1].y > a.y + a.h && line[2].y < s.y && line[3].x === cx('Sales'));
  // a box moved above its parent is left to the router
  assert.equal(treeLink(s, ceo, 'down', false), undefined);
}

// Cycles and several roots: every element is placed once
{
  const { tree, rects } = lay('A -- B\nB -- A\nC -- D\nD -- C\nE -- F', 'right');
  assert.deepEqual(tree.roots, ['E', 'A', 'C']);
  assert.equal(rects.size, 6);
}

// Outline (tree, file tree): indentation makes the tree, a "Name:" line with indented lines is no group; the list
// layout puts one element per row, indented by depth, with lines down from the parent and across to the child
{
  const outline = { arrows: ['--'], outline: true };
  const raw = '  shop/\n    src/: code\n      main.ts\n    docs/\n      README.md\n    package.json';
  const m = parseGraph(raw, outline);
  assert.equal(m.groups.size, 0);
  assert.deepEqual(m.edges.map((e) => `${e.from} ${e.to} ${e.line}`), ['shop/ src/ 1', 'src/ main.ts 2', 'shop/ docs/ 3', 'docs/ README.md 4', 'shop/ package.json 5']);
  assert.equal(m.nodes.get('src/')!.desc, 'code');
  const ids = [...m.nodes.keys()], tree = buildTree(ids, m.edges);
  const { rects } = layoutTree(tree, new Map(ids.map((id) => [id, { w: 80, h: 20 }])), 'list');
  assert.deepEqual(ids.map((id) => [rects.get(id)!.x, rects.get(id)!.y]), [[0, 0], [24, 20], [48, 40], [24, 60], [48, 80], [24, 100]]);
  assert.deepEqual(treeLink(rects.get('shop/')!, rects.get('package.json')!, 'list', false), [{ x: 12, y: 20 }, { x: 12, y: 110 }, { x: 24, y: 110 }]);
  // edits do not write an indentation edge as a line of its own
  assert.equal(renameNode(raw, outline, 'docs/', 'doc/'), raw.replace('docs/', 'doc/'));
  assert.equal(setEdge(raw, outline, 3, { label: 'x' }), raw);
}

console.log('tree tests passed');
