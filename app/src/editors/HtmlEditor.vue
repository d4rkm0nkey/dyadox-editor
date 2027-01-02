<script setup lang="ts">
// HTML editor in the style of CodePen: HTML / CSS / JS + live preview.
// For a viz file (whole file) or an excerpt (part, board element, card content).
import { readOnly } from '../core/lock';
import { onMounted, onBeforeUnmount, ref, computed, nextTick } from 'vue';
import { codeEditor } from './cm';
import { diagramCompletion } from './diagramComplete';
import { getCached, setText, replaceRange, subscribe, layoutPath, ensureLayoutLoaded } from '../core/store';
import { segment, dedent } from '../core/scan';
import { isPluginTag } from '../core/registry';
import { mount, docSheet, dedentMap, applyFileCss } from '../core/render';
import { tagProblems } from '../core/problems';
import { docTypes, problemMarks } from './problems';
import type { Entry } from '../ui/nav';
import { t } from '../core/i18n';
import { vGlideBar } from '../ui/motion';
import { useCommands } from '../core/commands';
import JumpHint from './JumpHint.vue';

const props = defineProps<{ entry: Entry }>();
const isViz = props.entry.kind === 'viz';
// Same layout as the diagram editors: picture on top, text below
const file = isViz ? (props.entry as { file: string }).file : (props.entry as { ref: { file: string } }).ref.file;
const ref_ = props.entry.kind === 'fragment' ? props.entry.ref : null;

const tab = ref<'html' | 'css' | 'js'>('html');
const htmlHost = ref<HTMLElement | null>(null);
const cssHost = ref<HTMLElement | null>(null);
const jsHost = ref<HTMLElement | null>(null);
const preview = ref<HTMLElement | null>(null);
const counts = ref({ css: 0, js: 0 });
const ORIGIN = Symbol('html');
let eds: Record<string, ReturnType<typeof codeEditor>> = {};
let sr: ShadowRoot | null = null;
let timer = 0;
const unsubs: (() => void)[] = [];

interface Parts { html: string; css: string; js: string }

function split(text: string): Parts {
  let html = '';
  const css: string[] = [], js: string[] = [];
  for (const s of segment(text, isPluginTag)) {
    if (s.kind === 'style') css.push(dedent(text.slice(s.tag.innerStart, s.tag.innerEnd)).trim());
    else if (s.kind === 'script') js.push(dedent(text.slice(s.tag.innerStart, s.tag.innerEnd)).trim());
    else html += text.slice(s.start, s.end);
  }
  return { html: html.replace(/\s+$/, '') + '\n', css: css.join('\n\n'), js: js.join('\n\n') };
}

function compose(p: Parts): string {
  let out = p.html.replace(/\s+$/, '') + '\n';
  if (p.css.trim()) out += `\n<style>\n${p.css.trim()}\n</style>\n`;
  if (p.js.trim()) out += `\n<script>\n${p.js.trim()}\n<\/script>\n`;
  return out;
}

let parts: Parts = { html: '', css: '', js: '' };

function currentText(): string {
  const t = getCached(file) ?? '';
  return ref_ ? t.slice(ref_.start, ref_.end) : t;
}

function write() {
  if (ref_) {
    replaceRange(file, ref_.start, ref_.end, parts.html, ORIGIN);
  } else {
    setText(file, compose(parts), ORIGIN);
  }
  counts.value = { css: parts.css.trim() ? 1 : 0, js: parts.js.trim() ? 1 : 0 };
  schedulePreview();
}

function schedulePreview() {
  clearTimeout(timer);
  timer = window.setTimeout(renderPreview, 250);
}

function renderPreview() {
  if (!sr) return;
  const inner = document.createElement('div');
  inner.className = 'pv';
  sr.replaceChildren(inner);
  if (ref_) {
    applyFileCss(sr, getCached(file) ?? '');
    const d = dedentMap(currentText());
    mount(inner, d.text, { file, base: ref_.start, map: (p) => ref_.start + d.map(p), depth: 1, editable: true });
  } else {
    mount(inner, getCached(file) ?? '', { file, base: 0, depth: 0, editable: true });
  }
}

const anyValid = computed(() => !ref_ || ref_.valid);

