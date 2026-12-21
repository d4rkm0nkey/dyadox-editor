<script setup lang="ts">
// "How do you want to write?" (core/writing.ts): two cards, each showing the same sentence as it looks in its mode,
// so the difference is seen rather than explained. Esc and "Decide later" keep the setting as it is.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { pushModal, useCommands } from '../core/commands';
import { answerWriting, writingQuestion, type Writing } from '../core/writing';
import { t } from '../core/i18n';
import Icon from './Icon.vue';

const popModal = pushModal('writing');
onBeforeUnmount(popModal);
const box = ref<HTMLElement | null>(null);
const choice = ref<Writing | null>(writingQuestion.preselect);

const preview = computed(() => t('ui.writingPreview'));
/** The preview sentence with **bold** and *italic* drawn; `mark`: their characters, which the Markdown mode shows in the line being written. */
const parts = computed(() => preview.value.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).filter(Boolean).map((p) =>
  p.startsWith('**') ? { text: p.slice(2, -2), tag: 'strong', mark: '**' } : p.startsWith('*') ? { text: p.slice(1, -1), tag: 'em', mark: '*' } : { text: p, tag: 'span', mark: '' }));

const cards = computed(() => [
  { value: 'visual' as const, title: t('ui.writingVisual'), text: t('ui.writingVisualText'), hint: t('ui.writingVisualHint') },
  { value: 'markdown' as const, title: t('ui.writingMarkdown'), text: t('ui.writingMarkdownText'), hint: t('ui.writingMarkdownHint') },
]);

useCommands({ 'writing.close': () => answerWriting(null) });

// Tab stays in the dialog; a radio group is one Tab stop
function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Tab' || !box.value) return;
  const focusable = Array.from(box.value.querySelectorAll<HTMLElement>('button, input'))
    .filter((el) => !el.hasAttribute('disabled') && !(el instanceof HTMLInputElement && el.type === 'radio' && choice.value && !el.checked));
  if (!focusable.length) return;
  const first = focusable[0], last = focusable[focusable.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

// By the chosen value: v-model marks the radio as checked only after this component's onMounted
const focusChoice = () => box.value?.querySelector<HTMLInputElement>(`input[value="${choice.value ?? 'visual'}"]`)?.focus();
// Modal: the focus stays here, also when the page behind takes it while it loads (the editor focuses its text)
const keep = (e: FocusEvent) => { if (box.value && !box.value.contains(e.target as Node)) focusChoice(); };
onMounted(() => {
  focusChoice();
  document.addEventListener('focusin', keep);
});
onBeforeUnmount(() => document.removeEventListener('focusin', keep));
</script>

<template>
  <div class="sd-overlay">
    <div ref="box" class="wq" role="dialog" aria-modal="true" aria-labelledby="sd-writing-title" @keydown="onKeydown">
      <h2 id="sd-writing-title">{{ t('ui.writingTitle') }}</h2>
      <div class="cards" role="radiogroup" aria-labelledby="sd-writing-title">
        <label v-for="c in cards" :key="c.value" class="card" :class="{ on: choice === c.value }">
          <input v-model="choice" type="radio" name="sd-writing" :value="c.value" :aria-labelledby="`sd-writing-${c.value}-title`" :aria-describedby="`sd-writing-${c.value}`" />
          <span :id="`sd-writing-${c.value}-title`" class="title">{{ c.title }}<Icon v-if="choice === c.value" name="check" :size="16" class="check" aria-hidden="true" /></span>
          <span class="preview" :class="c.value" aria-hidden="true">
            <!-- Markdown: formatted as well, its characters dimmed beside it, as in the line with the cursor -->
            <component :is="p.tag" v-for="(p, i) in parts" :key="i"><span v-if="c.value === 'markdown' && p.mark" class="mk">{{ p.mark }}</span>{{ p.text }}<span v-if="c.value === 'markdown' && p.mark" class="mk">{{ p.mark }}</span></component>
          </span>
          <span :id="`sd-writing-${c.value}`" class="text">{{ c.text }} <strong>{{ c.hint }}</strong></span>
        </label>
      </div>
      <footer>
        <span class="switch">{{ t('ui.writingSwitch') }}</span>
        <button v-if="writingQuestion.later" class="later" @click="answerWriting(null)">{{ t('ui.writingLater') }}</button>
        <button class="btn primary" :disabled="!choice" @click="answerWriting(choice)">{{ t('ui.writingContinue') }}</button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.sd-overlay { position: fixed; inset: 0; z-index: 900; background: var(--ui-scrim, rgba(15, 20, 30, .25)); display: flex; justify-content: center; align-items: flex-start; padding: 10vh 16px; animation: sd-fade var(--ui-dur-flow) var(--ui-ease-flow); }
.wq { width: min(680px, 100%); background: var(--ui-raised); border-radius: var(--ui-r-l); box-shadow: var(--ui-shadow-2); padding: 20px; display: flex; flex-direction: column; gap: 16px; animation: sd-grow var(--ui-dur-flow) var(--ui-ease-flow); }
h2 { font-size: 18px; font-weight: 700; margin: 0; }
.cards { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media (max-width: 600px) { .cards { grid-template-columns: 1fr; } }
/* A card is a thing to pick: a frame that becomes thick and accent-coloured when chosen (not colour alone: the
   frame's width and the check mark change too) */
.card { position: relative; display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--ui-border-strong); border-radius: var(--ui-r-m); cursor: pointer; background: var(--ui-raised); }
.card:hover { border-color: var(--ui-text); }
.card.on { border: 2px solid var(--ui-accent); padding: 13px; }
.title .check { margin-left: 8px; vertical-align: -2px; color: var(--ui-accent); }
.card input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
.card:has(input:focus-visible) { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
.title { font-size: 15px; font-weight: 700; }
.preview { display: block; padding: 10px 12px; border-radius: var(--ui-r-s); background: var(--ui-surface); font-family: var(--doc-font); font-size: 14px; line-height: 1.5; }
.preview .mk { color: var(--ui-muted); font-weight: 400; font-style: normal; }
.text { font-size: 13px; color: var(--ui-muted); line-height: 1.45; }
.text strong { display: block; margin-top: 6px; color: var(--ui-text); font-weight: 600; }
footer { display: flex; align-items: center; gap: 12px; }
.switch { flex: 1; font-size: 13px; color: var(--ui-muted); }
.later { border: 0; background: none; color: var(--ui-accent); font: inherit; font-size: 13px; cursor: pointer; padding: 4px; border-radius: var(--ui-r-s); }
.later:hover { text-decoration: underline; }
.later:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
</style>
