// Problems while writing: what `dyadox check` would report about this text is marked in it, in the page editor and in
// the source of every diagram editor. The rules are those of the check (core/problems.ts); this is how they show:
//   - a wavy underline (red: error, yellow: warning) and the number of the line in the same color
//   - with the mouse over it, a small window with the message and the repair
//   - a bar below the text with the message at the cursor, otherwise the next one, and how many there are
//   - F8 and Shift+F8 go to the next and previous problem, Mod+. applies the repair
//
// Marks must not get in the way of typing: the text is checked at a pause, and something new on the line being typed
// waits until the typing has settled or the cursor leaves the line. A half-written "A -" is no mistake yet.
import { nextTick, watch } from 'vue';
import { RangeSet, StateEffect, StateField, type ChangeDesc, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, ViewPlugin, gutterLineClass, hoverTooltip, showPanel, type DecorationSet, type Panel, type ViewUpdate } from '@codemirror/view';
import { frontmatterProblems, mermaidProblem, tagProblems, type Problem, type TagTable } from '../core/problems';
import { detailsProblems } from '../core/detailsCheck';
import { findMermaidBlocks, type MermaidBlock } from '../core/mermaidBlocks';
import { allPlugins, pluginFor, typeRestore } from '../core/registry';
import { types } from '../core/components';
import { specName } from '../core/catalog';
import { getCached } from '../core/store';
import { readOnly } from '../core/lock';
import { bindCommand, shortcut } from '../core/commands';
import { iconEl } from '../ui/iconDom';
import { isVisual, showAsText } from './visual';
import { fixTip, fixTipTheme, type Repair } from './fixTip';
import { t } from '../core/i18n';

/** After the last key until the text is checked, and until something new on the line being typed shows. */
const PAUSE = 300, SETTLED = 1000;

// ---------------------------------------------------------------------------------------------
// What to check

/** The types the docs have now. */
export const docTypes: TagTable = {
  type: pluginFor,
  names: () => allPlugins().map((p) => p.alias),
  missing: (name) => {
    const broken = Object.keys(types.errors).find((file) => specName(getCached(file) ?? '') === name);
    if (broken) return { code: 'component-broken', message: t('content.componentBroken', { tag: name, file: broken }) };
    return typeRestore.can(name) ? { code: 'type-missing', message: t('content.typeMissing', { tag: name, command: `dyadox types add ${name}` }) } : undefined;
  },
};

export interface Checks {
  now?(text: string): Problem[];
  /** For what a library has to be loaded first; until it answers, its last problems stay. */
  later?(text: string): Problem[] | Promise<Problem[]>;
}

/** A page: header, components with their shorthand, collapsible sections, Mermaid blocks. */
export const pageChecks: Checks = {
  now: (text) => [...frontmatterProblems(text), ...tagProblems(text, docTypes), ...detailsProblems(text)],
  later: mermaidProblems,
};

/** What Mermaid said about a block, by its text: only the one being written is asked about again. */
const asked = new Map<string, Problem | null>();
function mermaidProblems(text: string): Problem[] | Promise<Problem[]> {
  const blocks = findMermaidBlocks(text).filter((b) => b.code.trim());
  const answer = () => blocks.flatMap((b) => { const p = asked.get(b.code); return p ? [inPage(p, b, text)] : []; });
  const open = blocks.filter((b) => !asked.has(b.code));
  if (!open.length) return answer();
  return import('../core/mermaidDraw').then(async ({ parseMermaid }) => {
    if (asked.size > 200) asked.clear();
    for (const { code } of open) asked.set(code, await parseMermaid(code).then(() => null, (e: unknown) => mermaidProblem(e, code)));
    return answer();
  });
}

