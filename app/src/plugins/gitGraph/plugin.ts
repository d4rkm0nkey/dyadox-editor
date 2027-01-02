// Git graph: branches, commits, merges and cherry-picks, to explain a branching strategy or what happened in a repo.
// Available through a description with "extends: git-graph" in components/. Shorthand: model.ts, drawing: gitGraph.ts.
import { registerPlugin, type PluginDef } from '../../core/registry';
import { t, translate, type MessageKey, type Params } from '../../core/i18n';
import { docLang } from '../../core/i18n/docLang';
import { fitToColumn } from '../graph/css';
import { SPOTLIGHT_CSS } from '../spotlight';
import { laneColor, TEXT, TAG } from './look';
import { parseGitGraph } from './model';

/** Example to insert: in the document language, because it ends up in the page. */
const dt = (key: MessageKey, params?: Params) => translate(docLang(), key, params);

const CSS = `
:host { display: block; }
.gg { position: relative; width: fit-content; font-family: var(--doc-font); color: var(--doc-text); }
${fitToColumn('.gg')}
svg { display: block; }
${[0, 1, 2, 3].map((b) => `.b${b} { --lane: ${laneColor(b)}; }`).join('\n')}
.road { fill: none; stroke: var(--lane); stroke-width: 2.5; stroke-linecap: round; }
.road.pick { stroke-width: 2; stroke-dasharray: .5 5; }
.guide { stroke: var(--doc-border-strong); stroke-width: 1; stroke-dasharray: 2 4; }
.dot { fill: var(--lane); stroke: var(--doc-bg); stroke-width: 2; }
.merge .dot { fill: var(--doc-bg); stroke: var(--lane); stroke-width: 3; }
/* a commit taken over: the color of its branch inside, that of its new branch around it */
.pick .dot { stroke: var(--lane); stroke-width: 2.5; }
.name-box { fill: color-mix(in srgb, var(--lane) 14%, var(--doc-bg)); stroke: color-mix(in srgb, var(--lane) 75%, var(--doc-text)); stroke-width: 1.25; }
.name { font-size: ${TEXT}px; font-weight: 650; fill: var(--doc-text); }
.msg { font-size: ${TEXT}px; fill: var(--doc-text); }
.msg.auto { fill: var(--doc-muted); }
.tag-box { fill: var(--doc-surface-2); stroke: var(--doc-border-strong); stroke-width: 1; }
.tag { font-size: ${TAG}px; font-weight: 650; fill: var(--doc-text); }
.sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
.sd-err { color: var(--doc-danger); font: 12px var(--doc-font-mono); }
${SPOTLIGHT_CSS}`;

const gitGraphPlugin: PluginDef = {
  name: 'sd-git-graph',
  alias: 'git-graph',
  get title() { return t('views.gitTitle'); },
  icon: 'git-graph',
  get description() { return t('views.gitDescription'); },
  get useWhen() { return t('views.gitUseWhen'); },
  editor: 'properties',
  textContent: true,
  validate: (raw) => {
    const g = parseGitGraph(raw);
    return [...g.errors, ...g.warnings.map((w) => ({ ...w, severity: 'warning' as const }))];
  },
  get attributes() {
    return { direction: { label: t('views.gitAttrDirection'), type: 'enum' as const, values: ['lr', 'tb'], help: t('views.gitAttrDirectionHelp') } };
  },
  get syntax() {
    return [
      { code: t('views.gitSyntaxCommit'), text: t('views.gitSyntaxCommitText') },
      { code: 'main -> develop', text: t('views.gitSyntaxBranchText') },
      { code: t('views.gitSyntaxMerge'), text: t('views.gitSyntaxMergeText') },
      { code: t('views.gitSyntaxPick'), text: t('views.gitSyntaxPickText') },
      { code: t('views.gitSyntaxTag'), text: t('views.gitSyntaxTagText') },
      { code: 'direction="tb"', text: t('views.gitAttrDirectionHelp') },
    ];
  },
  get template() { return dt('views.gitTemplate'); },
  css: CSS,
  async render(ctx) {
    const { renderGitGraph } = await import('./gitGraph');
    const el = ctx.el as HTMLElement & { __ggRO?: ResizeObserver; __ggW?: number };
    const draw = () => {
      const w = el.clientWidth || el.parentElement?.clientWidth || 860;
      el.__ggW = w;
      renderGitGraph(ctx.root, ctx.raw, ctx.attrs, w);
    };
    // texts are measured in the font of the page
    const family = getComputedStyle(el).fontFamily;
    await Promise.all([400, 650].map((x) => document.fonts?.load(`${x} ${TEXT}px ${family}`, ctx.raw).catch(() => null)));
    draw();
    el.__ggRO?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      el.__ggRO = new ResizeObserver(() => { if (Math.abs((el.clientWidth || 0) - (el.__ggW ?? 0)) > 16) draw(); });
      el.__ggRO.observe(el);
    }
  },
};
registerPlugin(gitGraphPlugin);
