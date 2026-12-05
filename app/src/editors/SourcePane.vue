<script setup lang="ts">
// Collapsible source of a plugin, in sync with the visual editor – content and selection:
//   highlight: lines (0-based in the raw text) that belong to the selected element → highlighted
//   @cursor:   the user puts the cursor on a line → the editor selects the matching element
//   reveal():  expand the source and jump with the cursor to a line (key T)
import { onMounted, onBeforeUnmount, ref, watch, nextTick } from 'vue';
import { StateEffect, StateField, RangeSetBuilder } from '@codemirror/state';
import { EditorView, Decoration, type DecorationSet } from '@codemirror/view';
import { codeEditor } from './cm';
import { diagramCompletion } from './diagramComplete';
import { pluginFor } from '../core/registry';
import { getPref, setPref } from '../core/prefs';
import { t } from '../core/i18n';

const props = defineProps<{ value: string; lang?: 'text' | 'html'; plugin?: string; highlight?: number[] }>();
const emit = defineEmits<{ (e: 'change', v: string): void; (e: 'cursor', line: number): void }>();
const open = ref(getPref('state', 'sourcePane.open', true));
const host = ref<HTMLElement | null>(null);
let ed: ReturnType<typeof codeEditor> | null = null;

const setLines = StateEffect.define<number[]>();
const hlField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setLines)) continue;
      const b = new RangeSetBuilder<Decoration>();
      const doc = tr.state.doc;
      for (const l of [...new Set(e.value)].sort((a, c) => a - c)) {
        if (l >= 0 && l < doc.lines) b.add(doc.line(l + 1).from, doc.line(l + 1).from, Decoration.line({ class: 'cm-sd-hl' }));
      }
      deco = b.finish();
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});
const hlTheme = EditorView.theme({ '.cm-sd-hl': { backgroundColor: 'var(--ui-active)', boxShadow: 'inset 3px 0 0 var(--ui-accent)' } });

onMounted(() => {
  ed = codeEditor({
    parent: host.value!,
    doc: props.value,
    lang: props.lang ?? 'text',
    extensions: [
      diagramCompletion(() => (props.plugin ? pluginFor(props.plugin) : undefined)),
      hlField,
      hlTheme,
      // Only report real cursor movements by the user (not our own highlights)
      EditorView.updateListener.of((u) => {
        if (!u.selectionSet || !u.view.hasFocus) return;
        if (!u.transactions.some((t) => t.isUserEvent('select') || t.isUserEvent('input') || t.isUserEvent('delete'))) return;
        emit('cursor', u.state.doc.lineAt(u.state.selection.main.head).number - 1);
      }),
    ],
    onChange: (v) => emit('change', v),
  });
  applyHighlight();
});
onBeforeUnmount(() => ed?.destroy());
watch(() => props.value, (v) => { ed?.set(v); applyHighlight(); });
watch(() => props.highlight, applyHighlight);
watch(open, (v) => setPref('state', 'sourcePane.open', v));

function applyHighlight() {
  if (!ed) return;
  const lines = props.highlight ?? [];
  const effects: StateEffect<unknown>[] = [setLines.of(lines)];
  // Follows the selection on the canvas – but not while typing in the text
  if (lines.length && !ed.view.hasFocus) {
    const doc = ed.view.state.doc;
    const l = Math.min(lines[0] + 1, doc.lines);
    effects.push(EditorView.scrollIntoView(doc.line(l).from, { y: 'nearest', yMargin: 24 }));
  }
  ed.view.dispatch({ effects });
}

async function reveal(line: number) {
  open.value = true;
  await nextTick();
  if (!ed) return;
  const doc = ed.view.state.doc;
  const l = doc.line(Math.max(1, Math.min(doc.lines, line + 1)));
  ed.view.dispatch({ selection: { anchor: l.from + (/^\s*/.exec(l.text)?.[0].length ?? 0) }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) });
  ed.view.focus();
}
defineExpose({ reveal });
</script>

<template>
  <div class="src" :class="{ open }" data-region="source" data-scope="source" :aria-label="t('diagramEditor.sourceTitle')">
    <button class="head" @click="open = !open">
      <span class="chev">{{ open ? '▾' : '▸' }}</span> {{ t('diagramEditor.sourceTitle') }} <span class="hint"><template v-for="(s, i) in t('diagramEditor.sourceHint').split(/(\{keys\})/)" :key="i"><template v-if="s === '{keys}'"><kbd>{{ t('diagramEditor.keyCtrl') }}</kbd>+<kbd>{{ t('diagramEditor.keySpace') }}</kbd></template><template v-else>{{ s }}</template></template></span>
    </button>
    <div v-show="open" ref="host" class="body" />
  </div>
</template>

<style scoped>
.src { border-top: 1px solid var(--ui-border); display: flex; flex-direction: column; }
.src.open { height: 34%; min-height: 140px; }
.head { border: 0; background: var(--ui-side); text-align: left; padding: 6px 12px; cursor: pointer; font-weight: 600; font-size: 12.5px; }
.chev { display: inline-block; width: 12px; }
.body { flex: 1; min-height: 0; overflow: hidden; }
.body :deep(.cm-editor) { height: 100%; }
</style>