/** From a place in the code of a block to the one in the page: the block may be indented (in a list). */
function inPage(p: Problem, b: MermaidBlock, text: string): Problem {
  const before = b.code.slice(0, p.from), line = before.split('\n').length;
  let at = b.start;
  for (let i = 0; i < line; i++) at = text.indexOf('\n', at) + 1;
  const nl = text.indexOf('\n', at), end = nl < 0 ? text.length : nl;
  const inCode = b.code.split('\n')[line - 1];
  // Counted from the end of the line, where the two are the same
  const from = Math.max(at, end - (inCode.length - (p.from - (before.lastIndexOf('\n') + 1))) - (text[end - 1] === '\r' ? 1 : 0));
  return { ...p, from, to: Math.min(end, from + p.to - p.from), block: { from: b.start, to: b.end } };
}

// ---------------------------------------------------------------------------------------------
// The marks

class LineMark extends GutterMarker {
  constructor(readonly elementClass: string) { super(); }
  eq(other: LineMark) { return other.elementClass === this.elementClass; }
}
const LINE = { error: new LineMark('cm-problem-line'), warning: new LineMark('cm-problem-line warning') };
const MARK = { error: Decoration.mark({ class: 'cm-problem' }), warning: Decoration.mark({ class: 'cm-problem warning' }) };

interface Shown { list: Problem[]; marks: DecorationSet; lines: RangeSet<GutterMarker> }
const NONE: Shown = { list: [], marks: Decoration.none, lines: RangeSet.empty };

function shown(list: Problem[], state: EditorState): Shown {
  if (!list.length) return NONE;
  const end = state.doc.length;
  const sorted = list.map((p) => (p.to <= end ? p : { ...p, from: Math.min(p.from, end), to: end })).sort((a, b) => a.from - b.from || b.to - a.to);
  // One mark per line: the color of an error wins
  const lines = new Map<number, 'error' | 'warning'>();
  for (const p of sorted) {
    const at = state.doc.lineAt(p.from).from;
    if (lines.get(at) !== 'error') lines.set(at, p.severity);
  }
  return {
    list: sorted,
    marks: Decoration.set(sorted.filter((p) => p.from < p.to).map((p) => MARK[p.severity].range(p.from, p.to)), true),
    lines: RangeSet.of([...lines].map(([at, severity]) => LINE[severity].range(at)), true),
  };
}

/** The places after a change of the text, until it is checked again. A problem that is being edited loses its repair. */
function moved(v: Shown, c: ChangeDesc): Shown {
  if (!v.list.length) return v;
  const move = <T extends { from: number; to: number }>(x: T): T => { const from = c.mapPos(x.from, 1); return { ...x, from, to: Math.max(from, c.mapPos(x.to, -1)) }; };
  return {
    list: v.list.map((p) => ({
      ...move(p),
      fix: p.fix && !c.touchesRange(p.from, p.to) ? { ...p.fix, changes: p.fix.changes.map(move) } : undefined,
      block: p.block && move(p.block),
    })),
    marks: v.marks.map(c),
    lines: v.lines.map(c),
  };
}

const show = StateEffect.define<Problem[]>();
/** Check again although the text is the same (types or attributes changed). */
export const checkAgain = StateEffect.define<null>();

const field = StateField.define<Shown>({
  create: () => NONE,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(show)) return shown(e.value, tr.state);
    return tr.docChanged ? moved(v, tr.changes) : v;
  },
  provide: (f) => [EditorView.decorations.from(f, (v) => v.marks), gutterLineClass.from(f, (v) => v.lines)],
});

export const problemsIn = (state: EditorState): Problem[] => state.field(field, false)?.list ?? [];

// ---------------------------------------------------------------------------------------------
// Where the cursor is, going there, repairing

/** The problem the bar speaks of: the one at the cursor, one on its line, otherwise the next below, then the first. */
function current(state: EditorState): { index: number; here: boolean } | null {
  const { list } = state.field(field);
  if (!list.length) return null;
  const head = state.selection.main.head, line = state.doc.lineAt(head);
  // The last one that contains it is the innermost: they are sorted by their start
  const at = list.reduce((found, p, i) => (p.from <= head && p.to >= head ? i : found), -1);
  const onLine = at >= 0 ? at : list.findIndex((p) => p.from >= line.from && p.from <= line.to);
  if (onLine >= 0) return { index: onLine, here: true };
  return { index: Math.max(0, list.findIndex((p) => p.from > head)), here: false };
}

