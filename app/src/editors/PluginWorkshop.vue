<script setup lang="ts">
import Icon from '../ui/Icon.vue';
// Workshop for diagram types: on the left the description (YAML), on the right preview, try-out,
// cheat sheet and field help. Every change takes effect immediately in the whole documentation.
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useEventListener } from '../composables/useEventListener';
import { EditorView, Decoration, type DecorationSet } from '@codemirror/view';
import { StateField, StateEffect } from '@codemirror/state';
import { codeEditor } from './cm';
import { diagramCompletion } from './diagramComplete';
import { getCached, setText, subscribe, state } from '../core/store';
import { types, specFileName } from '../core/components';
import { specKind } from '../plugins/block/block';
import { FILTERS } from '../plugins/graph/plugins';
import { graphPlugins } from '../plugins';
import { pluginFor } from '../core/registry';
import { mount, docSheet } from '../core/render';
import type { Entry } from '../ui/nav';
import { DIAGRAM_ICONS } from '../core/diagramIcons';
import { usagesOf } from '../core/usageIndex';
import { usageContext, type Usage } from '../core/usages';
import { openAt } from '../ui/searchJump';
import UsagePreview from '../ui/UsagePreview.vue';
import TypeUpdate from './TypeUpdate.vue';
import { t } from '../core/i18n';

const props = defineProps<{ entry: Entry }>();
const file = (props.entry as { file: string }).file;
const ORIGIN = Symbol('workshop');

const src = ref<HTMLElement | null>(null);
const sampleHost = ref<HTMLElement | null>(null);
const pvSample = ref<HTMLElement | null>(null);
const showHelp = ref(false);
let ed: ReturnType<typeof codeEditor> | null = null;
let sample: ReturnType<typeof codeEditor> | null = null;
let srS: ShadowRoot | null = null;
const unsubs: (() => void)[] = [];

const err = computed(() => { void types.version; return types.errors[file]; });
const source = computed(() => { void types.version; return Object.values(types.byName).find((t) => t.file === file); });
const name = computed(() => source.value?.name ?? specFileName(file));
const def = computed(() => { void types.version; return pluginFor(name.value); });
/** Kind of description: graph, building block or customization of a code type */
const kind = computed(() => source.value?.kind ?? specKind(getCached(file) ?? ''));
const isGraph = computed(() => !!def.value && graphPlugins.has(def.value.name));

// Mark the error line in the editor
const setErrLine = StateEffect.define<number | null>();
const errField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) {
      if (e.is(setErrLine)) {
        if (e.value === null || e.value > tr.state.doc.lines) return Decoration.none;
        const line = tr.state.doc.line(e.value);
        return Decoration.set([Decoration.line({ class: 'cm-err-line' }).range(line.from)]);
      }
    }
    return deco.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});
const errTheme = EditorView.theme({ '.cm-err-line': { background: 'color-mix(in srgb, #c62828 16%, transparent)' } });

watch(err, (e) => ed?.view.dispatch({ effects: setErrLine.of(e?.line ?? null) }));

/** Example from the template (without the enclosing tag) */
function templateBody(): string {
  const tpl = def.value?.template ?? '';
  if (!isGraph.value) return tpl.trim();
  const m = /^<[\w-]+[^>]*>\n?([\s\S]*?)\n?<\/[\w-]+>\s*$/.exec(tpl.trim());
  return (m ? m[1] : tpl).replace(/^ {2}/gm, '');
}

function renderSample() {
  if (!srS || !def.value || !sample) return;
  const text = sample.view.state.doc.toString();
  const body = text.split('\n').map((l) => `  ${l}`).join('\n');
  const box = document.createElement('div');
  srS.replaceChildren(box);
  mount(box, isGraph.value ? `<${def.value.alias}>\n${body}\n</${def.value.alias}>` : text, { file: '', base: -1, depth: 1, editable: false });
}

function shadow(host: HTMLElement) {
  const h = document.createElement('div');
  host.appendChild(h);
  const sr = h.attachShadow({ mode: 'open' });
  sr.adoptedStyleSheets = [docSheet];
  return sr;
}

function onPlugins() {
  renderSample();
}

// --- Usages in the documentation -----------------------------------------------------------------

