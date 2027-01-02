// Drawing the grid views (reading in model.ts):
//   <story-map>  user story map    <journey>  customer journey    <kanban> cards by status
//   <matrix>     2×2 matrix        <decisions> decision table with check
//   <risk-matrix> the matrix shorthand as a 5×5 grid
// All of them only read text (editing in the source or the properties editor) and use the theme variables. In the editor
// (ctx.editRaw) cards of story map and Kanban and the points of the matrix can be dragged; that changes one line. The
// cells of the decision table are edited in place, rules and columns added and removed.
// Labels inside the diagrams follow the document language, messages and type descriptions the UI language.
import { registerPlugin, type PluginDef, type PluginCtx } from '../../core/registry';
import { t, translate, type MessageKey, type Params } from '../../core/i18n';
import { docLang, formatNumber, parseNumber } from '../../core/i18n/docLang';
import { parseStoryMap, parseKanban, parseJourney, parseMatrix, parseDecisions, parseKeyList, storyStatus, moveStory, moveKanbanCard, setMatrixValues, editDecisions, NO_RELEASE, type Problem, type DecisionTable, type MatrixItem } from './model';
import { textWidth, editTable, removeLine, TABLE_EDIT_CSS } from '../charts';
import { setCell, insertRow, insertColumn, deleteColumn } from '../../core/mdTable';
import { symbolSvg } from '../../core/diagramIcons';
import { fitScale } from '../graph/css';
import { lineNumber } from '../../core/scan';
import { trackPointer } from '../../core/pointerDrag';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (n: number) => formatNumber(n, { maximumFractionDigits: 1 });
/** Text inside the diagram: in the document language, like the rest of the page. */
const dt = (key: MessageKey, params?: Params) => translate(docLang(), key, params);
const errBox = (raw: string, errors: Problem[]) => (errors.length
  ? `<div class="sd-err">${errors.map((e) => esc(t('views.atLine', { line: lineNumber(raw, e.line), text: e.message }))).join('<br>')}</div>` : '');

const BASE_CSS = `
:host { display: block; }
.sd-err { color: var(--doc-danger); font: 12px var(--doc-font-mono); margin-top: 8px; }
.empty { color: var(--doc-muted); font: 13px var(--doc-font); }
.scroll { overflow-x: auto; padding-bottom: 4px; }
`;

// Story map and journey: wider than the column, they shrink like graphs (fitToColumn in graph/css.ts), down to
// MIN_FIT_SCALE; beyond that the block around them scrolls and fades (editor: .cm-lp-more, built page: build.ts),
// with the first column standing still. zoom instead of transform: the grid lays out its text again anyway, and
// zoom also shrinks the space it takes. --sd-w is the natural width (fixed first column and minimum columns).
const fitGrid = (sel: string, first: string) => `@container sd-column (min-width: 0) {
  ${sel} { ${fitScale('zoom')} }
}
${first} { position: sticky; left: 0; z-index: 1; }
`;

/** Registers a type with text content. Object.assign keeps the getters of `def` (texts are read lazily). */
function textPlugin(def: Omit<PluginDef, 'editor' | 'textContent'>): void {
  registerPlugin(Object.assign(def, { editor: 'properties' as const, textContent: true }));
}

// ---------------------------------------------------------------------------------------------
// Story Map

/** Look of the story status (canonical forms, see `storyStatus` in core/i18n/keywords.ts). */
const STATUS: Record<string, { icon: string; label: MessageKey }> = {
  done: { icon: symbolSvg('check'), label: 'views.storyMapStatusDone' },
  'in-progress': { icon: symbolSvg('contrast'), label: 'views.storyMapStatusInProgress' },
  risk: { icon: symbolSvg('triangle-alert'), label: 'views.storyMapStatusRisk' },
};

/** Cards of story map and Kanban: .st with status classes .t-done, .t-risk …, other tags as .chip */
const CARD_CSS = `
.st { background: var(--doc-warning-bg, #fff7e0); border: 1px solid color-mix(in srgb, var(--doc-warning) 35%, var(--doc-border)); border-radius: var(--doc-radius-s);
  padding: 6px 8px; font-size: 12.5px; box-shadow: 0 1px 2px rgba(16,18,24,.06); }
.st small { display: block; color: color-mix(in srgb, var(--doc-muted) 75%, var(--doc-text)); font-size: 11.5px; margin-top: 2px; }
.st .ic { float: right; margin-left: 4px; font-size: 14px; line-height: 1; }
.st.t-done { color: var(--doc-muted); background: color-mix(in srgb, var(--doc-warning-bg) 50%, var(--doc-bg)); border-color: var(--doc-border); box-shadow: none; }
.st.t-done .ic { color: var(--doc-success); }
.st.t-risk { border-color: var(--doc-danger); } .st.t-risk .ic { color: var(--doc-danger); }
.chip { display: inline-block; font-size: 10.5px; color: var(--doc-muted); border: 1px solid var(--doc-border); border-radius: 999px; padding: 0 6px; margin: 3px 3px 0 0; }
.st.drag { cursor: grab; touch-action: none; } .st.drag.moving { cursor: grabbing; position: relative; z-index: 5; pointer-events: none; opacity: .85; }
.drop { outline: 2px dashed var(--doc-primary); outline-offset: -2px; border-radius: var(--doc-radius-s); }
`;

const STORY_CSS = BASE_CSS + `
.sm { display: grid; gap: 0 8px; font: 13px/1.35 var(--doc-font); color: var(--doc-text); min-width: min-content; }
.act { background: color-mix(in srgb, var(--doc-primary) calc(var(--doc-node-tint) + 10%), var(--doc-bg)); color: var(--doc-text);
  border: var(--doc-node-line-width) solid color-mix(in srgb, var(--doc-primary) 75%, var(--doc-text)); border-radius: var(--doc-node-radius, 8px); padding: 7px 10px; font-weight: 650; margin-bottom: 6px; }
.act small, .stp small { display: block; font-weight: 400; opacity: .8; font-size: 11.5px; }
.stp { background: color-mix(in srgb, var(--doc-primary) var(--doc-node-tint), var(--doc-bg)); border: 1px solid color-mix(in srgb, var(--doc-primary) 40%, var(--doc-border));
  border-radius: var(--doc-node-radius, 8px); padding: 6px 9px; font-weight: 600; margin-bottom: 4px; }
.rl { font-size: 11.5px; font-weight: 650; color: var(--doc-muted); padding: 10px 4px 0 0; text-transform: uppercase; letter-spacing: .03em;
  background: var(--doc-bg); box-shadow: 8px 0 var(--doc-bg); }
.rl.cut, .cell.cut { border-top: 2px dashed var(--doc-border); }
.cell { display: flex; flex-direction: column; gap: 5px; padding: 8px 0 4px; }
${CARD_CSS}${fitGrid('.sm', '.rl')}`;

