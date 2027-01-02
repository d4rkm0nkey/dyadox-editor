<script setup lang="ts">
// Collapsible source of a plugin, in sync with the visual editor – content and selection:
//   highlight: lines (0-based in the raw text) that belong to the selected element → highlighted
//   @cursor:   the user puts the cursor on a line → the editor selects the matching element
//   reveal():  expand the source and jump with the cursor to a line (key T)
// Opening an editor puts the focus here: keyboard users write code rather than drag boxes, and a mouse
// user clicks wherever they want anyway. `toSource` (Mod+J) switches between canvas and source, Esc goes back.
import { onMounted, onBeforeUnmount, ref, watch, nextTick } from 'vue';
import { useEventListener } from '../composables/useEventListener';
import { Annotation, StateEffect, StateField, RangeSetBuilder } from '@codemirror/state';
import { EditorView, Decoration, type DecorationSet } from '@codemirror/view';
import { codeEditor } from './cm';
import { diagramCompletion } from './diagramComplete';
import { pluginFor } from '../core/registry';
import { getPref, setPref } from '../core/prefs';
import { t } from '../core/i18n';
import { focusWanted, focusRegion } from '../ui/regions';
import { touchFirst } from '../ui/touch';
import Kbd from '../ui/Kbd.vue';
import { dedentSource, reindentSource, type SourceView } from './sourceIndent';
import { checkAgain, problemMarks, type Checks } from './problems';

/**
 * toSource: command that switches between canvas and source; set by editors with a canvas (shows the hint).
 * checks: what is marked as wrong, for the text as it is shown here.
 */
const props = defineProps<{ value: string; lang?: 'text' | 'html'; plugin?: string; highlight?: number[]; toSource?: string; checks?: Checks }>();
/** cursor: `entering` is true when the focus just came in (opening, Mod+J, F6), not for a click or a cursor move. */
const emit = defineEmits<{ (e: 'change', v: string): void; (e: 'cursor', line: number, entering?: boolean): void }>();
// On touch it starts closed: the canvas needs the room, and the text is typed on the screen keyboard
const open = ref(!touchFirst() && getPref('state', 'sourcePane.open', true));
/** Named in the head while the pane is closed; otherwise the bar below the text says it. */
const problems = ref({ n: 0, errors: false });
const host = ref<HTMLElement | null>(null);
let ed: ReturnType<typeof codeEditor> | null = null;

const setLines = StateEffect.define<number[]>();
/** Marks cursor jumps made by this component (reveal), which are not reported back as a cursor move. */
const ownJump = Annotation.define<boolean>();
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

// Shown relative to the tag: the indentation all lines share in the file is put back when writing (sourceIndent.ts)
let sv: SourceView = dedentSource(props.value);
/** Line of the raw text (what the editors count in) for a line of this editor, 0-based, and back. */
const toRaw = (l: number) => l + sv.offset;
const fromRaw = (l: number) => l - sv.offset;

onMounted(() => {
  ed = codeEditor({
    parent: host.value!,
    doc: sv.text,
    lang: props.lang ?? 'text',
    extensions: [
      diagramCompletion(() => (props.plugin ? pluginFor(props.plugin) : undefined)),
      hlField,
      hlTheme,
      problemMarks({ now: (text) => props.checks?.now?.(text) ?? [] }, { open: () => { open.value = true; }, onCount: (n, errors) => { problems.value = { n, errors }; } }),
      // Report cursor movements of the user, not our own jumps. Vim motions (hjkl, w, G …) set the selection
      // without a user event, so every explicit selection counts unless reveal() made it.
      EditorView.updateListener.of((u) => {
        if (!u.selectionSet || !u.view.hasFocus) return;
        if (!u.transactions.some((t) => (t.selection && !t.annotation(ownJump)) || t.isUserEvent('input') || t.isUserEvent('delete'))) return;
        emit('cursor', toRaw(u.state.doc.lineAt(u.state.selection.main.head).number - 1));
      }),
      // Entering the source with nothing selected above (opening, Mod+J, F6): select the element at the
      // cursor, as a click into the text does. With a selection the cursor is already on it (keeps multi-selection).
      EditorView.domEventHandlers({
        focus: (_e, view) => {
          if (!props.highlight?.length) emit('cursor', toRaw(view.state.doc.lineAt(view.state.selection.main.head).number - 1), true);
          return false;
        },
      }),
    ],
    onChange: (v) => emit('change', reindentSource(v, sv)),
  });
  applyHighlight();
  // Same rule as the page editor: only take the focus if it is nowhere else (e.g. not from the file tree)
  const a = document.activeElement;
  if (!touchFirst() && !focusWanted('tree') && (!a || a === document.body || !a.isConnected || a.closest('[data-region="editor"]'))) void takeFocus();
});
onBeforeUnmount(() => ed?.destroy());

