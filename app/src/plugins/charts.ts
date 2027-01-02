// Views with their own shorthand, but without graph layout:
//   <sequence>  sequence diagram: who sends whom which message when
//   <pipeline>  processing chains: steps in order, one measured value per step
//   <bars>      bar, column, line and area chart from lines "Label: value, value"
// All three only read text and use the theme variables (--doc-*). In the editor (ctx.editRaw) messages and participants of
// the sequence can be dragged and a double-click edits a message label, the table of the bars is edited in place;
// only the lines concerned change.
// Keywords (note, kinds, attribute values) are accepted in every language, see core/i18n/keywords.ts.
// Labels inside the diagrams and numbers follow the document language, messages and type descriptions the UI language.
import { registerPlugin, type LineProblem, type PluginDef, type PluginCtx } from '../core/registry';
import { t, translate, type MessageKey, type Params } from '../core/i18n';
import { lineNumber } from '../core/scan';
import { docLang, formatNumber, parseNumber } from '../core/i18n/docLang';
import { canonicalKeyword, spellKeyword, allKeywordForms, type KeywordGroupName } from '../core/i18n/keywords';
import { unknownArrow } from './graph/model';
import { labelSize, LABEL_FONT, FONT } from './graph/route';
import { stepLead, STEP_CSS } from './graph/steps';
import { fitToColumn } from './graph/css';
import { ARROW_MARKERS } from './graph/look';
import { symbolSvg } from '../core/diagramIcons';
import { addStepPlayer, SPOTLIGHT_CSS } from './spotlight';
import { trackPointer } from '../core/pointerDrag';

// ---------------------------------------------------------------------------------------------
// Shared helpers

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Text inside the diagram: in the document language, like the rest of the page. */
const dt = (key: MessageKey, params?: Params) => translate(docLang(), key, params);
/** Form of a keyword for a new value (attribute choices): in the document language. */
const spell = (group: KeywordGroupName, canonical: string) => spellKeyword(group, canonical, docLang());
/** Message with line prefix ("Line 3: …") for the drawing. */
const lineMessage = (raw: string) => (p: LineProblem) => t('views.atLine', { line: lineNumber(raw, p.line), text: p.message });

/** Number formatted in the document language. */
const fmt = (n: number, digits = 0) => formatNumber(n, { maximumFractionDigits: digits, minimumFractionDigits: 0 });

const TAGS_RE = /\s*\[([^\]]*)\]\s*$/;
function splitTags(s: string): { text: string; tags: string[] } {
  const m = TAGS_RE.exec(s);
  if (!m) return { text: s.trim(), tags: [] };
  return { text: s.slice(0, m.index).trim(), tags: m[1].split(',').map((t) => t.trim()).filter(Boolean) };
}

let measureCtx: CanvasRenderingContext2D | null = null;
/** Text width in px (canvas); estimated roughly without a canvas. */
export function textWidth(text: string, size: number, weight = 400, family = 'Barlow, system-ui, -apple-system, "Segoe UI", sans-serif'): number {
  if (!measureCtx && typeof document !== 'undefined') measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * size * 0.56;
  measureCtx.font = `${weight} ${size}px ${family}`;
  return measureCtx.measureText(text).width;
}

/** Content lines without blank lines and comments, with indent (a tab counts 2), first column and line number. */
function contentLines(raw: string) {
  return raw.split('\n').map((l, i) => ({ text: l.trim(), indent: /^\s*/.exec(l)![0].replace(/\t/g, '  ').length, col: l.length - l.trimStart().length, line: i }))
    .filter((l) => l.text && !l.text.startsWith('#') && !l.text.startsWith('//'));
}

/** Small tooltip that follows the pointer (one instance per view). */
function tooltip(root: ShadowRoot | HTMLElement, host: HTMLElement) {
  const tip = document.createElement('div');
  tip.className = 'sd-tip';
  tip.hidden = true;
  host.appendChild(tip);
  return {
    show(html: string, ev: MouseEvent) {
      tip.innerHTML = html;
      tip.hidden = false;
      const r = host.getBoundingClientRect();
      const x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 14;
      const maxX = host.clientWidth - tip.offsetWidth - 4;
      tip.style.left = `${Math.max(4, Math.min(x, maxX))}px`;
      tip.style.top = `${y}px`;
    },
    hide() { tip.hidden = true; },
  };
}

const TIP_CSS = `
.sd-tip { position: absolute; z-index: 30; pointer-events: none; background: var(--doc-text); color: var(--doc-bg);
  font: 12px/1.45 var(--doc-font); padding: 6px 9px; border-radius: var(--doc-radius-s); max-width: 280px; box-shadow: 0 4px 14px rgba(0,0,0,.2); }
.sd-tip b { font-weight: 650; }
.sd-tip .sw { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 5px; vertical-align: 0; }
`;

/**
 * Editor only (bars and decision table): the cells `[data-col]` of a table are edited in place, the row's line is in
 * `data-line` of the cell or a parent. Enter or leaving saves with `set`, Escape cancels; buttons `[data-act]` change
 * the text with `actions[act]`.
 */
export function editTable(root: ParentNode, edit: NonNullable<PluginCtx['editRaw']>, set: (raw: string, line: number, col: number, text: string) => string,
  actions: Record<string, (raw: string, button: HTMLElement) => string>) {
  root.querySelectorAll<HTMLElement>('[data-col]').forEach((el) => {
    const old = el.textContent ?? '';
    el.contentEditable = 'plaintext-only';
    // Field keys like in the search panel (editors/find.ts), not app commands
    el.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
      else if (e.key === 'Escape') { el.textContent = old; el.blur(); }
    };
    el.addEventListener('blur', () => {
      const text = (el.textContent ?? '').trim();
      // the old text until the drawing follows the changed text (stays for a value that is not taken)
      el.textContent = old;
      if (text !== old.trim()) edit((raw) => set(raw, +el.closest<HTMLElement>('[data-line]')!.dataset.line!, +el.dataset.col!, text));
    });
  });
  root.querySelectorAll<HTMLElement>('button[data-act]').forEach((b) => b.addEventListener('click', () => edit((raw) => actions[b.dataset.act!](raw, b))));
}

export const TABLE_EDIT_CSS = `
[data-col] { cursor: text; outline-offset: -2px; } td[data-col] { min-width: 2.5em; } [data-col]:focus { outline: 2px solid var(--doc-primary); }
button[data-act] { font: 11px var(--doc-font); color: var(--doc-muted); background: none; border: 1px solid var(--doc-border); border-radius: var(--doc-radius-s); padding: 0 5px; margin: 0 1px; cursor: pointer; }
button[data-act]:hover { color: var(--doc-primary); border-color: var(--doc-primary); }
`;

// ---------------------------------------------------------------------------------------------
// Sequence diagram

/** `line`: where the participant is mentioned first, which decides its column. */
interface SeqParticipant { name: string; tags: string[]; desc: string; line: number }
type SeqStep =
  | { kind: 'msg'; from: string; to: string; label: string; async: boolean; n: number; line: number }
  | { kind: 'divider'; label: string; line: number }
  | { kind: 'note'; over: string[]; label: string; line: number }
  | { kind: 'block'; op: string; label: string; line: number }
  | { kind: 'else'; label: string; line: number }
  | { kind: 'end'; line: number };

const escRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let noteRe: RegExp | null = null;
/** Note line in every language: "note A: text", "notiz A: text". */
const noteRegExp = () => (noteRe ??= new RegExp(`^(?:${allKeywordForms('sequenceNote').map(escRe).join('|')})\\s+(.+?)\\s*:\\s*(.*)$`, 'i'));
let blockRe: RegExp | null = null;
/** Frame line in every language: "loop: every minute", "alt paid", "else", "end"; keyword, then ":", a space or nothing. */
const blockRegExp = () => (blockRe ??= new RegExp(`^(${allKeywordForms('sequenceBlock').map(escRe).join('|')})(?:\\s*:\\s*|\\s+|$)(.*)$`, 'i'));
/** Canonical kind of a participant tag (`extern` → `external`), or undefined for other tags. */
const seqKind = (tag: string) => canonicalKeyword('sequenceKind', tag);