/** A story or Kanban card: status look from its tags, the other tags (except `hide`) as chips, `after` at the end. */
function card(c: { name: string; desc: string; tags: string[]; line: number }, hide: string, after = ''): string {
  // a status besides the hidden tag says more (a risk in the column "in progress")
  const tag = c.tags.find((x) => x !== hide && STATUS[storyStatus(x) ?? '']) ?? c.tags.find((x) => STATUS[storyStatus(x) ?? '']);
  const status = tag ? storyStatus(tag)! : undefined;
  const extra = c.tags.filter((x) => x !== hide && !STATUS[storyStatus(x) ?? '']);
  const label = status ? dt(STATUS[status].label) : '';
  // canonical class for the built-in CSS, the written form too (documented for own CSS, e.g. German aliases)
  const cls = status ? ` t-${status}${tag!.toLowerCase() !== status ? ` t-${esc(tag!.toLowerCase())}` : ''}` : '';
  return `<div class="st${cls}" data-line="${c.line}" title="${esc([c.name, c.desc, label].filter(Boolean).join(' – '))}">`
    + (status ? `<span class="ic" aria-label="${esc(label)}">${STATUS[status].icon}</span>` : '')
    + esc(c.name) + (c.desc ? `<small>${esc(c.desc)}</small>` : '')
    + extra.map((x) => `<span class="chip">${esc(x)}</span>`).join('') + after + '</div>';
}

/**
 * Editor only: a card (`.st[data-line]`) can be dragged onto another target (`[data-drop]`) under the pointer;
 * `change` gets the current text, the card's line and the target and returns the new text.
 */
function dragCards(ctx: PluginCtx, change: (raw: string, line: number, target: HTMLElement) => string) {
  const edit = ctx.editRaw;
  if (!edit) return;
  ctx.root.querySelectorAll<HTMLElement>('.st[data-line]').forEach((el) => {
    el.classList.add('drag');
    el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      const home = el.closest<HTMLElement>('[data-drop]');
      let target: HTMLElement | null = null, moved = false;
      const move = (m: PointerEvent) => {
        if (!moved && Math.hypot(m.clientX - ev.clientX, m.clientY - ev.clientY) < 4) return;
        moved = true;
        el.classList.add('moving');
        el.style.transform = `translate(${m.clientX - ev.clientX}px, ${m.clientY - ev.clientY}px)`;
        const hit = ctx.root.elementFromPoint(m.clientX, m.clientY)?.closest<HTMLElement>('[data-drop]') ?? null;
        target?.classList.remove('drop');
        target = hit === home ? null : hit;
        target?.classList.add('drop');
      };
      const clear = () => {
        el.classList.remove('moving');
        el.style.transform = '';
        target?.classList.remove('drop');
      };
      trackPointer(ev, null, {
        move,
        end: () => { clear(); const to = target; if (to) edit((raw) => change(raw, +el.dataset.line!, to)); },
        cancel: clear,
      });
    });
  });
}

function renderStoryMap(root: ShadowRoot, raw: string, attrs: Record<string, string>) {
  const m = parseStoryMap(raw, attrs);
  const steps = m.activities.flatMap((a) => a.steps.map((s) => ({ a, s })));
  if (!m.activities.length) { root.innerHTML = `<div class="empty">${esc(t('views.storyMapEmpty'))}</div>`; return; }
  const cols = Math.max(1, steps.length);
  let col = 2;
  const acts = m.activities.map((a) => {
    const span = Math.max(1, a.steps.length);
    const html = `<div class="act" style="grid-column: ${col} / span ${span}; grid-row: 1">${esc(a.name)}${a.desc ? `<small>${esc(a.desc)}</small>` : ''}</div>`;
    col += span;
    return html;
  }).join('');
  const stepRow = steps.map(({ s }, i) => `<div class="stp" style="grid-column: ${i + 2}; grid-row: 2">${esc(s.name)}${s.desc ? `<small>${esc(s.desc)}</small>` : ''}</div>`).join('');
  const releases = m.releases.length ? m.releases : [{ key: NO_RELEASE, label: '' }];
  const bands = releases.map((r, ri) => {
    const row = ri + 3;
    const cut = ri > 0 ? ' cut' : '';
    const cells = steps.map(({ s }, i) => {
      const cards = s.stories.filter((st) => st.release === r.key).map((st) => card(st, st.release)).join('');
      return `<div class="cell${cut}" data-drop="${esc(r.key)}" data-step="${s.line}" style="grid-column: ${i + 2}; grid-row: ${row}">${cards}</div>`;
    }).join('');
    return `<div class="rl${cut}" style="grid-column: 1; grid-row: ${row}">${esc(r.label)}</div>${cells}`;
  }).join('');
  root.innerHTML = `<div class="sm" style="grid-template-columns: 92px repeat(${cols}, minmax(130px, 1fr)); --sd-w: ${92 + cols * 138}px">`
    + `<div class="rl" style="grid-column: 1; grid-row: 1 / span 2"></div>${acts}${stepRow}${bands}</div>${errBox(raw, m.errors)}`;
}

textPlugin({
  name: 'sd-story-map',
  alias: 'story-map',
  get title() { return t('views.storyMapTitle'); },
  icon: 'story-map',
  get description() { return t('views.storyMapDescription'); },
  get useWhen() { return t('views.storyMapUseWhen'); },
  get attributes() {
    return { releases: { label: t('views.storyMapAttrReleases'), type: 'text' as const, help: t('views.storyMapAttrReleasesHelp') } };
  },
  get syntax() {
    return [
      { code: t('views.storyMapSyntaxLevels'), text: t('views.storyMapSyntaxLevelsText') },
      { code: t('views.storyMapSyntaxDesc'), text: t('views.storyMapSyntaxDescText') },
      { code: t('views.storyMapSyntaxStatus'), text: t('views.storyMapSyntaxStatusText') },
      { code: t('views.storyMapSyntaxReleases'), text: t('views.storyMapSyntaxReleasesText') },
    ];
  },
  /** Example to insert: in the document language, because it ends up in the page. */
  get template() { return dt('views.storyMapTemplate'); },
  css: STORY_CSS,
  render(ctx) {
    renderStoryMap(ctx.root, ctx.raw, ctx.attrs);
    dragCards(ctx, (raw, line, to) => moveStory(raw, ctx.attrs, line, +to.dataset.step!, to.dataset.drop!));
  },
  validate: (raw, attrs) => parseStoryMap(raw, attrs).errors,
});