function goTo(view: EditorView, p: Problem) {
  const drawn = p.block && p.from <= p.block.from;
  // A cursor at the edge of a block leaves it drawn; inside it the text shows
  const at = Math.min(p.from + (drawn ? 1 : 0), view.state.doc.length);
  view.dispatch({
    selection: { anchor: at },
    effects: [EditorView.scrollIntoView(at, { y: 'center' }), ...(p.block && isVisual(view.state) ? [showAsText.of(p.block)] : [])],
    userEvent: 'select.problem',
  });
  view.focus();
}

function step(view: EditorView, dir: 1 | -1) {
  const { list } = view.state.field(field), cur = current(view.state);
  if (!cur) return;
  const n = list.length;
  // The bar already names the next one below the cursor
  const next = cur.here ? cur.index + dir : dir > 0 ? cur.index : cur.index - 1;
  goTo(view, list[(next + n) % n]);
}

/** What can be done about a problem with one click. */
function repairOf(view: EditorView, p: Problem): Repair | null {
  if (p.code === 'type-missing') {
    const name = view.state.sliceDoc(p.from + 1, p.to).toLowerCase().replace(/^sd-/, '');
    return { icon: 'plus', label: t('editor.problemRestoreType', { name }), run: () => { void typeRestore.run(name); } };
  }
  const { fix } = p;
  if (!fix) return null;
  return {
    icon: 'check', label: t('editor.problemReplace', { text: fix.label }),
    run: () => {
      view.dispatch({ changes: fix.changes, effects: checkAgain.of(null), userEvent: 'input.fix' });
      view.focus();
    },
  };
}

const repairHere = (view: EditorView) => { const c = current(view.state); return c?.here ? repairOf(view, problemsIn(view.state)[c.index]) : null; };

// ---------------------------------------------------------------------------------------------
// Checking

export interface ProblemOptions {
  /** Show the bar only while the cursor is on a line with a problem (a page that is not shown as text) */
  calm?: boolean;
  /** Before going to a problem: make the editor visible (a closed source pane) */
  open?(): void;
  /** How many problems are shown */
  onCount?(n: number, errors: boolean): void;
}

const checker = (checks: Checks, o: ProblemOptions) => ViewPlugin.fromClass(class {
  private timer = 0;
  private settle = 0;
  private typed = 0;
  private run = 0;
  /** All that was found in the text as it is now, also what still waits; null while the text is not checked */
  private found: Problem[] | null = null;
  private waiting = false;
  private off: (() => void)[];

  constructor(readonly view: EditorView) {
    const go = (dir: 1 | -1) => async () => { o.open?.(); await nextTick(); step(view, dir); };
    const any = () => problemsIn(view.state).length > 0;
    this.off = [
      watch([() => types.version, readOnly], () => this.plan(0)),
      bindCommand('app.nextProblem', go(1), any),
      bindCommand('app.prevProblem', go(-1), any),
      bindCommand('app.fixProblem', () => repairHere(view)?.run(), () => view.hasFocus && !!repairHere(view)),
    ];
    this.plan(0);
  }

  update(u: ViewUpdate) {
    if (u.docChanged) this.found = null;
    if (u.transactions.some((tr) => tr.effects.some((e) => e.is(checkAgain)))) this.plan(0);
    else if (u.docChanged) {
      if (u.transactions.some((tr) => tr.isUserEvent('input') || tr.isUserEvent('delete'))) this.typed = Date.now();
      this.plan(PAUSE);
    } else if (u.selectionSet && this.waiting) setTimeout(() => this.show());
  }

  private plan(ms: number) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.check(), ms);
  }

  private check() {
    const run = ++this.run, text = this.view.state.doc.toString();
    if (readOnly.value !== null) { this.found = []; this.show(); return; }
    const now = checks.now?.(text) ?? [], later = checks.later?.(text) ?? [];
    const waits = later instanceof Promise;
    this.found = [...now, ...(waits ? problemsIn(this.view.state).filter((p) => p.code === 'mermaid') : later)];
    this.show();
    if (waits) void later.then((more) => {
      if (run !== this.run || !this.found) return;
      this.found = [...now, ...more];
      this.show();
    });
  }

  /** Shows what was found, except for something new on the line being typed. */
  private show() {
    clearTimeout(this.settle);
    if (!this.found) return;
    const { state } = this.view, before = problemsIn(state);
    const line = state.doc.lineAt(state.selection.main.head), rest = SETTLED - (Date.now() - this.typed);
    const onLine = (p: Problem) => p.from >= line.from && p.from <= line.to;
    const list = rest > 0 && this.view.hasFocus ? this.found.filter((p) => !onLine(p) || before.some((b) => onLine(b) && b.code === p.code)) : this.found;
    this.waiting = list.length < this.found.length;
    if (this.waiting) this.settle = window.setTimeout(() => this.show(), rest);
    if (!same(list, before)) this.view.dispatch({ effects: show.of(list) });
    o.onCount?.(list.length, list.some((p) => p.severity === 'error'));
  }

  destroy() {
    this.run++;
    clearTimeout(this.timer);
    clearTimeout(this.settle);
    this.off.forEach((f) => f());
  }
});

