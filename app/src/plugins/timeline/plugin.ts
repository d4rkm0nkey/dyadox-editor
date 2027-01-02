// Timeline (roadmap, release plan, project plan): items as bars over months, milestones,
// lanes as bands. Available through a description with "extends: timeline" in components/.
// The Gantt chart ("extends: gantt") is the same with one row per item, and its axis goes down to weeks and days.
// It is edited in the timeline editor (TimelineEditor.vue): dragging changes exactly one line.
import { registerPlugin, type PluginDef } from '../../core/registry';
import { t, translate, type MessageKey, type Params } from '../../core/i18n';
import { docLang } from '../../core/i18n/docLang';
import { spellKeyword } from '../../core/i18n/keywords';
import { BAR_H } from './look';
import { parseTimeline, defaultBaseYear } from './model';

/** Example to insert: in the document language, because it ends up in the page. */
const dt = (key: MessageKey, params?: Params) => translate(docLang(), key, params);

export const TIMELINE_CSS = `
:host { display: block; }
.tl { position: relative; font-family: var(--doc-font); color: var(--doc-text); font-size: 12.5px; user-select: none; }
.head { display: grid; grid-template-columns: var(--tl-label) 1fr; border-bottom: 1px solid var(--doc-border); }
.scale { position: relative; height: 40px; }
.yrs, .mos { position: absolute; left: 0; right: 0; height: 20px; }
.yrs { top: 0; } .mos { top: 20px; }
.yr { position: absolute; top: 0; height: 20px; font-weight: 700; padding-left: 4px; box-sizing: border-box; border-left: 1px solid var(--doc-border); color: var(--doc-text); }
.mo { position: absolute; top: 0; height: 20px; text-align: center; color: var(--doc-muted); font-size: 11.5px; line-height: 20px; overflow: hidden; }
.mo.w { text-align: left; padding-left: 4px; box-sizing: border-box; }
.lanes { position: relative; }
.lane { display: grid; grid-template-columns: var(--tl-label) 1fr; border-bottom: 1px solid var(--doc-border); --lane: var(--doc-primary); }
.lane.s1 { --lane: var(--doc-series-1, var(--doc-primary)); }
.lane.s2 { --lane: var(--doc-series-2, var(--doc-system)); }
.lane.s3 { --lane: var(--doc-series-3, var(--doc-success)); }
.lane.s4 { --lane: var(--doc-series-4, var(--doc-warning)); }
.lane.lane-all:not(.s1) { --lane: var(--doc-text); }
.ln { padding: 10px 10px 8px 2px; font-weight: 650; display: flex; gap: 8px; align-items: flex-start; min-width: 0; }
.lane .ln::before { content: ''; flex: none; width: 4px; align-self: stretch; border-radius: 2px; background: var(--lane); }
.lane-all .ln::before { display: none; }
.ln span { overflow-wrap: anywhere; }
.track { position: relative; z-index: 1; }
.over { position: absolute; top: 0; bottom: 0; left: var(--tl-label); right: 0; pointer-events: none; }
.grid { position: absolute; inset: 0; }
.gl { position: absolute; top: 0; bottom: 0; border-left: 1px solid color-mix(in srgb, var(--doc-border) 55%, transparent); }
.gl.ql { border-left-color: var(--doc-border); }
.grid .we { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--doc-text) 5%, transparent); }
.gl.yl { border-left: 1.5px solid var(--doc-muted); }
.vl { position: absolute; top: 0; bottom: 0; border-left: 1.5px dashed var(--doc-text); opacity: .45; }
.deps { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.dep :is(line, path) { stroke: var(--doc-muted); stroke-width: 1.5; stroke-linecap: square; fill: none; }
.dep.late line { stroke: var(--doc-danger); pointer-events: stroke; }
.sd-mk-head { fill: var(--doc-muted); } .sd-mk-late { fill: var(--doc-danger); }
.today { position: absolute; top: -40px; bottom: 0; border-left: 2px solid color-mix(in srgb, var(--doc-danger) 80%, transparent); z-index: 0; }
.today span { position: absolute; white-space: nowrap; font-size: 10.5px; line-height: 16px; font-weight: 700; color: var(--doc-danger); background: var(--doc-bg); padding: 0 3px; border-radius: 3px; }

.bar { position: absolute; height: ${BAR_H}px; box-sizing: border-box; border-radius: var(--doc-radius-s); padding: 0 8px; display: flex; align-items: center;
  background: var(--lane); color: var(--bar-text, #fff); border: 1.5px solid color-mix(in srgb, var(--lane) 70%, #000); overflow: hidden; }
.bar .lbl, .lbl.out { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; line-height: ${BAR_H}px; }
.lbl.out { position: absolute; height: ${BAR_H}px; color: var(--doc-text); }
.ic { display: inline-block; margin-right: 5px; font-weight: 800; }
/* Status (canonical classes, see tagClasses) */
.bar.t-planned, .bar.t-idea, .bar.t-open { background: color-mix(in srgb, var(--lane) 14%, var(--doc-bg)); color: var(--doc-text); border-style: dashed; border-color: var(--lane); }
.bar.t-done { background: color-mix(in srgb, var(--lane) 45%, var(--doc-bg)); border-color: transparent; color: var(--doc-text); }
.bar.t-risk, .bar.t-critical, .bar.t-blocked { box-shadow: 0 0 0 2px var(--doc-danger); }
/* On full bars the red frame shows the risk; the icon itself stays readable in the text color */
.lbl.out.t-risk .ic, .lbl.out.t-critical .ic, .lbl.out.t-blocked .ic,
.bar.t-planned.t-risk .ic, .bar.t-done.t-risk .ic { color: var(--doc-danger); }
.lbl.out.t-done .ic { color: var(--doc-success); }

.ms { position: absolute; height: ${BAR_H}px; display: flex; align-items: center; }
.dia { position: absolute; left: -8px; width: 14px; height: 14px; transform: rotate(45deg); background: var(--lane); border: 1.5px solid var(--doc-bg); box-shadow: 0 0 0 1px var(--lane); }
.ms.t-done .dia { background: var(--doc-bg); }
.ms .lbl { position: absolute; left: 20px; white-space: nowrap; font-weight: 650; line-height: ${BAR_H}px;
  -webkit-text-stroke: 4px var(--doc-bg); paint-order: stroke fill; }
.ms .lbl.left { left: auto; right: 20px; }

.editable .bar, .editable .ms { cursor: grab; }
.editable .hd { position: absolute; top: 0; bottom: 0; width: 7px; cursor: ew-resize; }
.editable .hd.l { left: 0; } .editable .hd.r { right: 0; }
.editable .track { cursor: copy; }
/* A finger drags entries and their ends instead of scrolling; the ends are wide enough for it */
.editable :is(.bar, .ms, .hd) { touch-action: none; }
@media (pointer: coarse) { .editable .hd { width: 16px; } }
.sel.bar, .sel .dia { outline: 2.5px solid var(--doc-text); outline-offset: 2px; }
.dragging, .dragging * { cursor: grabbing !important; }
.drag-info { position: absolute; z-index: 40; pointer-events: none; background: var(--doc-text); color: var(--doc-bg); border-radius: var(--doc-radius-s);
  padding: 5px 9px; font-size: 12px; line-height: 1.35; white-space: nowrap; box-shadow: 0 4px 14px rgba(0,0,0,.2); }
.drag-info b { display: block; font-weight: 650; } .drag-info span { opacity: .75; font-size: 11px; }
.dragging .sd-tip { display: none; }
.lane.drop { background: color-mix(in srgb, var(--doc-primary) 7%, transparent); }

.empty, .sd-err { padding: 10px 2px; color: var(--doc-muted); }
.sd-err { color: var(--doc-danger); font: 12px var(--doc-font-mono); }
.sd-tip { position: absolute; z-index: 30; pointer-events: none; background: var(--doc-text); color: var(--doc-bg);
  font: 12px/1.45 var(--doc-font); padding: 7px 10px; border-radius: var(--doc-radius-s); max-width: 320px; box-shadow: 0 4px 14px rgba(0,0,0,.2); }
.sd-tip b { font-weight: 650; }
.sd-tip .tt-when { opacity: .8; }
.sd-tip .tt-tags span { display: inline-block; margin: 3px 4px 0 0; padding: 0 6px; border-radius: 999px; border: 1px solid currentColor; font-size: 11px; opacity: .85; }
.sd-tip ul { margin: 4px 0 0; padding-left: 16px; }
@media print { .today, .sd-tip { display: none; } }
`;