onMounted(async () => {
  if (isViz) await ensureLayoutLoaded(file);
  parts = ref_ ? { html: currentText(), css: '', js: '' } : split(currentText());
  counts.value = { css: parts.css.trim() ? 1 : 0, js: parts.js.trim() ? 1 : 0 };
  await nextTick();
  if (!htmlHost.value || !preview.value) return; // already closed again
  eds.html = codeEditor({ parent: htmlHost.value!, doc: parts.html, lang: 'html', extensions: [diagramCompletion(undefined, { withHtml: true }), problemMarks({ now: (text) => tagProblems(text, docTypes) }, { open: () => { tab.value = 'html'; } })], onChange: (d) => { parts.html = d; write(); } });
  if (isViz) {
    eds.css = codeEditor({ parent: cssHost.value!, doc: parts.css, lang: 'css', placeholder: t('diagramEditor.htmlCssPlaceholder'), onChange: (d) => { parts.css = d; write(); } });
    eds.js = codeEditor({ parent: jsHost.value!, doc: parts.js, lang: 'js', placeholder: t('diagramEditor.htmlJsPlaceholder'), onChange: (d) => { parts.js = d; write(); } });
  }
  const host = document.createElement('div');
  preview.value!.appendChild(host);
  sr = host.attachShadow({ mode: 'open' });
  sr.adoptedStyleSheets = [docSheet];
  renderPreview();
  unsubs.push(subscribe(file, (_t, origin) => {
    if (origin === ORIGIN) return;
    // Change from outside (e.g. file edited in another program) → take it over
    parts = ref_ ? { html: currentText(), css: '', js: '' } : split(currentText());
    eds.html?.set(parts.html);
    eds.css?.set(parts.css);
    eds.js?.set(parts.js);
    schedulePreview();
  }));
  if (isViz) unsubs.push(subscribe(layoutPath(file), schedulePreview));
  eds.html.view.focus();
});
/** Mod+J, as in the other editors: between the preview and the code of the open tab. */
function toSource() {
  const code = eds[tab.value];
  if (code?.view.hasFocus) preview.value?.focus();
  else code?.view.focus();
}
useCommands({ 'html.toSource': toSource });

onBeforeUnmount(() => {
  unsubs.forEach((u) => u());
  Object.values(eds).forEach((e) => e.destroy());
  clearTimeout(timer);
});
</script>

<template>
  <div class="he" data-scope="editor.html">
    <div v-if="!anyValid" class="banner"><template v-for="(s, i) in t('diagramEditor.htmlOutdated').split(/(\{key\})/)" :key="i"><kbd v-if="s === '{key}'">Esc</kbd><template v-else>{{ s }}</template></template></div>
    <div class="cols">
      <div class="pv-wrap">
        <div class="tabs"><span class="pvl">{{ t('diagramEditor.preview') }}</span><span class="spacer" /><span v-if="readOnly === null" class="hint">{{ isViz ? t('diagramEditor.htmlDiagramHint') : t('diagramEditor.htmlPreviewHint') }}</span></div>
        <div ref="preview" class="pv-host" data-scope="preview" tabindex="-1" data-focus-default />
        <JumpHint :canvas="preview" selector=":not(*)" cmd="html.toSource" />
      </div>
      <div class="code" data-region="source" :aria-label="t('diagramEditor.sourceTitle')">
        <div class="tabs">
          <span v-if="isViz" class="pvl">{{ t('diagramEditor.htmlFileTitle', { file: file.split('/').pop() ?? file }) }}</span>
          <span v-glide-bar class="btn-group switch">
            <button :class="{ on: tab === 'html' }" :aria-pressed="tab === 'html'" @click="tab = 'html'">HTML</button>
            <template v-if="isViz">
              <button :class="{ on: tab === 'css' }" :aria-pressed="tab === 'css'" @click="tab = 'css'">CSS <span v-if="counts.css" class="dot" /></button>
              <button :class="{ on: tab === 'js' }" :aria-pressed="tab === 'js'" @click="tab = 'js'">JS <span v-if="counts.js" class="dot" /></button>
            </template>
          </span>
          <span class="spacer" />
          <span class="hint">{{ t('diagramEditor.htmlMixHint') }}</span>
        </div>
        <div v-show="tab === 'html'" ref="htmlHost" class="pane" />
        <div v-show="tab === 'css'" ref="cssHost" class="pane" />
        <div v-show="tab === 'js'" ref="jsHost" class="pane" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.he { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.cols { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.code { display: flex; flex-direction: column; height: 40%; min-height: 160px; }
/* Head of each pane: a surface step instead of lines; the code tabs are a joined switch (.btn-group.switch, app.css) */
.tabs { display: flex; align-items: center; gap: 2px; padding: 6px 10px 10px; min-height: 42px; background: var(--ui-surface); }
.dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--ui-accent); vertical-align: middle; }
.spacer { flex: 1; }
.pane { flex: 1; min-height: 0; overflow: hidden; }
.pane :deep(.cm-editor) { height: 100%; }
.pv-wrap { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.pvl { font-weight: 600; font-size: 13px; color: var(--ui-muted); padding: 4px 4px; }
.pv-host { flex: 1; overflow: auto; padding: 20px 24px; background: var(--doc-bg); outline: none; }
</style>