const same = (a: Problem[], b: Problem[]) => a.length === b.length
  && a.every((p) => b.some((q) => p.from === q.from && p.to === q.to && p.message === q.message && !p.fix === !q.fix));

// ---------------------------------------------------------------------------------------------
// The bar below the text and the window at the mouse

function bar(view: EditorView): Panel {
  const el = (tag: string, cls: string) => Object.assign(document.createElement(tag), { className: cls });
  const button = (cls: string, title: string, run: () => void) => {
    const b = el('button', cls) as HTMLButtonElement;
    b.type = 'button';
    b.title = title;
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = run;
    return b;
  };
  const withKey = (label: string, id: string) => { const k = shortcut(id); return k ? `${label} (${k})` : label; };
  const nav = (icon: string, label: string, id: string, dir: 1 | -1) => {
    const b = button('sd-problem-nav', withKey(label, id), () => step(view, dir));
    b.ariaLabel = label;
    b.append(iconEl(icon, 15));
    return b;
  };
  const dom = el('div', 'sd-problem-bar');
  const line = button('sd-problem-goto', '', () => { const c = current(view.state); if (c) goTo(view, problemsIn(view.state)[c.index]); });
  const message = el('span', 'sd-problem-text');
  message.role = 'status';
  const fix = button('sd-problem-fix', withKey(t('editor.problemFixTitle'), 'app.fixProblem'), () => { const c = current(view.state); if (c) repairOf(view, problemsIn(view.state)[c.index])?.run(); });
  const count = el('span', 'sd-problem-count');
  const move = el('span', 'sd-problem-move');
  move.append(nav('chevron-up', t('editor.problemPrev'), 'app.prevProblem', -1), nav('chevron-down', t('editor.problemNext'), 'app.nextProblem', 1));
  dom.append(iconEl('warn', 15), line, message, fix, count, move);

  const sync = (state: EditorState) => {
    const c = current(state);
    if (!c) return;
    const { list } = state.field(field), p = list[c.index], r = repairOf(view, p);
    dom.classList.toggle('warning', p.severity === 'warning');
    line.hidden = c.here;
    line.textContent = t('editor.problemLine', { line: state.doc.lineAt(p.from).number });
    if (message.textContent !== p.message) message.textContent = p.message;
    fix.hidden = !r;
    fix.textContent = r?.label ?? '';
    count.hidden = move.hidden = list.length < 2;
    count.textContent = t('editor.findCount', { i: c.index + 1, n: list.length });
  };
  sync(view.state);
  return { dom, update: (u) => { if (u.transactions.length) sync(u.state); } };
}