const timelineType = (gantt: boolean): PluginDef => ({
  name: 'sd-timeline',
  alias: 'timeline',
  get title() { return t('views.timelineTitle'); },
  icon: 'timeline',
  get description() { return t('views.timelineDescription'); },
  get useWhen() { return t('views.timelineUseWhen'); },
  get syntax() {
    return [
      { code: t('views.timelineSyntaxLane'), text: t('views.timelineSyntaxLaneText') },
      { code: t('views.timelineSyntaxBar'), text: t('views.timelineSyntaxBarText') },
      { code: t('views.timelineSyntaxStatus'), text: t('views.timelineSyntaxStatusText') },
      { code: t('views.timelineSyntaxDetail'), text: t('views.timelineSyntaxDetailText') },
      { code: t('views.timelineSyntaxMilestone'), text: t('views.timelineSyntaxMilestoneText') },
      { code: t('views.timelineSyntaxDependency'), text: t('views.timelineSyntaxDependencyText') },
      { code: 'year="2026"', text: t('views.timelineSyntaxYearText') },
      { code: 'from="2026-01" to="2027-06"', text: t('views.timelineSyntaxFromToText') },
      { code: t('views.timelineSyntaxToday'), text: t('views.timelineSyntaxTodayText') },
      { code: 'scale="quarter"', text: t('views.timelineSyntaxScaleText') },
    ];
  },
  editor: 'timeline',
  textContent: true,
  validate: (raw, attrs) => {
    const m = parseTimeline(raw, defaultBaseYear(attrs));
    return [...m.errors.map((e) => ({ line: e.line, message: e.text })), ...m.warnings.map((w) => ({ line: w.line, message: w.text, severity: 'warning' as const }))];
  },
  get attributes() {
    return {
      year: { label: t('views.timelineAttrYear'), type: 'number' as const, help: t('views.timelineAttrYearHelp') },
      from: { label: t('views.timelineAttrFrom'), type: 'text' as const, help: t('views.timelineAttrFromHelp') },
      to: { label: t('views.timelineAttrTo'), type: 'text' as const, help: t('views.timelineAttrToHelp') },
      today: { label: t('views.timelineAttrToday'), type: 'text' as const, help: t('views.timelineAttrTodayHelp') },
      scale: { label: t('views.timelineAttrScale'), type: 'enum' as const, values: ['day', 'week', 'month', 'quarter', 'year'].map((v) => spellKeyword('timelineScale', v, docLang())), help: t('views.timelineAttrScaleHelp') },
    };
  },
  get template() { return dt('views.timelineTemplate'); },
  css: TIMELINE_CSS,
  async render(ctx) {
    const { renderTimeline } = await import('./timeline');
    const el = ctx.el as HTMLElement & { __tlRO?: ResizeObserver; __tlW?: number };
    const draw = () => {
      const w = el.clientWidth || el.parentElement?.clientWidth || 860;
      el.__tlW = w;
      renderTimeline(ctx.root, ctx.raw, ctx.attrs, { width: w, gantt });
    };
    draw();
    el.__tlRO?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      el.__tlRO = new ResizeObserver(() => { if (Math.abs((el.clientWidth || 0) - (el.__tlW ?? 0)) > 16) draw(); });
      el.__tlRO.observe(el);
    }
  },
});