const usages = computed(() => { void state.version; void types.version; return usagesOf(name.value); });
const ukey = (u: Usage) => `${u.file}:${u.start}`;
const sourceOf = (u: Usage) => (getCached(u.file) ?? '').slice(u.start, u.end);
/** Messages of the type check for a usage (e.g. unknown arrows, gaps in decision tables) */
function problems(u: Usage): { line: number; message: string }[] {
  const d = def.value;
  if (!d?.validate) return [];
  const text = getCached(u.file) ?? '';
  try {
    return d.validate(text.slice(u.innerStart, u.innerEnd), Object.fromEntries(u.attrs.map((a) => [a.name, a.value])));
  } catch (e) {
    return [{ line: 0, message: String(e) }];
  }
}
const rows = computed(() => usages.value.map((u) => ({ u, key: ukey(u), ctx: usageContext(getCached(u.file) ?? '', u), problems: problems(u) })));
const brokenCount = computed(() => rows.value.filter((r) => r.problems.length).length);

/** Preview: example from “template” or a usage from the documentation */
const previewKey = ref('template');
const previewUsage = computed(() => usages.value.find((u) => ukey(u) === previewKey.value));
watch(usages, () => { if (previewKey.value !== 'template' && !previewUsage.value) previewKey.value = 'template'; });
const previewSource = computed(() => (previewUsage.value ? sourceOf(previewUsage.value) : def.value?.template ?? ''));