/** With the mouse over a mark: everything that is wrong there. */
const tip = hoverTooltip((view, pos, side) => {
  const at = problemsIn(view.state).filter((p) => p.from < p.to && p.from <= pos && p.to >= pos && !(p.from === pos && side < 0) && !(p.to === pos && side > 0));
  if (!at.length) return null;
  return {
    pos: Math.min(...at.map((p) => p.from)), end: Math.max(...at.map((p) => p.to)), above: true,
    create: () => ({ dom: fixTip(at.map((p) => ({ message: p.message, warning: p.severity === 'warning', repairs: [repairOf(view, p)].filter((r) => r !== null) }))) }),
  };
}, { hoverTime: 250 });

const theme = EditorView.theme({
  '.cm-problem': { textDecoration: 'underline wavy var(--ui-danger) 1px', textUnderlineOffset: '3px', textDecorationSkipInk: 'none' },
  '.cm-problem.warning': { textDecorationColor: 'var(--ui-warn)' },
  '.cm-gutterElement.cm-problem-line, .cm-gutterElement.cm-problem-line .cm-relCurrent': { color: 'var(--ui-danger)', fontWeight: '600' },
  '.cm-gutterElement.cm-problem-line.warning, .cm-gutterElement.cm-problem-line.warning .cm-relCurrent': { color: 'var(--ui-warn)' },
  '.cm-panels.cm-panels-bottom': { backgroundColor: 'transparent', borderTop: 'none', color: 'var(--ui-text)' },
  // On a phone the message has a row of its own, the buttons stand below it
  '.sd-problem-bar': { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: '4px 8px', padding: '5px 12px', minHeight: '36px', boxSizing: 'border-box',
    font: '13px/1.4 var(--ui-font)', background: 'color-mix(in srgb, var(--ui-danger) 10%, var(--ui-surface))' },
  '.sd-problem-bar.warning': { background: 'color-mix(in srgb, var(--ui-warn) 12%, var(--ui-surface))' },
  '.sd-problem-bar > .sd-icon-wrap': { color: 'var(--ui-danger)', flex: 'none' },
  '.sd-problem-bar.warning > .sd-icon-wrap': { color: 'var(--ui-warn)' },
  '.sd-problem-bar [hidden]': { display: 'none !important' },
  '.sd-problem-text': { flex: '1 1 220px', minWidth: '0', overflowWrap: 'anywhere', maxHeight: '5.6em', overflowY: 'auto' },
  '.sd-problem-bar button': { border: '0', background: 'none', color: 'inherit', font: 'inherit', cursor: 'pointer', borderRadius: 'var(--ui-r-s)', flex: 'none' },
  '.sd-problem-bar button:hover': { background: 'var(--ui-hover)' },
  '.sd-problem-goto': { padding: '2px 6px', margin: '0 -6px', fontWeight: '600', whiteSpace: 'nowrap' },
  '.sd-problem-bar .sd-problem-fix': { padding: '3px 10px', background: 'var(--ui-raised)', color: 'var(--ui-accent)', maxWidth: '50%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  '.sd-problem-count': { color: 'var(--ui-muted)', fontSize: '12px', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' },
  '.sd-problem-move': { display: 'inline-flex', flex: 'none' },
  '.sd-problem-nav': { display: 'inline-grid', placeItems: 'center', width: '26px', height: '26px', padding: '0' },
});

/** Marks the problems `checks` find in an editor, with bar, window at the mouse, and keys. */
export function problemMarks(checks: Checks, o: ProblemOptions = {}): Extension {
  return [
    field,
    checker(checks, o),
    showPanel.compute([field, 'selection'], (state) => { const c = current(state); return c && (c.here || !o.calm) ? bar : null; }),
    tip,
    theme,
    fixTipTheme,
  ];
}