export function parseSequence(raw: string) {
  const parts = new Map<string, SeqParticipant>();
  const steps: SeqStep[] = [];
  const problems: LineProblem[] = [];
  const ensure = (s: string, line: number) => {
    const { text, tags } = splitTags(s);
    let p = parts.get(text);
    if (!p) { p = { name: text, tags: [], desc: '', line }; parts.set(text, p); }
    for (const x of tags) if (!p.tags.includes(x)) p.tags.push(x);
    return p;
  };
  let n = 0;
  const open: { op: string; line: number }[] = [];
  for (const { text: tx, line, col } of contentLines(raw)) {
    let m: RegExpExecArray | null;
    if ((m = /^==+\s*(.*?)\s*=*$/.exec(tx))) { steps.push({ kind: 'divider', label: m[1], line }); continue; }
    if ((m = noteRegExp().exec(tx))) {
      const over = m[1].split(',').map((x) => ensure(x, line).name);
      steps.push({ kind: 'note', over, label: m[2], line });
      continue;
    }
    if ((m = /^(.+?)\s+(-->|->)\s+(.+?)(?:\s*:\s*(.*))?$/.exec(tx))) {
      const a = ensure(m[1], line), b = ensure(m[3], line);
      steps.push({ kind: 'msg', from: a.name, to: b.name, label: m[4] ?? '', async: m[2] === '-->', n: ++n, line });
      continue;
    }
    // after messages, so that a participant "Loop Service -> B" still sends a message
    if ((m = blockRegExp().exec(tx))) {
      const op = canonicalKeyword('sequenceBlock', m[1])!;
      if (op === 'end') {
        if (open.pop()) steps.push({ kind: 'end', line });
        else problems.push({ line, message: t('views.sequenceEndWithoutBlock') });
      } else if (op === 'else') {
        if (open.at(-1)?.op === 'alt' || open.at(-1)?.op === 'par') steps.push({ kind: 'else', label: m[2], line });
        else problems.push({ line, message: t('views.sequenceElseOutside') });
      } else {
        open.push({ op, line });
        steps.push({ kind: 'block', op, label: m[2], line });
      }
      continue;
    }
    const ci = tx.indexOf(':');
    // "A ->> B: text" as in Mermaid would otherwise be a participant with a strange name
    const arrow = unknownArrow(ci >= 0 ? tx.slice(0, ci) : tx, ['->', '-->']);
    if (arrow) { problems.push({ ...arrow, line, span: [col + arrow.span[0], col + arrow.span[1]] }); continue; }
    const p = ensure(ci >= 0 ? tx.slice(0, ci) : tx, line);
    if (ci >= 0) p.desc = tx.slice(ci + 1).trim();
    if (!p.name) problems.push({ line, message: t('views.sequenceMissingName') });
  }
  for (const b of open.reverse()) {
    problems.push({ line: b.line, message: t('views.sequenceBlockOpen') });
    steps.push({ kind: 'end', line: b.line });
  }
  return { participants: [...parts.values()], steps, errors: problems.map(lineMessage(raw)), problems };
}

/** Moves line `from` in front of line `before` (behind the last line for `before` = number of lines). */
export function moveLine(raw: string, from: number, before: number): string {
  const lines = raw.split('\n');
  const [l] = lines.splice(from, 1);
  lines.splice(before > from ? before - 1 : before, 0, l);
  return lines.join('\n');
}

/**
 * Moves participant `from` to column `to`. Columns follow the first mention, so a declaration line goes in front of the
 * first mention of the participant it now precedes: to the left the moved one's, to the right those of the participants
 * it passes. A line that only declares that participant moves there, otherwise a line with just the name is added.
 */
export function moveParticipant(raw: string, from: number, to: number): string {
  const ps = parseSequence(raw).participants;
  if (from === to || !ps[from] || !ps[to]) return raw;
  const lines = raw.split('\n');
  const before = ps[Math.min(from, to)].line;
  const add: string[] = [], drop = new Set<number>();
  for (const p of to < from ? [ps[from]] : ps.slice(from + 1, to + 1)) {
    const own = parseSequence(lines[p.line]);
    if (!own.steps.length && own.participants.length === 1 && own.participants[0].name === p.name) { add.push(lines[p.line]); drop.add(p.line); }
    else add.push(/^\s*/.exec(lines[before])![0] + p.name);
  }
  return lines.flatMap((l, i) => [...(i === before ? add : []), ...(drop.has(i) ? [] : [l])]).join('\n');
}

/** Removes line `line`. */
export function removeLine(raw: string, line: number): string {
  const lines = raw.split('\n');
  lines.splice(line, 1);
  return lines.join('\n');
}

/** Sets the label of the message in `line`; an empty label removes it with its colon. */
export function setMessageLabel(raw: string, line: number, label: string): string {
  const lines = raw.split('\n');
  lines[line] = lines[line].replace(/^(\s*.+?\s+--?>\s+.+?)(?:\s*:\s*.*)?$/, (_, head) => head + (label ? `: ${label}` : ''));
  return lines.join('\n');
}

/**
 * Colour per participant: people in the person colour, external systems gray, all others one after another in the
 * colours of the data series (`series`: their numbers in order), so neighbours differ.
 */
export function participantColors(kinds: (string | undefined)[][], series = [1, 2, 3, 4]): string[] {
  let next = 0;
  return kinds.map((k) => k.includes('person') ? 'var(--doc-person)' : k.includes('external') ? 'var(--doc-external)'
    : `var(--doc-series-${series[next++ % series.length]})`);
}

/** A CSS colour as RGB, drawn by the browser (any colour syntax of the theme); null where there is no canvas. */
function rgbOf(color: string): number[] | null {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!ctx || !color.trim()) return null;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}