// ---------------------------------------------------------------------------------------------
// Kanban

const KANBAN_CSS = BASE_CSS + CARD_CSS + `
.kb { display: grid; gap: 8px; font: 13px/1.35 var(--doc-font); color: var(--doc-text); align-items: start; }
.col { background: var(--doc-surface); border-radius: var(--doc-radius, 8px); padding: 8px; display: flex; flex-direction: column; gap: 6px; min-height: 48px; }
.col h4 { margin: 0 2px 2px; font-size: 11.5px; font-weight: 650; color: var(--doc-muted); text-transform: uppercase; letter-spacing: .03em; }
.col h4 span { font-weight: 400; margin-left: 4px; }
.who { display: inline-block; font-size: 10.5px; color: var(--doc-primary-ink); background: var(--doc-primary-fill); border-radius: 999px; padding: 0 6px; margin: 3px 3px 0 0; }
`;

function renderKanban(root: ShadowRoot, raw: string, attrs: Record<string, string>) {
  const cols = parseKanban(raw, attrs);
  if (!cols.some((c) => c.cards.length) && !attrs.columns) { root.innerHTML = `<div class="empty">${esc(t('views.kanbanEmpty'))}</div>`; return; }
  const html = cols.map((c) => `<div class="col" data-drop="${esc(c.key)}">${c.label ? `<h4>${esc(c.label)}<span>${c.cards.length}</span></h4>` : ''}`
    + c.cards.map((k) => card(k, c.key, k.who.map((w) => ` <span class="who">@${esc(w)}</span>`).join(''))).join('') + '</div>').join('');
  root.innerHTML = `<div class="scroll"><div class="kb" style="grid-template-columns: repeat(${cols.length}, minmax(160px, 1fr))">${html}</div></div>`;
}

textPlugin({
  name: 'sd-kanban',
  alias: 'kanban',
  get title() { return t('views.kanbanTitle'); },
  icon: 'kanban',
  get description() { return t('views.kanbanDescription'); },
  get useWhen() { return t('views.kanbanUseWhen'); },
  get attributes() {
    return { columns: { label: t('views.kanbanAttrColumns'), type: 'text' as const, help: t('views.kanbanAttrColumnsHelp') } };
  },
  get syntax() {
    return [
      { code: t('views.kanbanSyntaxCard'), text: t('views.kanbanSyntaxCardText') },
      { code: t('views.kanbanSyntaxColumns'), text: t('views.kanbanSyntaxColumnsText') },
    ];
  },
  get template() { return dt('views.kanbanTemplate'); },
  css: KANBAN_CSS,
  render(ctx) {
    renderKanban(ctx.root, ctx.raw, ctx.attrs);
    dragCards(ctx, (raw, line, to) => moveKanbanCard(raw, ctx.attrs, line, to.dataset.drop!));
  },
});

// ---------------------------------------------------------------------------------------------
// Customer journey

const JOURNEY_CSS = BASE_CSS + `
.jr { display: grid; font: 13px/1.4 var(--doc-font); color: var(--doc-text); min-width: min-content; border-top: 1px solid var(--doc-border); }
.jr > div { padding: 8px 10px; border-bottom: 1px solid var(--doc-border); }
.rh { font-weight: 650; font-size: 12px; color: var(--doc-muted); background: var(--doc-surface); }
.ph { background: color-mix(in srgb, var(--doc-primary) calc(var(--doc-node-tint) + 10%), var(--doc-bg)); color: var(--doc-text); font-weight: 650; text-align: center; position: relative;
  clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%, 12px 50%); padding-left: 18px !important; }
.ph.first { clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 0 100%); }
.ph small { display: block; font-weight: 400; font-size: 11.5px; color: color-mix(in srgb, var(--doc-muted) 55%, var(--doc-text)); }
.c ul { margin: 0; padding-left: 16px; } .c li + li { margin-top: 3px; }
.c.bad { background: color-mix(in srgb, var(--doc-danger) 8%, var(--doc-bg)); }
.c.good { background: color-mix(in srgb, var(--doc-success) 9%, var(--doc-bg)); }
.curve { padding: 0 !important; position: relative; }
.curve > svg { display: block; width: 100%; height: 96px; overflow: visible; }
.curve > svg path { fill: none; stroke: var(--doc-primary); stroke-width: 2.5; vector-effect: non-scaling-stroke; }
.curve .area { fill: color-mix(in srgb, var(--doc-primary) 10%, transparent); stroke: none; }
.curve .mid { stroke: var(--doc-border); stroke-dasharray: 4 4; stroke-width: 1; }
.dots { position: absolute; inset: 0; pointer-events: none; }
.dot { pointer-events: auto; }
.dot { position: absolute; transform: translate(-50%, -50%); font-size: 20px; line-height: 0; background: var(--doc-bg); border-radius: 50%; }
/* mood faces in the signal colors, from bad to good */
.f0 { color: var(--doc-danger); } .f1 { color: var(--doc-warning); } .f2 { color: var(--doc-muted); } .f3, .f4 { color: var(--doc-success); }
${fitGrid('.jr', '.rh')}`;

/** Former class names of the row tones, documented for own CSS in the description file (journey.plugin.yaml). */
const TONE_CLASS = { neutral: '', good: 'gut', bad: 'schlecht' } as const; // i18n-ok

const FACES = (['angry', 'frown', 'meh', 'smile', 'laugh'] as const).map(symbolSvg);