registerPlugin(timelineType(false));
const gantt = timelineType(true);
registerPlugin(Object.defineProperties(gantt, Object.getOwnPropertyDescriptors({
  name: 'sd-gantt',
  alias: 'gantt',
  behavior: 'gantt',
  get title() { return t('views.ganttTitle'); },
  icon: 'gantt',
  get description() { return t('views.ganttDescription'); },
  get useWhen() { return t('views.ganttUseWhen'); },
  get syntax() {
    return [
      { code: t('views.timelineSyntaxLane'), text: t('views.timelineSyntaxLaneText') },
      { code: t('views.ganttSyntaxTask'), text: t('views.ganttSyntaxTaskText') },
      { code: t('views.ganttSyntaxStatus'), text: t('views.timelineSyntaxStatusText') },
      { code: t('views.timelineSyntaxDetail'), text: t('views.timelineSyntaxDetailText') },
      { code: t('views.ganttSyntaxMilestone'), text: t('views.timelineSyntaxMilestoneText') },
      { code: t('views.ganttSyntaxDependency'), text: t('views.timelineSyntaxDependencyText') },
      { code: 'year="2027"', text: t('views.timelineSyntaxYearText') },
      { code: 'from="2027-03-01" to="2027-04-30"', text: t('views.timelineSyntaxFromToText') },
      { code: t('views.timelineSyntaxToday'), text: t('views.timelineSyntaxTodayText') },
      { code: 'scale="week"', text: t('views.timelineSyntaxScaleText') },
    ];
  },
  get template() { return dt('views.ganttTemplate'); },
})));