const shown = reactive(new Set<string>());
/** Paged, so many usages do not overwhelm the workshop */
const PAGE = 10;
const page = ref(0);
const pages = computed(() => Math.max(1, Math.ceil(rows.value.length / PAGE)));
watch(pages, (n) => { if (page.value >= n) page.value = n - 1; });
const pageRows = computed(() => rows.value.slice(page.value * PAGE, (page.value + 1) * PAGE));
const allShown = computed(() => pageRows.value.length > 0 && pageRows.value.every((r) => shown.has(r.key)));
function toggleUsage(k: string) { if (shown.has(k)) shown.delete(k); else shown.add(k); }
function toggleAll() {
  if (allShown.value) pageRows.value.forEach((r) => shown.delete(r.key));
  else pageRows.value.forEach((r) => shown.add(r.key));
}
const usesEl = ref<HTMLElement | null>(null);
const flash = ref(false);
/** Chip at the top: jump to the list and highlight it briefly (even if it is already visible) */
function showUsages() {
  usesEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  flash.value = false;
  requestAnimationFrame(() => { flash.value = true; setTimeout(() => { flash.value = false; }, 1200); });
}
function asPreview(k: string) {
  previewKey.value = k;
  pvEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const pvEl = ref<HTMLElement | null>(null);

function resetSample() {
  sample?.set(templateBody());
  renderSample();
}

function gotoError() {
  const l = err.value?.line;
  if (!ed || !l) return;
  const line = ed.view.state.doc.line(Math.min(l, ed.view.state.doc.lines));
  ed.view.dispatch({ selection: { anchor: line.from }, scrollIntoView: true });
  ed.view.focus();
}

onMounted(() => {
  ed = codeEditor({
    parent: src.value!,
    doc: getCached(file) ?? '',
    lang: 'yaml',
    onChange: (d) => setText(file, d, ORIGIN),
    extensions: [errField, errTheme],
  });
  unsubs.push(subscribe(file, (t, o) => { if (o !== ORIGIN) ed?.set(t); }));
  srS = shadow(pvSample.value!);
  sample = codeEditor({ parent: sampleHost.value!, doc: templateBody(), lang: 'text', lineNumbers: false, onChange: () => renderSample(),
    // Graph: the text is the content of the diagram; otherwise the whole markup with tag
    extensions: [diagramCompletion(isGraph.value ? () => pluginFor(name.value) : undefined)] });
  renderSample();
  if (err.value?.line) ed.view.dispatch({ effects: setErrLine.of(err.value.line) });
});
useEventListener(window, 'sd-plugins-changed', onPlugins);
onBeforeUnmount(() => {
  unsubs.forEach((u) => u());
  ed?.destroy();
  sample?.destroy();
});

const ICON_HELP: [string, string] = ['icon', t('diagramEditor.wsIconHelp', { icons: Object.keys(DIAGRAM_ICONS).join(', ') })];

const GRAPH_FIELDS: [string, string][] = [
  ['name', t('diagramEditor.wsFieldName')],
  ['title, icon, description, useWhen', t('diagramEditor.wsFieldTitle')],
  ICON_HELP,
  ['direction', t('diagramEditor.wsFieldDirection')],
  ['layout', t('diagramEditor.wsFieldLayout')],
  ['lanes', t('diagramEditor.wsFieldLanes')],
  ['transitions', t('diagramEditor.wsFieldTransitions')],
  ['members', t('diagramEditor.wsFieldMembers')],
  ['node', t('diagramEditor.wsFieldNode')],
  ['tags', t('diagramEditor.wsFieldTags')],
  ['color', t('diagramEditor.wsFieldColor')],
  ['shape', t('diagramEditor.wsFieldShape')],
  ['rank', t('diagramEditor.wsFieldRank')],
  ['style', t('diagramEditor.wsFieldStyle')],
  ['html', t('diagramEditor.wsFieldHtml')],
  ['arrows', t('diagramEditor.wsFieldArrows')],
  ['template', t('diagramEditor.wsFieldTemplateGraph')],
  ['syntax', t('diagramEditor.wsFieldSyntaxGraph')],
  ['css', t('diagramEditor.wsFieldCssGraph')],
];

const BLOCK_FIELDS: [string, string][] = [
  ['name', t('diagramEditor.wsBlockName')],
  ['kind: block', t('diagramEditor.wsBlockKind')],
  ['title, icon, description, useWhen', t('diagramEditor.wsFieldTitle')],
  ICON_HELP,
  ['attributes', t('diagramEditor.wsBlockAttributes')],
  ['html', t('diagramEditor.wsBlockHtml', { a: t('diagramEditor.wsAttrWord') })],
  [t('diagramEditor.wsBlockFilter'), Object.entries(FILTERS).map(([k, f]) => `|${k}: ${f.help}`).join(' · ')],
  ['css', t('diagramEditor.wsBlockCss')],
  ['template', t('diagramEditor.wsBlockTemplate')],
  ['syntax', t('diagramEditor.wsBlockSyntax')],
];

const EXTEND_FIELDS: [string, string][] = [
  ['extends', t('diagramEditor.wsExtendExtends')],
  ['name', t('diagramEditor.wsExtendName')],
  ['title, icon, description, useWhen', t('diagramEditor.wsFieldTitle')],
  ICON_HELP,
  ['css', t('diagramEditor.wsExtendCss')],
  ['template', t('diagramEditor.wsExtendTemplate')],
];

const FIELDS = computed(() => (kind.value === 'block' ? BLOCK_FIELDS : kind.value === 'extends' ? EXTEND_FIELDS : GRAPH_FIELDS));
const KIND_LABEL: Record<string, string> = { graph: t('diagramEditor.wsKindGraph'), block: t('diagramEditor.wsKindBlock'), extends: t('diagramEditor.wsKindExtends') };

</script>

<template>
  <div class="ws">
    <div class="toolbar">
      <span class="big"><Icon :name="def?.icon ?? 'diamond'" :size="18" /></span>
      <b>{{ def?.title ?? name }}</b>
      <code class="tag">&lt;{{ name }}&gt;</code>
      <span class="chip kind">{{ KIND_LABEL[kind] }}</span>
      <span v-if="err" class="chip bad" @click="gotoError"><Icon name="warn" :size="13" />{{ err.line ? t('diagramEditor.wsErrorInLine', { line: err.line }) : t('diagramEditor.wsError') }}</span>
      <span v-else class="chip ok"><Icon name="check" :size="13" />{{ t('diagramEditor.wsActive') }}</span>
      <button class="chip uses" :class="{ bad: brokenCount }" :title="brokenCount ? t('diagramEditor.wsUsesWithProblems', { n: brokenCount }) : t('diagramEditor.wsUsesList')" @click="showUsages">
        {{ t('diagramEditor.wsUses', { n: rows.length }) }}<template v-if="brokenCount">{{ t('diagramEditor.wsUsesProblems', { n: brokenCount }) }}</template>
      </button>
      <span class="spacer" />
      <button class="btn" :class="{ primary: showHelp }" @click="showHelp = !showHelp">{{ t('diagramEditor.wsFieldHelp') }}</button>
    </div>
    <div v-if="err" class="banner err" @click="gotoError">{{ err.message }} <span class="hint">{{ t('diagramEditor.wsLastGoodActive') }}</span></div>
    <TypeUpdate :file="file" />
    <div class="cols">
      <div class="left"><div ref="src" class="pane" /></div>
      <div class="right">
        <section v-if="showHelp">
          <div class="panel-title">{{ t('diagramEditor.wsFieldHelp') }}</div>
          <table class="tbl"><tr v-for="[k, v] in FIELDS" :key="k"><td><code>{{ k }}</code></td><td>{{ v }}</td></tr></table>
        </section>
        <section ref="pvEl">
          <div class="panel-title">{{ t('diagramEditor.preview') }}
            <select v-model="previewKey" class="pick" :title="t('diagramEditor.wsPreviewPickTitle')">
              <option value="template">{{ t('diagramEditor.wsPreviewTemplate') }}</option>
              <option v-for="r in rows" :key="r.key" :value="r.key">{{ t('diagramEditor.wsUsageOption', { file: r.u.file, line: r.u.line }) }}{{ r.ctx ? ` – ${r.ctx}` : '' }}</option>
            </select>
            <button v-if="previewUsage" class="btn small" @click="openAt(previewUsage.file, previewUsage.line, null)">{{ t('common.open') }}</button>
          </div>
          <UsagePreview :source="previewSource" :file="previewUsage?.file" :start="previewUsage?.start" />
        </section>
        <section v-show="kind !== 'extends'">
          <div class="panel-title">{{ t('diagramEditor.wsTry') }} <button class="btn small" @click="resetSample">{{ t('diagramEditor.wsFromExample') }}</button></div>
          <div class="try">
            <div ref="sampleHost" class="sample" />
            <div ref="pvSample" class="pv" />
          </div>
          <p class="hint">{{ t('diagramEditor.wsTryHint') }}</p>
        </section>
        <section v-if="def?.syntax?.length">
          <div class="panel-title">{{ t('diagramEditor.wsCheatSheet') }}</div>
          <table class="tbl"><tr v-for="s in def.syntax" :key="s.code"><td><code>{{ s.code }}</code></td><td>{{ s.text }}</td></tr></table>
        </section>
        <section ref="usesEl" :class="{ flash }">
          <div class="panel-title">{{ t('diagramEditor.wsUsages', { n: rows.length }) }}
            <button v-if="rows.length" class="btn small" @click="toggleAll">{{ allShown ? t('diagramEditor.wsCollapseAll') : pages > 1 ? t('diagramEditor.wsShowPage') : t('diagramEditor.wsShowAll') }}</button>
          </div>
          <p v-if="!rows.length" class="hint">{{ t('diagramEditor.wsNoUsages') }}</p>
          <p v-else class="hint">{{ t('diagramEditor.wsUsagesHint') }}</p>
          <ul class="uses">
            <li v-for="r in pageRows" :key="r.key">
              <div class="use-row">
                <button class="tw" :title="shown.has(r.key) ? t('diagramEditor.wsCollapse') : t('diagramEditor.wsShowHere')" @click="toggleUsage(r.key)"><Icon :name="shown.has(r.key) ? 'chevron-down' : 'chevron-right'" :size="13" /></button>
                <span class="where" @click="toggleUsage(r.key)"><b>{{ r.u.file }}</b><span class="ln">{{ t('diagramEditor.wsLine', { line: r.u.line }) }}</span><span class="ctx">{{ r.ctx }}</span></span>
                <span v-if="r.problems.length" class="chip bad" :title="r.problems.map((p) => (p.line ? t('diagramEditor.wsProblemLine', { line: p.line + r.u.line }) : '') + p.message).join('\n')"><Icon name="warn" :size="12" />{{ r.problems.length }}</span>
                <button class="btn small" :title="t('diagramEditor.wsAsPreviewTitle')" @click="asPreview(r.key)">{{ t('diagramEditor.wsAsPreview') }}</button>
                <button class="btn small" :title="t('diagramEditor.wsOpenTitle')" @click="openAt(r.u.file, r.u.line, null)">{{ t('common.open') }}</button>
              </div>
              <UsagePreview v-if="shown.has(r.key)" :source="sourceOf(r.u)" :file="r.u.file" :start="r.u.start" />
            </li>
          </ul>
          <div v-if="pages > 1" class="pager">
            <button class="btn small" :disabled="page === 0" @click="page--">{{ t('diagramEditor.wsPrev') }}</button>
            <span>{{ t('diagramEditor.wsRange', { from: page * PAGE + 1, to: Math.min((page + 1) * PAGE, rows.length), total: rows.length }) }}</span>
            <button class="btn small" :disabled="page >= pages - 1" @click="page++">{{ t('diagramEditor.wsNext') }}</button>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ws { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.big { font-size: 20px; }
.tag { font-size: 12px; color: var(--ui-muted); }
.chip { font-size: 12px; border-radius: 999px; padding: 2px 10px; }
.chip.kind { background: var(--ui-hover); color: var(--ui-muted); }
.chip.ok { background: color-mix(in srgb, #2e7d32 15%, var(--ui-bg)); }
.chip.bad { background: color-mix(in srgb, #c62828 18%, var(--ui-bg)); cursor: pointer; }
.spacer { flex: 1; }
.banner.err { background: color-mix(in srgb, #c62828 14%, var(--ui-bg)); cursor: pointer; }
.cols { flex: 1; display: grid; grid-template-columns: minmax(380px, 1fr) minmax(420px, 1.2fr); min-height: 0; }
.left { border-right: 1px solid var(--ui-border); min-height: 0; display: flex; }
.pane { flex: 1; min-height: 0; overflow: hidden; }
.pane :deep(.cm-editor) { height: 100%; }
.right { overflow: auto; padding: 12px 18px 40px; }
section { margin-bottom: 18px; }
.panel-title { display: flex; align-items: center; gap: 8px; }
.pick { font: inherit; font-size: 12.5px; max-width: 360px; padding: 2px 6px; border: 1px solid var(--ui-border); border-radius: var(--ui-r-s); background: var(--ui-bg); color: var(--ui-text); }
button.chip.uses { border: 0; cursor: pointer; background: var(--ui-hover); color: var(--ui-text); font: inherit; font-size: 12px; }
section.flash { animation: sd-flash 1.2s ease-out; border-radius: var(--ui-r-l); }
@keyframes sd-flash { 0%, 30% { background: color-mix(in srgb, var(--ui-accent) 14%, transparent); box-shadow: 0 0 0 6px color-mix(in srgb, var(--ui-accent) 14%, transparent); } 100% { background: transparent; box-shadow: 0 0 0 6px transparent; } }
.pager { display: flex; align-items: center; justify-content: center; gap: 10px; margin-top: 10px; font-size: 12.5px; color: var(--ui-muted); }
ul.uses { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.use-row { display: flex; align-items: center; gap: 6px; font-size: 12.5px; }
.tw { border: 0; background: none; color: var(--ui-muted); cursor: pointer; padding: 2px; border-radius: var(--ui-r-s); display: grid; place-items: center; }
.tw:hover { background: var(--ui-hover); }
.where { flex: 1; min-width: 0; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.where .ln { color: var(--ui-muted); margin-left: 8px; }
.where .ctx { color: var(--ui-faint); margin-left: 8px; }
.uses li > .pv { margin: 6px 0 4px 22px; }
.pv { border: 1px dashed var(--ui-border); border-radius: var(--ui-r-l); padding: 12px; background: var(--doc-bg); overflow: auto; }
.try { display: grid; grid-template-columns: minmax(200px, 1fr) 1.4fr; gap: 10px; }
.sample { border: 1px solid var(--ui-border); border-radius: var(--ui-r-l); overflow: hidden; min-height: 160px; }
.sample :deep(.cm-editor) { height: 100%; }
.tbl { border-collapse: collapse; width: 100%; font-size: 12.5px; }
.tbl td { border-bottom: 1px solid var(--ui-border); padding: 5px 8px; vertical-align: top; }
.tbl td:first-child { width: 36%; }
.tbl code { white-space: pre; font-size: 12px; }
</style>