function renderJourney(root: ShadowRoot, raw: string) {
  const j = parseJourney(raw);
  if (!j.phases.length) { root.innerHTML = `<div class="empty">${esc(t('views.journeyEmpty'))}</div>`; return; }
  const n = j.phases.length;
  const head = `<div class="rh"></div>` + j.phases.map((p, i) => `<div class="ph${i === 0 ? ' first' : ''}">${esc(p.name)}${p.desc ? `<small>${esc(p.desc)}</small>` : ''}</div>`).join('');
  const rows = j.rows.map((r) => {
    if (!r.numeric) {
      return `<div class="rh">${esc(r.name)}</div>` + j.phases.map((p) => {
        const v = p.cells.get(r.name) ?? [];
        return `<div class="c ${r.tone} ${TONE_CLASS[r.tone]}">${v.length > 1 ? `<ul>${v.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : esc(v[0] ?? '')}</div>`;
      }).join('');
    }
    // number row: curve across all phases, a face per value
    const vals = j.phases.map((p) => { const v = p.cells.get(r.name)?.[0]; return v === undefined ? null : parseNumber(v); });
    const known = vals.filter((v): v is number => v !== null);
    const lo = Math.min(...known, known.every((v) => v >= 1 && v <= 5) ? 1 : Infinity), hi = Math.max(...known, known.every((v) => v >= 1 && v <= 5) ? 5 : -Infinity);
    const yOf = (v: number) => (hi === lo ? 50 : 88 - ((v - lo) / (hi - lo)) * 76);
    const pts = vals.map((v, i) => (v === null ? null : { x: ((i + 0.5) / n) * 100, y: yOf(v), v })).filter((p): p is { x: number; y: number; v: number } => !!p);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');
    const area = pts.length ? `${d} L${pts[pts.length - 1].x},100 L${pts[0].x},100 Z` : '';
    const level = (v: number) => Math.round(hi === lo ? 2 : ((v - lo) / (hi - lo)) * 4);
    return `<div class="rh">${esc(r.name)}</div><div class="curve" style="grid-column: 2 / span ${n}">`
      + `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="${esc(r.name)}"><line class="mid" x1="0" x2="100" y1="${yOf((lo + hi) / 2)}" y2="${yOf((lo + hi) / 2)}"/>`
      + `<path class="area" d="${area}"/><path d="${d}"/></svg>`
      + `<div class="dots">${pts.map((p) => `<span class="dot f${level(p.v)}" style="left:${p.x}%; top:${p.y}%" title="${fmt(p.v)}">${FACES[level(p.v)]}</span>`).join('')}</div></div>`;
  }).join('');
  root.innerHTML = `<div class="jr" style="grid-template-columns: 110px repeat(${n}, minmax(140px, 1fr)); --sd-w: ${110 + n * 140}px">${head}${rows}</div>${errBox(raw, j.errors)}`;
}

textPlugin({
  name: 'sd-journey',
  alias: 'journey',
  get title() { return t('views.journeyTitle'); },
  icon: 'journey',
  get description() { return t('views.journeyDescription'); },
  get useWhen() { return t('views.journeyUseWhen'); },
  get syntax() {
    return [
      { code: t('views.journeySyntaxPhase'), text: t('views.journeySyntaxPhaseText') },
      { code: t('views.journeySyntaxMood'), text: t('views.journeySyntaxMoodText') },
      { code: t('views.journeySyntaxTone'), text: t('views.journeySyntaxToneText') },
      { code: t('views.journeySyntaxList'), text: t('views.journeySyntaxListText') },
    ];
  },
  get template() { return dt('views.journeyTemplate'); },
  css: JOURNEY_CSS,
  render(ctx) { renderJourney(ctx.root, ctx.raw); },
  validate: (raw) => parseJourney(raw).errors,
});

// ---------------------------------------------------------------------------------------------
// 2×2 matrix

// Areas mixed in oklab: on the dark background a colour mixed in srgb loses its chroma and turns brown; oklch would turn
// the hue towards the tinted gray.
const MATRIX_CSS = BASE_CSS + `
.mx { font-family: var(--doc-font); color: var(--doc-text); }
svg { display: block; width: 100%; height: auto; overflow: visible; }
.q { stroke: none; }
.q0 { fill: color-mix(in oklab, var(--doc-success) 20%, var(--doc-bg)); }
.q1 { fill: color-mix(in oklab, var(--doc-primary) 16%, var(--doc-bg)); }
.q2 { fill: var(--doc-surface); }
.q3 { fill: color-mix(in oklab, var(--doc-danger) 18%, var(--doc-bg)); }
.qh { fill: url(#qh); } .qh-line { stroke: color-mix(in oklab, var(--doc-danger) 45%, transparent); stroke-width: 1.5; }
/* On a dark background the light tints would be indistinguishable */
@media (prefers-color-scheme: dark) {
  .q0 { fill: color-mix(in oklab, var(--doc-success) 30%, var(--doc-bg)); }
  .q1 { fill: color-mix(in oklab, var(--doc-primary) 28%, var(--doc-bg)); }
  .q2 { fill: var(--doc-surface-2); }
  .q3 { fill: color-mix(in oklab, var(--doc-danger) 28%, var(--doc-bg)); }
}
.ql { font-size: 12px; font-weight: 650; fill: color-mix(in srgb, var(--doc-muted) 40%, var(--doc-text)); }
.ax { stroke: var(--doc-border); stroke-width: 1.5; }
.at { font-size: 12px; font-weight: 600; fill: var(--doc-text); }
.tk { font-size: 10.5px; fill: var(--doc-muted); }
.pt { stroke: var(--doc-bg); stroke-width: 2; }
.pl { font-size: 12px; fill: var(--doc-text); paint-order: stroke; stroke: var(--doc-bg); stroke-width: 3px; stroke-linejoin: round; }
.pb { fill: var(--doc-text); stroke: var(--doc-bg); stroke-width: 1.5; }
.pn { font-size: 10px; font-weight: 700; fill: var(--doc-bg); }
.lk { stroke: var(--doc-muted); stroke-width: 1; }
.lg { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 11.5px; color: var(--doc-muted); margin-top: 6px; }
.lg i { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 5px; vertical-align: -1px; }
`;

const SERIES = ['var(--doc-series-1, var(--doc-primary))', 'var(--doc-series-2, var(--doc-system))', 'var(--doc-series-3, var(--doc-success))', 'var(--doc-series-4, var(--doc-warning))'];

/** "Effort 3, Value 8 – note" of an entry, for tooltips and the list of the risk matrix. */
const matrixValues = (it: MatrixItem, attrs: Record<string, string>) =>
  `${attrs.x ?? 'x'} ${fmt(it.x)}, ${attrs.y ?? 'y'} ${fmt(it.y)}${it.note ? ` – ${it.note}` : ''}`;

type Box = { x: number; y: number; w: number; h: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * One label per point, in order: right, left, above or below the point, otherwise moved further up or down
 * until it is free (if nothing is free, where it covers the fewest). `taken` holds the points and the quadrant labels;
 * the labels stay inside `area`.
 */
export function placeLabels(points: { x: number; y: number; w: number }[], area: Box, taken: Box[]): Box[] {
  const h = 15, gap = 11;
  return points.map(({ x, y, w }) => {
    const near = [[x + gap, y - h / 2], [x - gap - w, y - h / 2], [x - w / 2, y - gap - h], [x - w / 2, y + gap]];
    const spots = [...near];
    for (let d = h + 2; d <= 8 * (h + 2); d += h + 2) for (const [bx, by] of near) spots.push([bx, by - d], [bx, by + d]);
    const boxes = spots.map(([bx, by]) => ({
      x: Math.max(area.x, Math.min(bx, area.x + area.w - w)), y: Math.max(area.y, Math.min(by, area.y + area.h - h)), w, h,
    }));
    const clashes = (b: Box) => taken.filter((t) => overlaps(b, t)).length;
    const box = boxes.reduce((best, b) => (clashes(b) < clashes(best) ? b : best));
    taken.push(box);
    return box;
  });
}

const matrixAttributes = () => ({
  x: { label: t('views.matrixAttrX'), type: 'text' as const, default: dt('views.matrixDefaultX') },
  y: { label: t('views.matrixAttrY'), type: 'text' as const, default: dt('views.matrixDefaultY') },
  quadrants: { label: t('views.matrixAttrQuadrants'), type: 'text' as const, help: t('views.matrixAttrQuadrantsHelp') },
  max: { label: t('views.matrixAttrMax'), type: 'number' as const, default: '10' },
});

function renderMatrix(root: ShadowRoot, raw: string, attrs: Record<string, string>, width: number, edit?: PluginCtx['editRaw']) {
  const m = parseMatrix(raw, attrs);
  // Drawn at the width of the column (one unit is one pixel, the text keeps its size); points on the border
  // stay inside the frame (IN)
  const W = Math.max(320, Math.round(width)), H = Math.round(Math.min(480, Math.max(300, W * 0.66)));
  const L = 56, T = 16, R = 16, B = 46, IN = 10;
  const pw = W - L - R, ph = H - T - B;
  const X = (v: number) => L + IN + (v / m.max) * (pw - 2 * IN), Y = (v: number) => T + ph - IN - (v / m.max) * (ph - 2 * IN);
  const ql = parseKeyList(attrs.quadrants).map((q) => q.label);
  // quadrant labels beside the corner points
  const qx = IN + 14;
  const quads = [[ql[0], L + qx, T + 20, false], [ql[1], L + pw - qx, T + 20, true], [ql[2], L + qx, T + ph - 10, false], [ql[3], L + pw - qx, T + ph - 10, true]] as const;
  // color per first kind (legend), without kind the first series
  const groups = [...new Set(m.items.map((i) => i.tags[0] ?? ''))];
  const color = (i: { tags: string[] }) => SERIES[Math.max(0, groups.indexOf(i.tags[0] ?? '')) % SERIES.length];
  const half = m.max / 2;
  let svg = `<svg viewBox="0 0 ${W} ${H}" style="min-width: min(${W}px, var(--sd-static-min, 0px))" role="img" aria-label="${esc(dt('views.matrixAria', { x: attrs.x ?? 'x', y: attrs.y ?? 'y' }))}">`
    + `<rect class="q q0" x="${L}" y="${T}" width="${pw / 2}" height="${ph / 2}"/><rect class="q q1" x="${L + pw / 2}" y="${T}" width="${pw / 2}" height="${ph / 2}"/>`
    + `<rect class="q q2" x="${L}" y="${T + ph / 2}" width="${pw / 2}" height="${ph / 2}"/><rect class="q q3" x="${L + pw / 2}" y="${T + ph / 2}" width="${pw / 2}" height="${ph / 2}"/>`
    // the unfavourable quadrant also hatched, like a high risk: told apart without its colour (colour vision deficiency)
    + `<defs><pattern id="qh" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line class="qh-line" x1="0" y1="0" x2="0" y2="8"/></pattern></defs>`
    + `<rect class="q qh" x="${L + pw / 2}" y="${T + ph / 2}" width="${pw / 2}" height="${ph / 2}"/>`
    + quads.map(([s, x, y, end]) => `<text class="ql" x="${x}" y="${y}"${end ? ' text-anchor="end"' : ''}>${esc(s ?? '')}</text>`).join('')
    + `<line class="ax" x1="${L}" y1="${T + ph}" x2="${L + pw}" y2="${T + ph}"/><line class="ax" x1="${L}" y1="${T}" x2="${L}" y2="${T + ph}"/>`
    + `<line class="ax" x1="${X(half)}" y1="${T}" x2="${X(half)}" y2="${T + ph}" stroke-dasharray="4 4"/><line class="ax" x1="${L}" y1="${Y(half)}" x2="${L + pw}" y2="${Y(half)}" stroke-dasharray="4 4"/>`
    + `<text class="tk" x="${X(0)}" y="${T + ph + 16}" text-anchor="middle">0</text><text class="tk" x="${X(m.max)}" y="${T + ph + 16}" text-anchor="middle">${fmt(m.max)}</text>`
    + `<text class="tk" x="${L - 8}" y="${Y(0) + 4}" text-anchor="end">0</text><text class="tk" x="${L - 8}" y="${Y(m.max) + 4}" text-anchor="end">${fmt(m.max)}</text>`
    + `<text class="at" x="${L + pw / 2}" y="${H - 8}" text-anchor="middle">${esc(attrs.x ?? 'x')} →</text>`
    + `<text class="at" transform="translate(16 ${T + ph / 2}) rotate(-90)" text-anchor="middle">${esc(attrs.y ?? 'y')} →</text>`;
  // Entries at the same place share one point with a badge for their number and one label
  const spots = new Map<string, typeof m.items>();
  for (const it of m.items) { const k = `${it.x};${it.y}`; spots.set(k, [...(spots.get(k) ?? []), it]); }
  const pts = [...spots.values()].map((its) => ({ its, x: X(its[0].x), y: Y(its[0].y), name: its.map((i) => i.name).join(', ') }));
  const taken = [
    ...quads.filter(([s]) => s).map(([s, x, y, end]) => { const w = textWidth(s!, 12, 650); return { x: end ? x - w : x, y: y - 12, w, h: 15 }; }),
    ...pts.map((p) => (p.its.length > 1 ? { x: p.x - 9, y: p.y - 15, w: 24, h: 24 } : { x: p.x - 9, y: p.y - 9, w: 18, h: 18 })),
  ];
  const boxes = placeLabels(pts.map((p) => ({ x: p.x, y: p.y, w: textWidth(p.name, 12) })), { x: L + 2, y: T + 2, w: pw - 4, h: ph - 4 }, taken);
  pts.forEach((p, i) => {
    const b = boxes[i], n = p.its.length;
    // a label moved away from its point gets a thin line to the nearest point of its box
    const nx = Math.max(b.x, Math.min(p.x, b.x + b.w)), ny = Math.max(b.y, Math.min(p.y, b.y + b.h));
    svg += `<g data-line="${p.its[0].line}"><title>${esc(p.its.map((it) => `${it.name}: ${matrixValues(it, attrs)}`).join('\n'))}</title>`
      + (Math.hypot(nx - p.x, ny - p.y) > 12 ? `<line class="lk" x1="${p.x}" y1="${p.y}" x2="${nx}" y2="${ny}"/>` : '')
      + `<circle class="pt" cx="${p.x}" cy="${p.y}" r="7" fill="${color(p.its[0])}"/>`
      + (n > 1 ? `<circle class="pb" cx="${p.x + 7}" cy="${p.y - 7}" r="7"/><text class="pn" x="${p.x + 7}" y="${p.y - 3.5}" text-anchor="middle">${n}</text>` : '')
      // measured in a stand-in font: a label left of its point is anchored at the point side
      + (b.x + b.w <= p.x ? `<text class="pl" x="${b.x + b.w}" y="${b.y + 11.5}" text-anchor="end">` : `<text class="pl" x="${b.x}" y="${b.y + 11.5}">`)
      + `${esc(p.name)}</text></g>`;
  });
  svg += '</svg>';
  const legend = groups.length > 1 ? `<div class="lg">${groups.map((g, i) => `<span><i style="background:${SERIES[i % SERIES.length]}"></i>${esc(g || dt('views.matrixNoKind'))}</span>`).join('')}</div>` : '';
  root.innerHTML = `<div class="mx">${m.items.length ? '' : `<div class="empty">${esc(t('views.matrixEmpty'))}</div>`}${svg}${legend}</div>${errBox(raw, m.errors)}`;
  if (!edit) return;
  // Editor: dragging a point changes the two numbers of its (first) line, rounded to a step that gives 10 to 100 steps
  // across the axis; the label shows the values meanwhile
  const step = 10 ** Math.round(Math.log10(m.max / 20));
  const value = (v: number, d: number, len: number) => Math.max(0, Math.min(m.max, Math.round((v + (d / (len - 2 * IN)) * m.max) / step) * step));
  root.querySelectorAll<SVGGElement>('g[data-line]').forEach((g) => {
    const it = m.items.find((i) => i.line === +g.dataset.line!)!;
    const label = g.querySelector('.pl')!;
    g.style.cursor = 'grab';
    g.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      const k = W / root.querySelector('svg')!.getBoundingClientRect().width;
      let x = it.x, y = it.y;
      const text = label.textContent;
      const move = (e: PointerEvent) => {
        x = value(it.x, (e.clientX - ev.clientX) * k, pw);
        y = value(it.y, (ev.clientY - e.clientY) * k, ph);
        g.setAttribute('transform', `translate(${X(x) - X(it.x)} ${Y(y) - Y(it.y)})`);
        label.textContent = `${it.name} (${fmt(x)}; ${fmt(y)})`;
      };
      trackPointer(ev, null, {
        move,
        end: () => { if (x !== it.x || y !== it.y) edit((r) => setMatrixValues(r, it.line, x, y)); },
        // Cancelled: the point and its label go back
        cancel: () => { g.removeAttribute('transform'); label.textContent = text; },
      });
    });
  });
}

textPlugin({
  name: 'sd-matrix',
  alias: 'matrix',
  get title() { return t('views.matrixTitle'); },
  icon: 'matrix',
  get description() { return t('views.matrixDescription'); },
  get useWhen() { return t('views.matrixUseWhen'); },
  get attributes() { return matrixAttributes(); },
  get syntax() {
    return [
      { code: t('views.matrixSyntaxItem'), text: t('views.matrixSyntaxItemText') },
      { code: t('views.matrixSyntaxNote'), text: t('views.matrixSyntaxNoteText') },
      { code: t('views.matrixSyntaxKind'), text: t('views.matrixSyntaxKindText') },
      { code: t('views.matrixSyntaxAxes'), text: t('views.matrixSyntaxAxesText') },
    ];
  },
  get template() { return dt('views.matrixTemplate'); },
  css: MATRIX_CSS,
  // Redrawn when the column width changes, like the timeline (the built page stretches the drawing instead)
  render(ctx) {
    const el = ctx.el as HTMLElement & { __mxRO?: ResizeObserver; __mxW?: number };
    const draw = () => renderMatrix(ctx.root, ctx.raw, ctx.attrs, el.__mxW = el.clientWidth || el.parentElement?.clientWidth || 640, ctx.editRaw);
    draw();
    el.__mxRO?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      el.__mxRO = new ResizeObserver(() => { if (Math.abs(el.clientWidth - (el.__mxW ?? 0)) > 16) draw(); });
      el.__mxRO.observe(el);
    }
  },
  validate: (raw, attrs) => parseMatrix(raw, attrs).errors,
});

// ---------------------------------------------------------------------------------------------
// Risk matrix: likelihood (x) and impact (y) in five levels each, the cells tinted by their product

// Cells drawn like the nodes of a graph: tinted area, border in the colour of the level. Mixed in oklab, like the 2×2
// matrix: the levels stay green, yellow and red on the dark background.
const RISK_CSS = BASE_CSS + `
.rg { display: grid; grid-template-columns: auto auto repeat(5, minmax(0, 1fr)); gap: 3px; font: 12px/1.3 var(--doc-font); color: var(--doc-text); }
.yt { grid-row: 1 / span 5; writing-mode: vertical-rl; transform: rotate(180deg); text-align: center; font-weight: 600; }
.xt { grid-column: 3 / span 5; text-align: center; font-weight: 600; }
.tk { font-size: 10.5px; color: var(--doc-muted); text-align: center; align-self: center; padding: 0 4px; }
.c { min-height: 48px; border-radius: var(--doc-radius-s); padding: 5px; display: flex; flex-wrap: wrap; align-content: flex-start; gap: 3px; }
.lo { --lv: var(--doc-success); --lt: 16%; } .mid { --lv: var(--doc-warning); --lt: 32%; } .hi { --lv: var(--doc-danger); --lt: 46%; }
:is(.lo, .mid, .hi) { --hatch: color-mix(in oklab, var(--lv) 45%, transparent); background-color: color-mix(in oklab, var(--lv) var(--lt), var(--doc-bg));
  border: 1px solid color-mix(in oklab, var(--lv) 65%, var(--doc-bg)); box-sizing: border-box; }
.mid { background-image: repeating-linear-gradient(135deg, var(--hatch) 0 1.5px, transparent 1.5px 9px); }
.hi { background-image: repeating-linear-gradient(135deg, var(--hatch) 0 1.5px, transparent 1.5px 9px), repeating-linear-gradient(45deg, var(--hatch) 0 1.5px, transparent 1.5px 9px); }
@media (prefers-color-scheme: dark) {
  .lo { --lt: 20%; } .mid { --lt: 36%; } .hi { --lt: 52%; }
}
.lg { display: flex; gap: 16px; margin: 8px 0 0 26px; font: 12px/1.3 var(--doc-font); color: var(--doc-muted); }
.lg > span { display: inline-flex; align-items: center; gap: 6px; }
.lg .c { min-height: 0; width: 22px; height: 14px; padding: 0; border-radius: 4px; }
.n { min-width: 20px; height: 20px; padding: 0 5px; box-sizing: border-box; border-radius: 999px; background: var(--doc-bg); font-size: 11px; font-weight: 700; line-height: 20px; text-align: center; }
.rl { margin: 10px 0 0; padding-left: 26px; font: 13px/1.45 var(--doc-font); color: var(--doc-text); }
.rl .v { color: color-mix(in srgb, var(--doc-muted) 75%, var(--doc-text)); }
`;

/** Level 1–5 of a value from 0 to max, rounded (with max="5" the nearest whole number, with 10 two points per level). */
export const riskLevel = (v: number, max: number) => Math.min(5, Math.max(1, Math.round((v * 5) / max)));
/** More numbers than this do not fit into a cell at narrow widths: the rest is counted. */
const CELL_MAX = 6;

function renderRiskMatrix(root: ShadowRoot, raw: string, attrs: Record<string, string>) {
  const m = parseMatrix(raw, attrs);
  const cells = new Map<string, number[]>();
  m.items.forEach((it, i) => { const k = `${riskLevel(it.x, m.max)};${riskLevel(it.y, m.max)}`; cells.set(k, [...(cells.get(k) ?? []), i]); });
  const levels = [1, 2, 3, 4, 5];
  const rows = [...levels].reverse().map((y) => `<div class="tk">${y}</div>` + levels.map((x) => {
    const its = cells.get(`${x};${y}`) ?? [];
    const shown = its.length > CELL_MAX ? its.slice(0, CELL_MAX - 1) : its;
    const tip = its.map((i) => `${i + 1}. ${m.items[i].name}`).join('\n');
    const level = x * y <= 4 ? 'lo' : x * y <= 9 ? 'mid' : 'hi';
    const title = [dt(`views.riskLevel_${level}`), tip].filter(Boolean).join('\n');
    return `<div class="c ${level}" title="${esc(title)}">`
      + shown.map((i) => `<span class="n">${i + 1}</span>`).join('')
      + (shown.length < its.length ? `<span class="n">+${its.length - shown.length}</span>` : '') + '</div>';
  }).join('')).join('');
  const grid = `<div class="rg" role="img" aria-label="${esc(dt('views.matrixAria', { x: attrs.x ?? 'x', y: attrs.y ?? 'y' }))}">`
    + `<div class="yt">${esc(attrs.y ?? 'y')} →</div>${rows}<div></div><div></div>${levels.map((x) => `<div class="tk">${x}</div>`).join('')}`
    + `<div class="xt">${esc(attrs.x ?? 'x')} →</div></div>`;
  // the levels told apart by lightness and hatching too, not only by colour (colour vision deficiency)
  const legend = `<div class="lg">${(['lo', 'mid', 'hi'] as const).map((l) => `<span><i class="c ${l}"></i>${esc(dt(`views.riskLevel_${l}`))}</span>`).join('')}</div>`;
  const list = m.items.length
    ? `<ol class="rl">${m.items.map((it) => `<li>${esc(it.name)}: <span class="v">${esc(matrixValues(it, attrs))}</span></li>`).join('')}</ol>`
    : `<div class="empty">${esc(t('views.matrixEmpty'))}</div>`;
  root.innerHTML = grid + legend + list + errBox(raw, m.errors);
}

textPlugin({
  name: 'sd-risk-matrix',
  alias: 'risk-matrix',
  get title() { return t('views.riskMatrixTitle'); },
  icon: 'risk-matrix',
  get description() { return t('views.riskMatrixDescription'); },
  get useWhen() { return t('views.matrixUseWhen'); },
  // the attributes of the matrix: risk matrices written for it (with quadrants) stay valid
  get attributes() { return matrixAttributes(); },
  get syntax() {
    return [
      { code: t('views.matrixSyntaxItem'), text: t('views.matrixSyntaxItemText') },
      { code: t('views.matrixSyntaxNote'), text: t('views.riskMatrixSyntaxNoteText') },
      { code: t('views.riskMatrixSyntaxAxes'), text: t('views.riskMatrixSyntaxAxesText') },
    ];
  },
  get template() { return dt('views.riskMatrixTemplate'); },
  css: RISK_CSS,
  render(ctx) { renderRiskMatrix(ctx.root, ctx.raw, ctx.attrs); },
  validate: (raw, attrs) => parseMatrix(raw, attrs).errors,
});

// ---------------------------------------------------------------------------------------------
// Decision table

const DECISION_CSS = BASE_CSS + `
table { border-collapse: separate; border-spacing: 0; font: 13px/1.4 var(--doc-font); color: var(--doc-text); min-width: 100%; }
th, td { padding: 6px 10px; border-bottom: 1px solid var(--doc-border); text-align: left; vertical-align: top; }
th { font-size: 12px; font-weight: 650; background: var(--doc-surface); }
th.out { background: color-mix(in srgb, var(--doc-primary) 12%, var(--doc-bg)); }
th.out::before { content: '→ '; color: var(--doc-primary); }
td.out { background: color-mix(in srgb, var(--doc-primary) 4%, var(--doc-bg)); font-weight: 550; }
th.sep, td.sep { border-left: 2px solid color-mix(in srgb, var(--doc-primary) 40%, var(--doc-border)); }
td.no, th.no { color: var(--doc-muted); font-size: 11.5px; width: 1%; white-space: nowrap; }
td.any { color: var(--doc-muted); }
td.num { font-variant-numeric: tabular-nums; }
tr.hit td { background: color-mix(in srgb, var(--doc-warning) 12%, var(--doc-bg)); }
.fx { margin-top: 10px; font: 12.5px/1.45 var(--doc-font); display: grid; gap: 4px; }
.fx div { padding: 6px 10px; border-radius: var(--doc-radius-s); background: var(--doc-warning-bg, #fff7e0); border-left: 3px solid var(--doc-warning); }
.fx .conflict { background: color-mix(in srgb, var(--doc-danger) 9%, var(--doc-bg)); border-left-color: var(--doc-danger); }
.fx .ok { background: color-mix(in srgb, var(--doc-success) 9%, var(--doc-bg)); border-left-color: var(--doc-success); color: color-mix(in srgb, var(--doc-muted) 60%, var(--doc-text)); }
.pol { font-size: 11.5px; color: var(--doc-muted); margin-top: 6px; }
.scroll + button { margin-top: 6px; }
` + TABLE_EDIT_CSS;

const FINDING_ICON = { conflict: '✕', duplicate: '≡', gap: '○' } as const;
/** Former class names of the findings, documented for own CSS in the description file (decisions.plugin.yaml). */
const FINDING_CLASS: Record<DecisionTable['findings'][number]['kind'], string> = { conflict: 'konflikt', duplicate: 'doppelt', gap: 'luecke' }; // i18n-ok

function renderDecisions(root: ShadowRoot, raw: string, attrs: Record<string, string>, edit?: PluginCtx['editRaw']) {
  const tbl = parseDecisions(raw, attrs);
  if (!tbl.inputs.length && !tbl.outputs.length) { root.innerHTML = errBox(raw, tbl.errors); return; }
  const flagged = new Set(tbl.findings.flatMap((f) => f.rules));
  const ni = tbl.inputs.length;
  // Editor: editable cells and header names, buttons to add a column behind one or remove it and to add or remove rules
  const col = (i: number) => (edit ? ` data-col="${i}"` : '');
  const btn = (act: string, label: string, title: MessageKey, i = -1) => (edit ? `<button data-act="${act}" data-c="${i}" title="${esc(t(title))}">${label}</button>` : '');
  const th = (h: string, i: number) => (edit ? `<span${col(i)}>${esc(h)}</span> ${btn('addCol', '+', 'views.tableAddColumn', i)}${btn('removeCol', '−', 'views.tableRemoveColumn', i)}` : esc(h));
  const head = `<tr data-line="${tbl.headLine}"><th class="no">#</th>${tbl.inputs.map((h, i) => `<th>${th(h, i)}</th>`).join('')}${tbl.outputs.map((h, i) => `<th class="out${i === 0 ? ' sep' : ''}">${th(h, ni + i)}</th>`).join('')}</tr>`;
  const body = tbl.rules.map((r) => `<tr class="${flagged.has(r.no) ? 'hit' : ''}" data-line="${r.line}"><td class="no">${r.no}${btn('removeRow', '−', 'views.tableRemoveRow')}</td>`
    + r.cells.map((c, i) => {
      const isOut = i >= ni;
      const any = !isOut && r.conds[i].kind === 'any';
      const cls = [isOut ? 'out' : '', isOut && i === ni ? 'sep' : '', any ? 'any' : '', !isOut && tbl.numeric[i] ? 'num' : ''].filter(Boolean).join(' ');
      return `<td class="${cls}"${col(i)}>${any ? '–' : esc(c)}</td>`;
    }).join('') + '</tr>').join('');
  const findings = tbl.findings.length
    ? tbl.findings.map((f) => `<div class="${f.kind} ${FINDING_CLASS[f.kind]}">${FINDING_ICON[f.kind]} ${esc(f.message)}</div>`).join('')
    : (tbl.errors.length || !tbl.rules.length ? '' : `<div class="ok">✓ ${esc(t('views.decisionsOk'))}</div>`);
  root.innerHTML = `<div class="scroll"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>`
    + (edit ? `<button data-act="addRow">+ ${esc(t('views.tableAddRow'))}</button>` : '')
    + `<div class="pol">${esc(dt(tbl.policy === 'first' ? 'views.decisionsPolicyFirst' : 'views.decisionsPolicyUnique'))}</div>`
    + (findings ? `<div class="fx">${findings}</div>` : '') + errBox(raw, tbl.errors);
  if (!edit) return;
  // the text changes as in a Markdown table (core/mdTable); a result column in the header keeps its "→"
  const name = (col: number, text: string) => (col >= ni ? `→ ${text}` : text);
  editTable(root, edit, (r, line, col, text) => editDecisions(r, (tb) => setCell(tb, line - tbl.headLine, col, line === tbl.headLine ? name(col, text) : text)), {
    addCol: (r, b) => {
      const at = +b.dataset.c! + 1;
      return editDecisions(r, (tb) => insertColumn(tb, at), (tb) => setCell(tb, 0, at, name(at - 1, dt('views.tableNewColumn'))));
    },
    removeCol: (r, b) => editDecisions(r, (tb) => deleteColumn(tb, +b.dataset.c!)),
    addRow: (r) => editDecisions(r, (tb) => insertRow(tb, tb.split('\n').length)),
    removeRow: (r, b) => removeLine(r, +b.closest<HTMLElement>('[data-line]')!.dataset.line!),
  });
}

textPlugin({
  name: 'sd-decisions',
  alias: 'decisions',
  get title() { return t('views.decisionsTitle'); },
  icon: 'decisions',
  get description() { return t('views.decisionsDescription'); },
  get useWhen() { return t('views.decisionsUseWhen'); },
  get attributes() {
    return {
      policy: { label: t('views.decisionsAttrPolicy'), type: 'enum' as const, values: ['unique', 'first'], default: 'unique', help: t('views.decisionsAttrPolicyHelp') },
    };
  },
  get syntax() {
    return [
      { code: t('views.decisionsSyntaxHead'), text: t('views.decisionsSyntaxHeadText') },
      { code: t('views.decisionsSyntaxRule'), text: t('views.decisionsSyntaxRuleText') },
      { code: '-', text: t('views.decisionsSyntaxAnyText') },
      { code: '< 50 · >= 50 · 50..100', text: t('views.decisionsSyntaxNumbersText') },
      { code: t('views.decisionsSyntaxList'), text: t('views.decisionsSyntaxListText') },
      { code: 'policy="first"', text: t('views.decisionsSyntaxPolicyText') },
    ];
  },
  get template() { return dt('views.decisionsTemplate'); },
  css: DECISION_CSS,
  render(ctx) { renderDecisions(ctx.root, ctx.raw, ctx.attrs, ctx.editRaw); },
  validate: (raw, attrs) => parseDecisions(raw, attrs).errors,
});