/** Hue 0…360 of an RGB colour. */
function hue([r, g, b]: number[]): number {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/**
 * Order of the series colours for the participants: one that looks like the person colour of the theme moves to the
 * end, so a person does not look like a system next to it.
 */
function seriesOrder(el: Element, withPeople: boolean): number[] {
  const order = [1, 2, 3, 4];
  if (!withPeople) return order;
  const css = getComputedStyle(el), person = rgbOf(css.getPropertyValue('--doc-person'));
  if (!person) return order;
  // by hue, not by distance: light and dark variants of a colour keep their hue, so both modes get the same order
  const near = (i: number) => {
    const c = rgbOf(css.getPropertyValue(`--doc-series-${i}`));
    if (!c) return false;
    const d = Math.abs(hue(c) - hue(person));
    return Math.min(d, 360 - d) < 25;
  };
  return [...order.filter((i) => !near(i)), ...order.filter(near)];
}

// Each participant has a colour (--pc, set by the drawing) carried by its head, lifeline and activation bars, like the
// kinds of a graph: tinted head, line in the colour. --pl is the colour as a line: mixed with the text, at least 3 : 1.
// With colored="yes" a message takes the colour of its sender; its text stays in the text colour, so it stays readable.
const SEQ_CSS = `
:host { display: block; }
.seq { position: relative; width: fit-content; font-family: var(--doc-font); color: var(--doc-text); }
${fitToColumn('.seq')}
svg { display: block; }
.pc { --pl: color-mix(in srgb, var(--pc) 75%, var(--doc-text)); }
.p-box { fill: color-mix(in srgb, var(--pc) var(--doc-node-tint), var(--doc-bg)); stroke: var(--pl); stroke-width: var(--doc-node-line-width); }
.p-name { fill: var(--doc-text); font-size: ${FONT.title.size}px; font-weight: ${FONT.title.weight}; }
.p-desc { fill: var(--doc-muted); font-size: ${FONT.desc.size}px; }
.t-external .p-box { stroke-dasharray: 5 3; }
.life { stroke: var(--pl); stroke-width: 1.25; stroke-dasharray: 4 4; }
.act { fill: var(--pc); stroke: var(--pl); stroke-width: 1; }
.m-line { stroke: var(--doc-text); stroke-width: var(--doc-line-width); fill: none; }
.m-async .m-line { stroke-dasharray: 6 4; stroke: var(--doc-muted); }
.colored .msg.pc .m-line { stroke: var(--pl); }
.pc .sd-mk-head { fill: var(--pl); }
.pc .sd-mk-line { stroke: var(--pl); }
foreignObject { overflow: visible; }
.m-label { display: inline-flex; align-items: center; gap: 5px; padding: 2px 4px; font: ${FONT.label.weight} ${LABEL_FONT}px/1.3 var(--doc-font); white-space: pre; }
.m-async .m-label { color: var(--doc-muted); }
${STEP_CSS}
${SPOTLIGHT_CSS}
.m-hit { stroke: transparent; stroke-width: 14; fill: none; }
.msg:hover .m-line { stroke: var(--doc-primary); }
.sd-mk-head { fill: var(--doc-text); }
.sd-mk-line { fill: none; stroke: var(--doc-muted); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.div-line { stroke: var(--doc-muted); stroke-width: 1; stroke-dasharray: 2 3; }
.div-box { fill: var(--doc-bg); stroke: var(--doc-muted); stroke-width: var(--doc-node-line-width); }
.div-t { fill: var(--doc-muted); font-size: 11.5px; font-weight: 650; }
.blk-box { fill: none; stroke: var(--doc-muted); stroke-width: 1.25; }
.blk-tab { fill: var(--doc-surface-2); stroke: var(--doc-muted); stroke-width: 1.25; }
.blk-op { fill: var(--doc-text); font-size: 11.5px; font-weight: 650; }
.blk-t { fill: var(--doc-muted); font-size: 12px; paint-order: stroke; stroke: var(--doc-bg); stroke-width: 4px; stroke-linejoin: round; }
.blk-else { stroke: var(--doc-muted); stroke-width: 1.25; stroke-dasharray: 5 4; }
.note-box { fill: var(--doc-warning-bg); stroke: var(--doc-warning); stroke-width: var(--doc-node-line-width); }
.note-t { fill: var(--doc-text); font-size: 12px; }
.edit :is(.msg, [data-p]) { cursor: grab; touch-action: none; }
.m-edit { position: absolute; font: ${FONT.label.weight} ${LABEL_FONT}px var(--doc-font); padding: 2px 4px; }
.sd-err { color: var(--doc-danger); font: 12px var(--doc-font-mono); }
` + TIP_CSS;

/** Gap between neighbouring lifelines: all as wide as the widest needed one, within these bounds. */
const SEQ_GAP_MIN = 150, SEQ_GAP_MAX = 260;
/** From this height on the heads are repeated below the messages. */
const SEQ_REPEAT_HEADS = 600;

async function renderSequence(root: ShadowRoot, raw: string, attrs: Record<string, string>, edit?: PluginCtx['editRaw']) {
  const { participants: ps, steps, errors } = parseSequence(raw);
  const wrap = document.createElement('div');
  wrap.className = 'seq';
  root.replaceChildren(wrap);
  if (!ps.length) { wrap.innerHTML = `<div class="sd-err">${esc(t('views.sequenceEmpty'))}</div>`; return; }
  const numbered = attrs.numbered !== undefined && canonicalKeyword('yesNo', attrs.numbered) !== 'no';
  const colored = attrs.colored !== undefined && canonicalKeyword('yesNo', attrs.colored) !== 'no';
  const idx = new Map(ps.map((p, i) => [p.name, i]));
  const kinds = ps.map((p) => p.tags.map(seqKind));
  const color = participantColors(kinds, seriesOrder(wrap, kinds.some((k) => k.includes('person'))));
  /** Class and colour of an element that belongs to participant i (head, bar, message of a colored diagram). */
  const pc = (i: number) => `class="pc" style="--pc:${color[i]}"`;

  // message labels as in graph edges: measured in the font of the page, wrapped evenly, step mark before the text
  const family = getComputedStyle(wrap).fontFamily, labelFont = `${LABEL_FONT}px ${family}`;
  const texts = steps.map((s) => (s.kind === 'msg' ? s.label : '')).join('');
  await Promise.all([`${FONT.label.weight} ${labelFont}`, `600 ${labelFont}`].map((f) => document.fonts?.load(f, texts + '0123456789').catch(() => null)));
  const labels = new Map(steps.flatMap((s) => (s.kind === 'msg'
    ? [[s, labelSize(s.label, (x) => textWidth(x, LABEL_FONT, FONT.label.weight, family), numbered ? stepLead(String(s.n), s.label, (x) => textWidth(x, 11.5, 600, family)) : 0)] as const]
    : [])));

  // widths: header per participant, gaps by the widest labels, then evened out
  const boxW = ps.map((p) => Math.max(110, Math.min(220, Math.max(textWidth(p.name, FONT.title.size, FONT.title.weight), textWidth(p.desc, FONT.desc.size)) + 28)));
  const gap = ps.map((_, i) => (i < ps.length - 1 ? boxW[i] / 2 + boxW[i + 1] / 2 + 28 : 0));
  let rightExtra = 0;
  for (const [s, lab] of labels) {
    const a = idx.get(s.from)!, b = idx.get(s.to)!;
    if (a === b) {
      const need = 40 + lab.w + 8;
      if (a < ps.length - 1) gap[a] = Math.max(gap[a], need);
      else rightExtra = Math.max(rightExtra, need - boxW[a] / 2);
      continue;
    }
    const lo = Math.min(a, b), hi = Math.max(a, b);
    let span = 0;
    for (let i = lo; i < hi; i++) span += gap[i];
    const need = lab.w + 20;
    if (span < need) { const add = (need - span) / (hi - lo); for (let i = lo; i < hi; i++) gap[i] += add; }
  }
  for (const s of steps) {
    if (s.kind !== 'note' || s.over.length !== 1) continue;
    const i = idx.get(s.over[0])!;
    const need = textWidth(s.label, 12) + 24;
    if (i < ps.length - 1) gap[i] = Math.max(gap[i], need / 2 + boxW[i + 1] / 2 + 8);
  }
  const even = Math.min(SEQ_GAP_MAX, Math.max(SEQ_GAP_MIN, ...gap));
  for (let i = 0; i < ps.length - 1; i++) gap[i] = Math.max(gap[i], even);
  const pad = 12;
  const cx: number[] = [];
  let x = pad + boxW[0] / 2;
  ps.forEach((_, i) => { cx.push(x); x += gap[i]; });
  const width = Math.ceil(cx[cx.length - 1] + boxW[ps.length - 1] / 2 + pad + Math.max(0, rightExtra));
  const headH = ps.some((p) => p.desc) ? 50 : 38;

  // rows
  let y = headH + 26;
  const out: string[] = [];
  const msgs: { el: string; tip: string }[] = [];
  /** Activation bars and frames: drawn over the lifelines and under the messages, frames over bars. */
  const bars: string[] = [], blocks: string[] = [];
  /** Open frames, innermost last: horizontal extent of their content and how many frames they contain in depth. */
  const frames: { op: string; label: string; top: number; elses: { y: number; label: string }[]; l: number; r: number; depth: number }[] = [];
  const extend = (l: number, r: number) => frames.forEach((f) => { f.l = Math.min(f.l, l); f.r = Math.max(f.r, r); });
  /** Open activations per participant: who called, where and in which step; a reply to the caller closes it. */
  const calls = ps.map(() => [] as { from: number; y: number; n: number }[]);
  /** Label at (lx, ly) as in graph edges: HTML in a foreignObject, lines from labelSize. */
  const labelEl = (lab: { w: number; h: number; lines: string[] }, n: number, lx: number, ly: number) => (lab.lines.length || numbered
    ? `<foreignObject x="${lx}" y="${ly}" width="${lab.w}" height="${lab.h}"><div class="m-label">${numbered ? `<span class="sd-step">${n}</span>` : ''}${esc(lab.lines.join('\n'))}</div></foreignObject>`
    : '');
  /** Height of every step with its line (a message's middle, a frame's line): a dragged message lands in front of the first below it. */
  const rows: { line: number; mid: number }[] = [];
  for (const s of steps) {
    const top = y;
    let mid: number | undefined;
    if (s.kind === 'block') {
      frames.push({ op: s.op, label: s.label, top: y - 14, elses: [], l: Infinity, r: -Infinity, depth: 0 });
      y += 30;
    } else if (s.kind === 'else') {
      frames[frames.length - 1].elses.push({ y: y - 14, label: s.label });
      y += 26;
    } else if (s.kind === 'end') {
      const f = frames.pop()!;
      if (frames.length) frames[frames.length - 1].depth = Math.max(frames[frames.length - 1].depth, f.depth + 1);
      const m = 16 + 8 * f.depth, tw = textWidth(f.op, 11.5, 650) + 16;
      const l = Math.max(2, f.l === Infinity ? pad : f.l - m);
      const r = Math.min(width - 2, Math.max(f.r === -Infinity ? width - pad : f.r + m, l + tw + Math.max(...[f.label, ...f.elses.map((e) => e.label)].map((x) => textWidth(x, 12))) + 24));
      const guard = (gy: number, label: string, gx: number) => (label ? `<text class="blk-t" x="${gx}" y="${gy + 14}">[${esc(label)}]</text>` : '');
      blocks.push(`<g class="blk"><rect class="blk-box" x="${l}" y="${f.top}" width="${r - l}" height="${y - 18 - f.top}"/>`
        + `<path class="blk-tab" d="M${l} ${f.top} h${tw} v12 l-6 8 H${l} Z"/><text class="blk-op" x="${l + 7}" y="${f.top + 14}">${esc(f.op)}</text>`
        + guard(f.top, f.label, l + tw + 8)
        // the other conditions under the first one, behind the tab: at the left edge they would lie on the activation bars
        + f.elses.map((e) => `<line class="blk-else" x1="${l}" x2="${r}" y1="${e.y}" y2="${e.y}"/>${guard(e.y, e.label, l + tw + 8)}`).join('')
        + '</g>');
      y += 6;
    } else if (s.kind === 'divider') {
      y += 6;
      const tw = textWidth(s.label, 11.5, 650) + 18;
      out.push(`<line class="div-line" x1="${pad}" x2="${width - pad}" y1="${y}" y2="${y}"/>`);
      if (s.label) out.push(`<rect class="div-box" x="${pad}" y="${y - 11}" width="${tw}" height="22" rx="4"/><text class="div-t" x="${pad + 9}" y="${y + 4}">${esc(s.label)}</text>`);
      y += 30;
    } else if (s.kind === 'note') {
      const is = s.over.map((n) => idx.get(n)!);
      const tw = textWidth(s.label, 12) + 20;
      const l = Math.min(...is.map((i) => cx[i])), r = Math.max(...is.map((i) => cx[i]));
      const w = Math.max(tw, r - l + 40);
      const nx = Math.max(2, Math.min((l + r) / 2 - w / 2, width - w - 2));
      out.push(`<rect class="note-box" x="${nx}" y="${y - 12}" width="${w}" height="26" rx="4"/><text class="note-t" x="${nx + w / 2}" y="${y + 5}" text-anchor="middle">${esc(s.label)}</text>`);
      extend(nx, nx + w);
      y += 36;
    } else {
      const a = idx.get(s.from)!, b = idx.get(s.to)!;
      const lab = labels.get(s)!;
      const cls = `msg${s.async ? ' m-async' : ''}${colored ? ' pc' : ''}`;
      // a colored message points with the head of its sender (markers take their colour from where they are defined)
      const mk = `url(#m-arrow${s.async ? '-open' : ''}${colored ? `-p${a}` : ''})`;
      const sty = colored ? ` style="--pc:${color[a]}"` : '';
      let g: string;
      if (a === b) {
        // beside the loop, centred on it; nothing above the loop, so it moves up
        const x0 = cx[a];
        y += Math.max(0, lab.h / 2 - 11) - 14;
        g = `<g class="${cls}"${sty} data-step="${s.n}" data-line="${s.line}"><path class="m-hit" d="M${x0} ${y} h30 v18 h-30"/><path class="m-line" d="M${x0 + 4} ${y} h30 v18 h-28" marker-end="${mk}"/>`
          + labelEl(lab, s.n, x0 + 40, y + 9 - lab.h / 2) + '</g>';
        extend(x0, x0 + 40 + lab.w);
        mid = y + 9;
        y += lab.h / 2 + 40;
      } else {
        // above the line, starting at the sender: 6 px between text and line
        y += Math.max(0, lab.h - 20);
        const x1 = cx[a] + (b > a ? 4 : -4), x2 = cx[b] + (b > a ? -6 : 6);
        g = `<g class="${cls}"${sty} data-step="${s.n}" data-line="${s.line}"><line class="m-hit" x1="${x1}" x2="${x2}" y1="${y}" y2="${y}"/><line class="m-line" x1="${x1}" x2="${x2}" y1="${y}" y2="${y}" marker-end="${mk}"/>`
          + labelEl(lab, s.n, b > a ? cx[a] + 6 : cx[a] - 6 - lab.w, y - 4 - lab.h) + '</g>';
        extend(Math.min(cx[a], cx[b]), Math.max(cx[a], cx[b]));
        // a message back to the caller closes the innermost activation it opened; a call opens one on the callee
        let k = calls[a].length - 1;
        while (k >= 0 && calls[a][k].from !== b) k--;
        if (k >= 0) {
          const [c] = calls[a].splice(k, 1);
          const during = Array.from({ length: s.n - c.n + 1 }, (_, i) => c.n + i).join(' ');
          bars.push(`<rect class="act pc" style="--pc:${color[a]}" x="${cx[a] - 5 + 4 * k}" y="${c.y}" width="10" height="${y - c.y}" data-steps="${during}"/>`);
        }
        if (!s.async) calls[b].push({ from: a, y, n: s.n });
        mid = y - lab.h / 2;
        y += 38;
      }
      msgs.push({ el: g, tip: `<b>${numbered ? `${s.n}. ` : ''}${esc(s.from)} → ${esc(s.to)}</b><br>${esc(s.label) || '–'}<br><span style="opacity:.75">${esc(dt(s.async ? 'views.sequenceAsync' : 'views.sequenceSync'))}</span>` });
      out.push(`<!--msg${msgs.length - 1}-->`);
    }
    rows.push({ line: s.line, mid: mid ?? (s.kind === 'block' || s.kind === 'else' || s.kind === 'end' ? top - 16 : (top + y) / 2) });
  }
  // a long diagram shows the heads again at the end
  const foot = y > SEQ_REPEAT_HEADS ? y + 4 : 0;
  const height = foot ? foot + headH : y + 4;

  const head = (p: SeqParticipant, i: number, top: number) => {
    const w = boxW[i], x0 = cx[i] - w / 2;
    const name = p.name.length > 30 ? p.name.slice(0, 29) + '…' : p.name;
    const kinds = p.tags.map(seqKind);
    // class as written (documented for own CSS) and the canonical kind for the built-in CSS
    const cls = [...new Set(p.tags.flatMap((x, k) => [`t-${x}`, kinds[k] ? `t-${kinds[k]}` : '']).filter(Boolean))].join(' ');
    const rx = kinds.includes('person') ? 18 : kinds.includes('queue') ? headH / 2 : 6;
    return `<g class="${cls} pc" style="--pc:${color[i]}" data-p="${i}"><title>${esc(p.name)}${p.desc ? ` – ${esc(p.desc)}` : ''}</title>`
      + (top ? '' : `<line class="life" x1="${cx[i]}" x2="${cx[i]}" y1="${headH}" y2="${foot || height}"/>`)
      + `<rect class="p-box" x="${x0}" y="${top + 2}" width="${w}" height="${headH - 4}" rx="${rx}"/>`
      + (kinds.includes('db') ? `<path class="p-box" d="M${x0} ${top + 9} q${w / 2} 10 ${w} 0" style="fill:none"/>` : '')
      + `<text class="p-name" x="${cx[i]}" y="${top + (p.desc ? 22 : headH / 2 + 4)}" text-anchor="middle">${esc(name)}</text>`
      + (p.desc ? `<text class="p-desc" x="${cx[i]}" y="${top + 38}" text-anchor="middle">${esc(p.desc.length > 34 ? p.desc.slice(0, 33) + '…' : p.desc)}</text>` : '')
      + '</g>';
  };
  const heads = ps.map((p, i) => head(p, i, 0) + (foot ? head(p, i, foot) : '')).join('');

  let body = out.join('');
  msgs.forEach((m, i) => { body = body.replace(`<!--msg${i}-->`, m.el.replace('<g ', `<g data-i="${i}" `)); });
  wrap.style.setProperty('--sd-w', `${width}px`);
  wrap.style.setProperty('--sd-h', `${height}px`);
  wrap.classList.toggle('colored', colored);
  wrap.innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(dt('views.sequenceTitle'))}">
    <defs>${ARROW_MARKERS}${colored ? ps.map((_, i) => `<g ${pc(i)}>${ARROW_MARKERS.replace(/id="(m-arrow(?:-open)?)"/g, `id="$1-p${i}"`)}</g>`).join('') : ''}</defs>${heads}${bars.join('')}${blocks.join('')}${body}</svg>`
    + (errors.length ? `<div class="sd-err">${errors.map(esc).join('<br>')}</div>` : '');
  const tip = tooltip(root, wrap);
  wrap.querySelectorAll<SVGGElement>('g.msg').forEach((g) => {
    const m = msgs[Number(g.dataset.i)];
    g.addEventListener('mousemove', (ev) => tip.show(m.tip, ev));
    g.addEventListener('mouseleave', () => tip.hide());
  });
  addStepPlayer(root);
  if (edit) editSequence(wrap, edit, width, cx, rows, steps);
}

/**
 * Editor only: a message dragged up or down moves its line in front of the step it lands on (into or out of a frame,
 * the "end" lines stay), a participant dragged sideways takes the nearest column, a double-click on a message edits its
 * label in a field above it.
 */
function editSequence(wrap: HTMLElement, edit: NonNullable<PluginCtx['editRaw']>, width: number, cx: number[], rows: { line: number; mid: number }[], steps: SeqStep[]) {
  const svg = wrap.querySelector('svg')!;
  svg.classList.add('edit');
  /** The elements follow the pointer along one axis; `drop` gets the pointer position in drawing units. */
  const drag = (els: Element[], axis: 'x' | 'y', drop: (at: number) => void) => els.forEach((el) => el.addEventListener('pointerdown', (e) => {
    const ev = e as PointerEvent;
    if (ev.button !== 0) return;
    ev.preventDefault();
    const box = svg.getBoundingClientRect(), k = width / box.width;
    let d = 0;
    const move = (m: PointerEvent) => {
      d = (axis === 'x' ? m.clientX - ev.clientX : m.clientY - ev.clientY) * k;
      els.forEach((x) => x.setAttribute('transform', axis === 'x' ? `translate(${d} 0)` : `translate(0 ${d})`));
    };
    const clear = () => els.forEach((x) => x.removeAttribute('transform'));
    trackPointer(ev, null, {
      move,
      end: (u) => { clear(); if (Math.abs(d) >= 4) drop((axis === 'x' ? u.clientX - box.left : u.clientY - box.top) * k); },
      cancel: clear,
    });
  }));
  // frames closed only at the end of the text repeat the line of their start: no place of their own
  const seen = new Set<number>();
  const places = rows.filter((r) => !seen.has(r.line) && seen.add(r.line));
  const last = Math.max(...places.map((r) => r.line)) + 1;
  svg.querySelectorAll<SVGGElement>('g.msg').forEach((g) => {
    const line = +g.dataset.line!;
    drag([g], 'y', (y) => {
      const at = places.find((r) => r.line !== line && r.mid > y)?.line ?? last;
      edit((raw) => moveLine(raw, line, at));
    });
    g.addEventListener('dblclick', () => {
      const s = steps.find((x) => x.kind === 'msg' && x.line === line) as Extract<SeqStep, { kind: 'msg' }>;
      const r = (g.querySelector('foreignObject') ?? g).getBoundingClientRect(), w = wrap.getBoundingClientRect(), k = width / w.width;
      const input = document.createElement('input');
      input.className = 'm-edit';
      input.value = s.label;
      input.style.cssText = `left: ${(r.left - w.left) * k}px; top: ${(r.top - w.top) * k}px; width: ${Math.max(140, r.width * k)}px`;
      wrap.append(input);
      input.focus();
      input.select();
      let done = false;
      const finish = (save: boolean) => {
        if (done) return;
        done = true;
        input.remove();
        if (save && input.value.trim() !== s.label) edit((raw) => setMessageLabel(raw, line, input.value.trim()));
      };
      // Field keys like in the search panel (editors/find.ts), not app commands
      input.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      };
      input.addEventListener('blur', () => finish(true));
    });
  });
  for (let i = 0; i < cx.length; i++) {
    drag([...svg.querySelectorAll(`g[data-p="${i}"]`)], 'x', (x) => {
      const to = cx.reduce((b, c, j) => (Math.abs(c - x) < Math.abs(cx[b] - x) ? j : b), 0);
      if (to !== i) edit((raw) => moveParticipant(raw, i, to));
    });
  }
}

const sequencePlugin: PluginDef = {
  name: 'sd-sequence',
  alias: 'sequence',
  get title() { return t('views.sequenceTitle'); },
  icon: 'sequence',
  get description() { return t('views.sequenceDescription'); },
  get useWhen() { return t('views.sequenceUseWhen'); },
  editor: 'properties',
  textContent: true,
  validate: (raw) => parseSequence(raw).problems,
  get attributes() {
    const no = spell('yesNo', 'no');
    return {
      numbered: { label: t('views.sequenceAttrNumbered'), type: 'enum' as const, values: [no, spell('yesNo', 'yes')], default: no, help: t('views.sequenceAttrNumberedHelp') },
      colored: { label: t('views.sequenceAttrColored'), type: 'enum' as const, values: [no, spell('yesNo', 'yes')], default: no, help: t('views.sequenceAttrColoredHelp') },
    };
  },
  get syntax() {
    return [
      { code: t('views.sequenceSyntaxSync'), text: t('views.sequenceSyntaxSyncText') },
      { code: t('views.sequenceSyntaxAsync'), text: t('views.sequenceSyntaxAsyncText') },
      { code: t('views.sequenceSyntaxSelf'), text: t('views.sequenceSyntaxSelfText') },
      { code: t('views.sequenceSyntaxDivider'), text: t('views.sequenceSyntaxDividerText') },
      { code: t('views.sequenceSyntaxBlock'), text: t('views.sequenceSyntaxBlockText') },
      { code: 'note A: Text', text: t('views.sequenceSyntaxNoteText') },
      { code: t('views.sequenceSyntaxParticipant'), text: t('views.sequenceSyntaxParticipantText') },
      { code: t('views.sequenceSyntaxKinds'), text: t('views.sequenceSyntaxKindsText') },
    ];
  },
  /** Example to insert: in the document language, because it ends up in the page. */
  get template() { return dt('views.sequenceTemplate'); },
  css: SEQ_CSS,
  render: (ctx) => renderSequence(ctx.root, ctx.raw, ctx.attrs, ctx.editRaw),
};
registerPlugin(sequencePlugin);

// ---------------------------------------------------------------------------------------------
// Pipeline: processing chains with steps and one measured value per step

interface PipeStep { name: string; tags: string[]; value: number | null; note: string }
interface Pipe { name: string; desc: string; tags: string[]; steps: PipeStep[] }

export function parsePipeline(raw: string): Pipe[] {
  const pipes: Pipe[] = [];
  const lines = contentLines(raw);
  const base = Math.min(...lines.map((l) => l.indent), 99);
  for (const l of lines) {
    const ci = l.text.indexOf(':');
    const head = splitTags(ci >= 0 ? l.text.slice(0, ci) : l.text);
    const rest = ci >= 0 ? l.text.slice(ci + 1).trim() : '';
    if (l.indent <= base || !pipes.length) {
      pipes.push({ name: head.text, desc: rest, tags: head.tags, steps: [] });
      continue;
    }
    const m = /^([-+−]?[\d.]+(?:,\d+)?)\s*%?\s*(.*)$/.exec(rest);
    const value = m ? parseNumber(m[1]) : null;
    const note = (m ? m[2] : rest).replace(/^[–\-·]\s*/, '');
    pipes[pipes.length - 1].steps.push({ name: head.text, tags: head.tags, value, note });
  }
  return pipes;
}

/** Step kinds with an icon (canonical forms, see `pipelineTag` in core/i18n/keywords.ts); labels in the document language. */
const PIPE_TAGS: Record<string, { icon: string; label: MessageKey }> = {
  external: { icon: symbolSvg('arrow-up-right'), label: 'views.pipelineTagExternal' },
  ai: { icon: symbolSvg('sparkles'), label: 'views.pipelineTagAi' },
  check: { icon: symbolSvg('check'), label: 'views.pipelineTagCheck' },
  new: { icon: symbolSvg('star'), label: 'views.pipelineTagNew' },
  legacy: { icon: symbolSvg('hourglass'), label: 'views.pipelineTagLegacy' },
};
/** Known kind of a step tag (`ki` → `ai`), or undefined. */
const pipeTag = (tag: string) => { const c = canonicalKeyword('pipelineTag', tag); return c && PIPE_TAGS[c] ? c : undefined; };

const PIPE_CSS = `
:host { display: block; }
.pl { position: relative; font-family: var(--doc-font); color: var(--doc-text); display: grid; gap: 14px; }
.row { display: grid; grid-template-columns: 170px 1fr; gap: 12px; align-items: start; }
@media (max-width: 720px) { .row { grid-template-columns: 1fr; } }
.ph { padding-top: 4px; }
.pn { font-weight: 700; font-size: 14px; }
.pd { font-size: 12px; color: color-mix(in srgb, var(--doc-muted) 70%, var(--doc-text)); margin-top: 1px; }
.steps { display: flex; flex-wrap: wrap; gap: 6px 2px; }
.st { position: relative; min-width: 96px; max-width: 170px; padding: 6px 18px 8px 16px; box-sizing: border-box;
  background: var(--doc-surface-2); clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%, 10px 50%);
  font-size: 11.5px; line-height: 1.25; cursor: default; }