// Focus on the canvas of the same editor: a small box above the source names the key that jumps here
const root = ref<HTMLElement | null>(null);
const canvasFocused = ref(false);
function trackFocus() {
  const a = document.activeElement;
  const editor = root.value?.parentElement?.closest('[data-scope^="editor."]');
  canvasFocused.value = !!props.toSource && !!a && !!editor && editor.contains(a) && !!a.closest('[data-focus-default]');
}
useEventListener(document, 'focusin', trackFocus);
useEventListener(document, 'focusout', trackFocus);
watch(() => props.value, (v) => { sv = dedentSource(v, sv.indent); ed?.set(sv.text); applyHighlight(); });
watch(() => props.highlight, applyHighlight);
watch(() => props.checks, () => ed?.view.dispatch({ effects: checkAgain.of(null) }));
watch(open, (v) => { if (!touchFirst()) setPref('state', 'sourcePane.open', v); });

function applyHighlight() {
  if (!ed) return;
  const lines = (props.highlight ?? []).map(fromRaw).filter((l) => l >= 0);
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
  const l = doc.line(Math.max(1, Math.min(doc.lines, fromRaw(line) + 1)));
  ed.view.dispatch({ selection: { anchor: l.from + (/^\s*/.exec(l.text)?.[0].length ?? 0) }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }), annotations: ownJump.of(true) });
  ed.view.focus();
}
/** On opening: expand, wait until the editor has selected e.g. a search hit, then put the cursor there. */
async function takeFocus() {
  open.value = true;
  await nextTick();
  await nextTick();
  if (!ed || !host.value?.isConnected) return;
  const first = props.highlight?.[0];
  if (first !== undefined) void reveal(first);
  else {
    // First line with content (the source usually starts with an empty line after the tag)
    const doc = ed.view.state.doc;
    let l = 1;
    while (l < doc.lines && !doc.line(l).text.trim()) l++;
    void reveal(toRaw(l - 1));
  }
}
/** Command `toSource`: from the source to the canvas, otherwise into the source at `line` (the selected element). */
function toggle(line: number) {
  if (ed?.view.hasFocus) focusRegion('editor');
  else if (props.highlight?.length) void reveal(line);
  else void enter();
}
/** Into the source with the cursor where it was (nothing selected above). */
async function enter() {
  open.value = true;
  await nextTick();
  ed?.view.focus();
}
defineExpose({ reveal, toggle });
</script>

<template>
  <div ref="root" class="src" :class="{ open }" data-region="source" data-scope="source" :aria-label="t('diagramEditor.sourceTitle')">
    <button class="head" @click="open = !open">
      <span class="chev">{{ open ? '▾' : '▸' }}</span> {{ t('diagramEditor.sourceTitle') }} <span v-if="!open && problems.n" class="problems" :class="{ warning: !problems.errors }">{{ t('editor.problemCount', { n: problems.n }) }}</span> <span class="hint"><template v-for="(s, i) in t('diagramEditor.sourceHint').split(/(\{keys\})/)" :key="i"><template v-if="s === '{keys}'"><kbd>{{ t('diagramEditor.keyCtrl') }}+{{ t('diagramEditor.keySpace') }}</kbd></template><template v-else>{{ s }}</template></template><template v-if="toSource"> · <template v-for="(s, i) in t('diagramEditor.sourceSwitchHint').split(/(\{leave\}|\{back\})/)" :key="'w' + i"><Kbd v-if="s === '{leave}'" cmd="source.leave" /><Kbd v-else-if="s === '{back}'" :cmd="toSource" /><template v-else>{{ s }}</template></template></template></span>
    </button>
    <div v-show="open" class="body">
      <div ref="host" class="cm-host" />
      <div v-if="canvasFocused && toSource" class="jump-hint" aria-hidden="true"><template v-for="(s, i) in t('diagramEditor.jumpToSource').split(/(\{keys\})/)" :key="i"><Kbd v-if="s === '{keys}'" :cmd="toSource" /><template v-else>{{ s }}</template></template></div>
    </div>
  </div>
</template>

<style scoped>
/* Set apart from the view above by the surface of its head, not by a line */
.src { display: flex; flex-direction: column; }
.src.open { height: 34%; min-height: 140px; }
.head { border: 0; background: var(--ui-side); text-align: left; padding: 6px 12px; cursor: pointer; font-weight: 600; font-size: 13px; }
.chev { display: inline-block; width: 12px; }
.problems { color: var(--ui-danger); margin: 0 4px; }
.problems.warning { color: var(--ui-warn); }
/* The key hints mean nothing without a keyboard */
@media (hover: none) and (pointer: coarse) { .head .hint { display: none; } }
.body { flex: 1; min-height: 0; overflow: hidden; position: relative; }
.cm-host { height: 100%; }
.cm-host :deep(.cm-editor) { height: 100%; }
.jump-hint {
  position: absolute; top: 6px; right: 14px; z-index: 5; pointer-events: none; display: inline-flex; align-items: center; gap: 4px;
  padding: 2px 7px; border-radius: var(--ui-r-s); font-size: 12px; white-space: nowrap;
  background: var(--ui-raised); color: var(--ui-text); box-shadow: var(--ui-shadow-2);
}
</style>