.st:first-child { clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%); padding-left: 10px; border-radius: 4px 0 0 4px; }
.st:hover { background: color-mix(in srgb, var(--doc-primary) 14%, var(--doc-surface-2)); }
.sn { font-weight: 600; overflow-wrap: break-word; hyphens: auto; }
.sv { font-size: 11px; color: color-mix(in srgb, var(--doc-muted) 55%, var(--doc-text)); font-variant-numeric: tabular-nums; margin-top: 2px; }
.sv b { color: var(--doc-text); font-weight: 650; }
.bar { position: absolute; left: 0; bottom: 0; height: 4px; background: var(--doc-series-1, var(--doc-primary)); border-radius: 0 2px 2px 0; }
.ic { font-size: 12px; margin-left: 3px; color: color-mix(in srgb, var(--doc-primary) 80%, var(--doc-text)); }
.sym { vertical-align: -.15em; }
.t-ai { background: color-mix(in srgb, var(--doc-series-3, #00b894) 18%, var(--doc-surface-2)); }
.t-external .sn::after { content: ''; }
.lg { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 11.5px; color: var(--doc-muted); padding-top: 6px; border-top: 1px solid var(--doc-border); }
.lg .bar-s { display: inline-block; width: 22px; height: 4px; background: var(--doc-series-1, var(--doc-primary)); border-radius: 2px; vertical-align: middle; margin-right: 5px; }
` + TIP_CSS;

function renderPipeline(root: ShadowRoot, raw: string, attrs: Record<string, string>) {
  const pipes = parsePipeline(raw);
  const max = parseNumber(attrs.max ?? '') ?? 100;
  const unit = attrs.unit ?? '';
  const wrap = document.createElement('div');
  wrap.className = 'pl';
  wrap.lang = docLang(); // hyphenation of long step names
  root.replaceChildren(wrap);
  if (!pipes.length) { wrap.textContent = t('views.pipelineEmpty'); return; }
  const used = new Set<string>();
  const tips: string[] = [];
  let hasValue = false;
  // long CamelCase names may break at word boundaries
  const breakable = (x: string) => esc(x).replace(/(\p{Ll})(\p{Lu})/gu, '$1<wbr>$2');
  wrap.innerHTML = pipes.map((p) => `<div class="row"><div class="ph"><div class="pn">${esc(p.name)}</div>${p.desc ? `<div class="pd">${esc(p.desc)}</div>` : ''}</div><div class="steps">`
    + p.steps.map((s) => {
      s.tags.forEach((x) => used.add(x));
      if (s.value !== null) hasValue = true;
      const kinds = s.tags.map(pipeTag);
      const icons = kinds.map((k) => (k ? `<span class="ic" aria-label="${esc(dt(PIPE_TAGS[k].label))}">${PIPE_TAGS[k].icon}</span>` : '')).join('');
      const pct = s.value === null ? 0 : Math.max(0, Math.min(100, (s.value / max) * 100));
      tips.push(`<b>${esc(s.name)}</b><br>${s.value !== null ? `${fmt(s.value, 1)} ${esc(unit)}<br>` : ''}${s.note ? `${esc(s.note)}<br>` : ''}`
        + s.tags.map((x, i) => { const k = kinds[i]; return `<span style="opacity:.75">${k ? PIPE_TAGS[k].icon : '·'} ${esc(k ? dt(PIPE_TAGS[k].label) : x)}</span>`; }).join('<br>'));
      // class as written (documented for own CSS, e.g. German aliases) and the canonical kind for the built-in CSS
      const cls = [...new Set(s.tags.flatMap((x, i) => [`t-${x}`, kinds[i] ? `t-${kinds[i]}` : '']).filter(Boolean))].join(' ');
      return `<div class="st ${cls}" data-i="${tips.length - 1}"><div class="sn">${breakable(s.name)}${icons}</div>`
        + (s.value !== null ? `<div class="sv"><b>${fmt(s.value, 1)}</b>${unit.startsWith('%') ? ' %' : ''}</div><div class="bar" style="width:${pct}%"></div>` : (s.note ? `<div class="sv">${esc(s.note)}</div>` : ''))
        + '</div>';
    }).join('') + '</div></div>').join('')
    + ((hasValue || used.size) ? `<div class="lg">${hasValue ? `<span><span class="bar-s"></span>${esc(dt('views.pipelineLegend', { unit: unit || dt('views.chartValue'), max: fmt(max) }))}</span>` : ''}`
      + [...new Set([...used].map(pipeTag))].filter((k): k is string => !!k).map((k) => `<span>${PIPE_TAGS[k].icon} ${esc(dt(PIPE_TAGS[k].label))}</span>`).join('') + '</div>' : '');
  const tip = tooltip(root, wrap);
  wrap.querySelectorAll<HTMLElement>('.st').forEach((el) => {
    el.addEventListener('mousemove', (ev) => tip.show(tips[Number(el.dataset.i)], ev));
    el.addEventListener('mouseleave', () => tip.hide());
  });
}

const pipelinePlugin: PluginDef = {
  name: 'sd-pipeline',
  alias: 'pipeline',
  get title() { return t('views.pipelineTitle'); },
  icon: 'workflow',
  get description() { return t('views.pipelineDescription'); },
  get useWhen() { return t('views.pipelineUseWhen'); },
  editor: 'properties',
  textContent: true,
  get attributes() {
    return {
      unit: { label: t('views.pipelineAttrUnit'), type: 'text' as const, help: t('views.pipelineAttrUnitHelp') },
      max: { label: t('views.pipelineAttrMax'), type: 'number' as const, default: '100', help: t('views.pipelineAttrMaxHelp') },
    };
  },
  get syntax() {
    return [
      { code: t('views.pipelineSyntaxChain'), text: t('views.pipelineSyntaxChainText') },
      { code: t('views.pipelineSyntaxNote'), text: t('views.pipelineSyntaxNoteText') },
      { code: t('views.pipelineSyntaxExternal'), text: t('views.pipelineSyntaxExternalText') },
      { code: t('views.pipelineSyntaxAi'), text: t('views.pipelineSyntaxAiText') },
      { code: t('views.pipelineSyntaxCheck'), text: t('views.pipelineSyntaxCheckText') },
      { code: t('views.pipelineSyntaxUnit'), text: t('views.pipelineSyntaxUnitText') },
    ];
  },
  /** Example to insert: in the document language, because it ends up in the page. */
  get template() { return dt('views.pipelineTemplate'); },
  css: PIPE_CSS,
  render(ctx) { renderPipeline(ctx.root, ctx.raw, ctx.attrs); },
};
registerPlugin(pipelinePlugin);

// ---------------------------------------------------------------------------------------------
// Bar and column chart

/** Value separators of a bar row ("12, 3", "12; 3", "12 | 3"); a comma without a space is a decimal comma. */
const BAR_SEP = /[;|]|,\s+/;

export function parseBars(raw: string) {
  const rows: { label: string; values: number[]; line: number }[] = [];
  const problems: LineProblem[] = [];
  for (const l of contentLines(raw)) {
    const ci = l.text.lastIndexOf(':');
    if (ci < 0) { problems.push({ line: l.line, message: t('views.barsNeedsLabel') }); continue; }
    const vals = l.text.slice(ci + 1).split(BAR_SEP).map((v) => parseNumber(v));
    if (vals.some((v) => v === null)) { problems.push({ line: l.line, message: t('views.barsNeedsNumbers') }); continue; }
    rows.push({ label: l.text.slice(0, ci).trim(), values: vals as number[], line: l.line });
  }
  return { rows, errors: problems.map(lineMessage(raw)), problems };
}

/**
 * Sets cell `col` of the bar row in `line`: 0 the label, 1… the values, written as typed (in the notation of the
 * document); not a number leaves the text as it is. Missing values in front become 0, the separators of the line stay.
 */
export function setBarsCell(raw: string, line: number, col: number, text: string): string {
  const lines = raw.split('\n');
  const l = lines[line], ci = l.lastIndexOf(':');
  if (ci < 0 || (col > 0 && parseNumber(text) === null)) return raw;
  if (col === 0) { lines[line] = l.slice(0, ci).replace(/\S(.*\S)?/, text) + l.slice(ci); return lines.join('\n'); }
  // values at even places, separators at odd ones
  const parts = l.slice(ci + 1).split(new RegExp(`(${BAR_SEP.source})`));
  while (parts.length < 2 * col - 1) parts.push((parts[1] ?? ',').trimEnd(), ' 0');
  parts[2 * col - 2] = parts[2 * col - 2].replace(/\S(.*\S)?/, text);
  lines[line] = l.slice(0, ci + 1) + parts.join('');
  return lines.join('\n');
}

/** Adds a row `label` with zeros behind the last row, like it in indentation, number of values and separator. */
export function addBarsRow(raw: string, label: string): string {
  const rows = parseBars(raw).rows, last = rows[rows.length - 1];
  if (!last) return raw;
  const lines = raw.split('\n'), l = lines[last.line];
  const sep = /\s*(?:[;|]|,\s+)\s*/.exec(l.slice(l.lastIndexOf(':') + 1))?.[0] ?? ', ';
  lines.splice(last.line + 1, 0, `${/^\s*/.exec(l)![0]}${label}: ${last.values.map(() => '0').join(sep)}`);
  return lines.join('\n');
}

/** "Nice" axis steps: 1, 2, 2.5, 5 × 10^n */
function niceStep(max: number, count = 4) {
  const raw = max / count;
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const f = [1, 2, 2.5, 5, 10].find((x) => x * p >= raw) ?? 10;
  return f * p;
}

const BARS_CSS = `
:host { display: block; }
.bc { position: relative; font-family: var(--doc-font); color: var(--doc-text); font-size: 12px; }
.title { font-weight: 650; font-size: 13.5px; margin-bottom: 6px; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-bottom: 10px; color: var(--doc-text); }
.legend .sw, .sd-tip .sw { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }
.s0 { background: var(--doc-series-1); } .s1 { background: var(--doc-series-2); } .s2 { background: var(--doc-series-3); } .s3 { background: var(--doc-series-4); }
.s4 { background: var(--doc-muted); }
/* Values in segments and above columns: font size 0 when the segment or column is narrower than the text (--need),
   so it also holds in the built page without script */
.seg { container-type: size; color: var(--doc-series-ink); display: flex; align-items: center; justify-content: center; }
.seg.s4 { color: var(--doc-bg); } /* black is too weak on the light muted gray */
.seg span, .sum { font-size: clamp(0px, (100cqw - var(--need)) * 999, 11px); line-height: 1; font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }
/* bars (horizontal) */
.hb { display: grid; grid-template-columns: minmax(60px, max-content) 1fr minmax(52px, max-content); gap: 5px 10px; align-items: center; }
.hb .lab { text-align: right; color: var(--doc-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 180px; }
.hb .track { display: flex; gap: 2px; height: 16px; }
.hb .seg { height: 100%; min-width: 0; }
.hb .seg:last-child { border-radius: 0 4px 4px 0; }
.hb .val { color: var(--doc-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.hb .r:hover .seg, .hb .grp:hover .seg { filter: brightness(1.08); }
/* columns (vertical) */
.vb { position: relative; display: grid; padding-top: 16px; grid-template-columns: max-content 1fr; gap: 0 8px; }
.ax { position: relative; color: var(--doc-muted); font-variant-numeric: tabular-nums; text-align: right; }
.ax span { position: absolute; right: 0; transform: translateY(-50%); white-space: nowrap; }
.plot { position: relative; border-bottom: 1px solid var(--doc-border); }
.grid { position: absolute; left: 0; right: 0; border-top: 1px solid color-mix(in srgb, var(--doc-border) 60%, transparent); }
.cols { position: absolute; inset: 0; display: flex; align-items: flex-end; }
.col { flex: 1; display: flex; flex-direction: column-reverse; align-items: center; gap: 2px; height: 100%; justify-content: flex-start; min-width: 0; container-type: size; }
.col .seg { width: 76%; flex: none; }
.col .sum { color: var(--doc-text); margin-bottom: 2px; }
.guide { position: absolute; left: 0; right: 0; border-top: 1px dashed var(--doc-text); pointer-events: none; }
.guide span { position: absolute; right: 100%; margin-right: 2px; transform: translateY(-50%); padding: 0 4px; border-radius: 3px;
  background: var(--doc-text); color: var(--doc-bg); font-variant-numeric: tabular-nums; white-space: nowrap; }
.col .seg:last-child { border-radius: 4px 4px 0 0; }
.col:hover .seg { filter: brightness(1.08); }
/* line and area: the lines over the grid, a vertical guide line at the hovered point */
.lines { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.lines polyline { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
.lines polygon { fill-opacity: .18; stroke: none; }
.lc .col { position: relative; }
.lc .col:hover::after { content: ''; position: absolute; top: 0; bottom: 0; left: 50%; border-left: 1px dashed var(--doc-text); }
.xl { display: flex; grid-column: 2; color: var(--doc-muted); margin-top: 4px; }
.xl span { flex: 1; text-align: center; white-space: nowrap; overflow: visible; min-width: 0; font-size: 11px; }
details { margin-top: 8px; color: var(--doc-muted); }
details > button { margin-top: 6px; }
summary { cursor: pointer; font-size: 11.5px; }
table { border-collapse: collapse; margin-top: 6px; font-variant-numeric: tabular-nums; }
th, td { padding: 2px 10px 2px 0; text-align: right; border-bottom: 1px solid var(--doc-border); }
th:first-child, td:first-child { text-align: left; }
.sd-err { color: var(--doc-danger); font: 12px var(--doc-font-mono); }
` + TIP_CSS + TABLE_EDIT_CSS;

function renderBars(root: ShadowRoot, raw: string, attrs: Record<string, string>, edit?: PluginCtx['editRaw']) {
  const { rows, errors } = parseBars(raw);
  const series = (attrs.series ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const nSeries = Math.max(1, ...rows.map((r) => r.values.length));
  while (series.length < nSeries) series.push(nSeries === 1 ? (attrs.unit ?? dt('views.chartValue')) : dt('views.barsSeries', { n: series.length + 1 }));
  const share = canonicalKeyword('barsScale', attrs.scale ?? '') === 'share';
  const form = canonicalKeyword('barsForm', attrs.form ?? '') ?? 'bars';
  /** Line and area: the axes of the columns, one line per series instead of stacked columns. */
  const lines = form === 'line' || form === 'area';
  /** Several values per row add up (bars, columns): sum in the tooltip and the table. Lines do not. */
  const stacked = nSeries > 1 && !lines;
  /** Already escaped: it goes into the HTML below as it is. */
  const unit = attrs.unit ? ` ${esc(attrs.unit)}` : '';
  const sc = (i: number) => `s${Math.min(i, 4)}`;
  const wrap = document.createElement('div');
  wrap.className = 'bc';
  root.replaceChildren(wrap);
  if (!rows.length) { wrap.innerHTML = `<div class="sd-err">${errors.map(esc).join('<br>') || esc(t('views.barsEmpty'))}</div>`; return; }

  const total = (r: { values: number[] }) => r.values.reduce((a, b) => a + b, 0);
  const pctOf = (r: { values: number[] }, i: number) => (total(r) ? (r.values[i] / total(r)) * 100 : 0);
  // Share with one series: each bar is its share of the total of all rows (like a pie chart). Several series:
  // each row to 100 %.
  const ofAll = share && nSeries === 1;
  const grand = rows.reduce((a, r) => a + total(r), 0);
  const pctAll = (r: { values: number[] }) => (grand ? (total(r) / grand) * 100 : 0);
  const maxAll = Math.max(...rows.map(pctAll), 1e-9);
  const tipFor = (r: { label: string; values: number[] }) => `<b>${esc(r.label)}</b><br>` + r.values.map((v, i) =>
    `<span class="sw ${sc(i)}"></span>${esc(series[i])}: ${fmt(v, 2)}${unit}${nSeries > 1 && (!lines || share) ? ` (${fmt(pctOf(r, i), 1)} %)` : ofAll ? ` (${fmt(pctAll(r), 1)} %)` : ''}`).join('<br>')
    + (stacked ? `<br>${esc(dt('views.barsSum'))}: ${fmt(total(r), 2)}${unit}` : '');
  /** Value printed in a segment or above a column; shown only where it fits (BARS_CSS). */
  const label = (text: string, cls = '') => `<span${cls ? ` class="${cls}"` : ''} style="--need:${Math.ceil(textWidth(text, 11, 600)) + 6}px">${esc(text)}</span>`;
  const segText = (r: { values: number[] }, i: number) => (share ? `${fmt(pctOf(r, i))} %` : fmt(r.values[i], 2));

  /** One line per series through the middle of each column slot; `area` fills down to the axis. */
  const lineSvg = (h: number, axisMax: number) => {
    const pt = (r: { values: number[] }, ri: number, i: number) => {
      const v = ofAll ? pctAll(r) : share ? pctOf(r, i) : r.values[i];
      return `${ri + 0.5},${h - (v / axisMax) * h}`;
    };
    return `<svg class="lines" viewBox="0 0 ${rows.length} ${h}" preserveAspectRatio="none">${series.map((_, i) => {
      const own = rows.map((r, ri) => ({ r, ri })).filter(({ r }) => r.values[i] !== undefined);
      if (!own.length) return '';
      const pts = own.map(({ r, ri }) => pt(r, ri, i)).join(' ');
      const color = i < 4 ? `var(--doc-series-${i + 1})` : 'var(--doc-muted)';
      return (form === 'area' ? `<polygon points="${own[0].ri + 0.5},${h} ${pts} ${own[own.length - 1].ri + 0.5},${h}" style="fill:${color}"/>` : '')
        + `<polyline points="${pts}" style="stroke:${color}"/>`;
    }).join('')}</svg>`;
  };

  let html = attrs.title ? `<div class="title">${esc(attrs.title)}</div>` : '';
  if (nSeries > 1) html += `<div class="legend">${series.map((s, i) => `<span><span class="sw ${sc(i)}"></span>${esc(s)}</span>`).join('')}</div>`;

  if (form === 'bars') {
    const max = share ? 100 : Math.max(...rows.map(total), 1);
    html += '<div class="hb">' + rows.map((r, ri) => {
      const segs = r.values.map((v, i) => {
        const w = ofAll ? (pctAll(r) / maxAll) * 100 : share ? pctOf(r, i) : (v / max) * 100;
        return w > 0 ? `<div class="seg ${sc(i)}" style="width:${w}%">${nSeries > 1 ? label(segText(r, i)) : ''}</div>` : '';
      }).join('');
      const val = ofAll ? `${fmt(pctAll(r), 1)} %` : share ? `${fmt(pctOf(r, nSeries - 1), 1)} % ${esc(series[nSeries - 1])}` : `${fmt(total(r), 2)}${unit}`;
      return `<div class="lab" title="${esc(r.label)}">${esc(r.label)}</div><div class="track grp" data-i="${ri}">${segs}</div><div class="val">${val}</div>`;
    }).join('') + '</div>';
  } else {
    const h = Number(attrs.height) || 180;
    const top = ofAll ? maxAll : share ? 100 : Math.max(...rows.map((r) => (lines ? Math.max(...r.values) : total(r))), 1);
    const step = share && !ofAll ? 25 : niceStep(top);
    const axisMax = share && !ofAll ? 100 : Math.ceil(top / step) * step;
    const ticks: number[] = [];
    for (let v = 0; v <= axisMax + 1e-9; v += step) ticks.push(v);
    const every = Math.ceil(rows.length / 14);
    // Height and value of each column's top (or the point of a single line), for the sum above it and the guide
    // line; none when every column is 100 % or there are several lines
    const tops = rows.map((r) => ofAll ? { px: (pctAll(r) / axisMax) * h, text: `${fmt(pctAll(r), 1)} %` }
      : share || (lines && nSeries > 1) ? null : { px: (total(r) / axisMax) * h, text: fmt(total(r), 2) });
    const tickText = (v: number) => `${fmt(v)}${share ? ' %' : ''}`;
    const axW = Math.ceil(Math.max(...ticks.map((v) => textWidth(tickText(v), 12))));
    html += `<div class="vb${lines ? ' lc' : ''}"><div class="ax" style="height:${h}px;width:${axW}px">${ticks.map((v) => `<span style="top:${h - (v / axisMax) * h}px">${tickText(v)}</span>`).join('')}</div>`
      + `<div class="plot" style="height:${h}px">${ticks.slice(1).map((v) => `<div class="grid" style="top:${h - (v / axisMax) * h}px"></div>`).join('')}`
      + (lines ? lineSvg(h, axisMax) : '')
      // the columns, or for lines empty slots that take the pointer for tooltip and guide lines
      + `<div class="cols">${rows.map((r, ri) => `<div class="col grp" data-i="${ri}"${tops[ri] ? ` data-top="${h - tops[ri]!.px}" data-val="${tops[ri]!.text}"` : ''}>${lines ? '' : r.values.map((v, i) => {
        const px = ofAll ? (pctAll(r) / axisMax) * h : share ? (pctOf(r, i) / 100) * h : (v / axisMax) * h;
        // 15 px: room for the 11 px value
        return px > 0 ? `<div class="seg ${sc(i)}" style="height:${Math.max(2, px - 2)}px">${nSeries > 1 && px >= 15 ? label(segText(r, i)) : ''}</div>` : '';
      }).join('')}${tops[ri] && !lines ? label(tops[ri]!.text, 'sum') : ''}</div>`).join('')}</div><div class="guide" hidden><span></span></div></div>`
      + `<div class="xl">${rows.map((r, i) => `<span>${i % every === 0 ? esc(r.label) : ''}</span>`).join('')}</div></div>`;
  }
  // table as an alternative to the chart (accessibility, exact values); in the editor open, with editable cells
  const col = (i: number) => (edit ? ` data-col="${i}"` : '');
  html += `<details${edit ? ' open' : ''}><summary>${esc(dt('views.barsAsTable'))}</summary><table><tr><th></th>${series.map((s) => `<th>${esc(s)}</th>`).join('')}${stacked ? `<th>${esc(dt('views.barsSum'))}</th>` : ''}</tr>`
    + rows.map((r) => `<tr data-line="${r.line}"><td${col(0)}>${esc(r.label)}</td>${series.map((_, i) => `<td${col(i + 1)}>${r.values[i] !== undefined ? fmt(r.values[i], 2) : ''}</td>`).join('')}${stacked ? `<td>${fmt(total(r), 2)}</td>` : ''}`
      + (edit ? `<td><button data-act="remove" title="${esc(t('views.tableRemoveRow'))}">−</button></td>` : '') + '</tr>').join('')
    + `</table>${edit ? `<button data-act="add">+ ${esc(t('views.tableAddRow'))}</button>` : ''}</details>`;
  if (errors.length) html += `<div class="sd-err">${errors.map(esc).join('<br>')}</div>`;
  wrap.innerHTML = html;
  const tip = tooltip(root, wrap);
  // Columns: a guide line at the top of the hovered column, with its value on the axis
  const guide = wrap.querySelector<HTMLElement>('.guide');
  wrap.querySelectorAll<HTMLElement>('.grp').forEach((el) => {
    const r = rows[Number(el.dataset.i)];
    el.addEventListener('mousemove', (ev) => {
      tip.show(tipFor(r), ev);
      if (guide && el.dataset.top) { guide.style.top = `${el.dataset.top}px`; guide.firstElementChild!.textContent = el.dataset.val!; guide.hidden = false; }
    });
    el.addEventListener('mouseleave', () => { tip.hide(); if (guide) guide.hidden = true; });
  });
  if (edit) editTable(wrap, edit, setBarsCell, {
    add: (r) => addBarsRow(r, dt('views.tableNewRow')),
    remove: (r, b) => removeLine(r, +b.closest<HTMLElement>('[data-line]')!.dataset.line!),
  });
}

const barsPlugin: PluginDef = {
  name: 'sd-bars',
  alias: 'bars',
  get title() { return t('views.barsTitle'); },
  icon: 'chart',
  get description() { return t('views.barsDescription'); },
  get useWhen() { return t('views.barsUseWhen'); },
  editor: 'properties',
  textContent: true,
  validate: (raw) => parseBars(raw).problems,
  /** Choices of `form` and `scale` in the document language; every form is read (core/i18n/keywords.ts). */
  get attributes() {
    const bars = spell('barsForm', 'bars'), absolute = spell('barsScale', 'absolute');
    const forms = ['bars', 'columns', 'line', 'area'].map((f) => spell('barsForm', f));
    return {
      title: { label: t('views.barsAttrTitle'), type: 'text' as const },
      form: { label: t('views.barsAttrForm'), type: 'enum' as const, values: forms, default: bars, help: t('views.barsAttrFormHelp') },
      series: { label: t('views.barsAttrSeries'), type: 'text' as const, help: t('views.barsAttrSeriesHelp') },
      scale: { label: t('views.barsAttrScale'), type: 'enum' as const, values: [absolute, spell('barsScale', 'share')], default: absolute, help: t('views.barsAttrScaleHelp') },
      unit: { label: t('views.barsAttrUnit'), type: 'text' as const },
      height: { label: t('views.barsAttrHeight'), type: 'number' as const, default: '180' },
    };
  },
  get syntax() {
    return [
      { code: t('views.barsSyntaxRow'), text: t('views.barsSyntaxRowText') },
      { code: t('views.barsSyntaxStacked'), text: t('views.barsSyntaxStackedText') },
      { code: t('views.barsSyntaxSeries'), text: t('views.barsSyntaxSeriesText') },
      { code: t('views.barsSyntaxColumns'), text: t('views.barsSyntaxColumnsText') },
      { code: t('views.barsSyntaxLine'), text: t('views.barsSyntaxLineText') },
      { code: t('views.barsSyntaxShare'), text: t('views.barsSyntaxShareText') },
    ];
  },
  /** Example to insert: in the document language, because it ends up in the page. */
  get template() { return dt('views.barsTemplate'); },
  css: BARS_CSS,
  render(ctx) { renderBars(ctx.root, ctx.raw, ctx.attrs, ctx.editRaw); },
};
registerPlugin(barsPlugin);
