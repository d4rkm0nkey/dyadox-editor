<script setup lang="ts">
// AI assistant: the user's own AI (OpenAI compatible) answers questions about the documentation, finds pages
// and suggests changes. It accesses the files only through the tools in ai/tools.ts.
import Icon from './Icon.vue';
import CmdButton from './CmdButton.vue';
import DiffView from './DiffView.vue';
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { chat, ask, clearChat } from '../ai/assistant';
import { conn, connected, loadConfig, saveConfig, listModels, stopGenerating, PRESETS } from '../ai/llm';
import { changes, setMode, accept, reject, acceptAll, rejectAll, beforeText, afterText, conflictOf, type Proposal } from '../ai/changes';
import { diffLines, diffStats } from '../ai/doc';
import { renderAnswer } from '../ai/links';
import { allFiles } from '../ai/tools';
import { state, hasFile, getCached } from '../core/store';
import { headingsOf } from '../core/linkCheck';
import { openFile, pageFile, pageNameOf } from './nav';
import { registerFocuser } from './regions';
import { t } from '../core/i18n';

const emit = defineEmits<{ close: [] }>();

const input = ref('');
const inputEl = ref<HTMLTextAreaElement>();
const panelEl = ref<HTMLElement>();
const settingsEl = ref<HTMLElement>();
const listEl = ref<HTMLElement>();
const files = computed(() => { void state.files; void changes.list.length; return allFiles(); });

// --- Connection --------------------------------------------------------------------------------
const showSettings = ref(false);
const form = reactive({ baseUrl: '', model: '', apiKey: '', clearKey: false });
const models = ref<string[]>([]);
const test = reactive({ busy: false, ok: '', error: '' });

function fillForm() {
  form.baseUrl = conn.baseUrl;
  form.model = conn.model;
  form.apiKey = '';
  form.clearKey = false;
}

async function testConnection() {
  test.busy = true; test.ok = ''; test.error = '';
  try {
    await save(false);
    models.value = await listModels();
    test.ok = models.value.length ? t('ui.chatConnectedModels', { n: models.value.length }) : t('ui.chatConnectedNoModels');
    if (!form.model && models.value.length) form.model = models.value[0];
  } catch (e) {
    test.error = (e as Error).message;
  } finally {
    test.busy = false;
  }
}

async function save(close = true) {
  try {
    await saveConfig({
      baseUrl: form.baseUrl,
      model: form.model,
      apiKey: form.clearKey ? '' : form.apiKey ? form.apiKey : undefined,
    });
    form.apiKey = '';
    form.clearKey = false;
    if (close && connected()) { showSettings.value = false; await nextTick(); inputEl.value?.focus(); }
  } catch (e) {
    test.error = (e as Error).message;
    throw e;
  }
}

function usePreset(baseUrl: string) {
  form.baseUrl = baseUrl;
  models.value = [];
  test.ok = ''; test.error = '';
}

function openSettings() {
  fillForm();
  test.ok = ''; test.error = '';
  showSettings.value = !showSettings.value;
}

// --- Chat ------------------------------------------------------------------------------------
function html(text: string) {
  return renderAnswer(text, files.value);
}

async function send() {
  const q = input.value.trim();
  if (!q || conn.generating) return;
  input.value = '';
  const p = ask(q, pageFile());
  await scrollDown();
  await p;
  await scrollDown();
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    e.stopPropagation();
    send();
  }
}

async function scrollDown() {
  await nextTick();
  const el = listEl.value;
  if (el) el.scrollTop = el.scrollHeight;
}

// Scroll along while streaming, as long as one is at the bottom
watch(() => [chat.turns[chat.turns.length - 1]?.text, chat.turns[chat.turns.length - 1]?.steps?.length, changes.list.length], async () => {
  const el = listEl.value;
  if (!el) return;
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  if (atBottom) await scrollDown();
});

function onListClick(e: MouseEvent) {
  const a = (e.target as HTMLElement).closest('a');
  if (a?.dataset.broken) { e.preventDefault(); state.error = a.title; }
}

// --- Proposals -------------------------------------------------------------------------------
const open = reactive(new Set<string>());
function toggle(path: string) { open.has(path) ? open.delete(path) : open.add(path); }

/** Proposals with comparison and conflict status. Depends on state.version so that outside changes become visible immediately. */
const rows = computed(() => {
  void state.version;
  return changes.list.map((p: Proposal) => {
    const before = beforeText(p);
    const after = afterText(p);
    return { p, before, after, conflict: conflictOf(p), stats: diffStats(diffLines(before, after)) };
  });
});

function openPage(path: string) {
  if (hasFile(path)) openFile(path);
}

/** The input, or without a connection the first field of the setup card */
function focusFirst() {
  const el = inputEl.value ?? settingsEl.value?.querySelector('input');
  el?.focus();
  return !!el;
}
const off = registerFocuser('chat', focusFirst);
onBeforeUnmount(off);
onMounted(async () => {
  // Focus first, not after loading: Esc right after opening must already reach the panel
  if (!focusFirst()) panelEl.value?.focus();
  try { await loadConfig(); } catch (e) { test.error = (e as Error).message; }
  if (!connected()) { fillForm(); showSettings.value = true; }
  await nextTick();
  if (document.activeElement === panelEl.value) focusFirst();
  scrollDown();
});

/** Example questions about the open page (title, first section); without a page or on an empty one questions that fit any docs */
const examples = computed(() => {
  const file = pageFile();
  const text = file ? getCached(file) ?? '' : '';
  if (!file || !text.replace(/^#[ \t].*$/m, '').trim()) return [t('ui.chatExampleOverview'), t('ui.chatExampleStart')];
  const heading = headingsOf(text).find((h) => h.level > 1)?.text;
  return [
    t('ui.chatExampleSummarize', { title: pageNameOf(file).label }),
    ...heading ? [t('ui.chatExampleSection', { heading })] : [],
    t('ui.chatExampleAddSection'),
  ];
});
function useExample(q: string) { input.value = q; send(); }
</script>

<template>
  <aside ref="panelEl" class="chat" tabindex="-1" data-region="chat" :aria-label="t('ui.aiAssistant')" @keydown.esc.stop.prevent="conn.generating ? stopGenerating() : emit('close')">
    <header class="head">
      <span class="title"><Icon name="message" :size="15" />{{ t('ui.aiAssistant') }}</span>
      <span class="spacer" />
      <div v-if="connected()" class="seg" role="radiogroup" :aria-label="t('ui.chatModeLabel')">
        <button role="radio" :aria-checked="changes.mode === 'review'" :class="{ on: changes.mode === 'review' }"
          :title="t('ui.chatModeReviewTitle')" @click="setMode('review')">{{ t('ui.chatModeReview') }}</button>
        <button role="radio" :aria-checked="changes.mode === 'auto'" :class="{ on: changes.mode === 'auto' }"
          :title="t('ui.chatModeAutoTitle')" @click="setMode('auto')">{{ t('ui.chatModeAuto') }}</button>
      </div>
      <button v-if="connected()" class="icon" :class="{ active: showSettings }" :title="t('ui.chatConnection')" @click="openSettings"><Icon name="settings" :size="15" /></button>
      <button v-if="chat.turns.length" class="icon" :title="t('ui.chatClear')" @click="clearChat"><Icon name="trash" :size="15" /></button>
      <button class="icon" :title="t('common.close')" @click="emit('close')"><Icon name="x" :size="15" /></button>
    </header>

    <section v-if="showSettings" ref="settingsEl" class="settings">
      <template v-if="!connected()">
        <h2>{{ t('ui.chatSetupTitle') }}</h2>
        <p class="muted">{{ t('ui.chatSetupSearch') }} <CmdButton cmd="app.quickOpen" class="link" /></p>
      </template>
      <div class="presets">
        <button v-for="p in PRESETS" :key="p.label" class="chip" :class="{ on: form.baseUrl === p.baseUrl }" :title="p.hint" @click="usePreset(p.baseUrl)">{{ p.label }}</button>
      </div>
      <label class="field">{{ t('ui.chatAddress') }}
        <input v-model="form.baseUrl" placeholder="http://localhost:11434/v1" spellcheck="false" />
      </label>
      <label class="field">{{ t('ui.chatModel') }}
        <input v-model="form.model" list="sd-ai-models" :placeholder="t('ui.chatModelPlaceholder')" spellcheck="false" />
        <datalist id="sd-ai-models"><option v-for="m in models" :key="m" :value="m" /></datalist>
      </label>
      <label class="field">{{ t('ui.chatApiKey') }} <span class="muted">{{ t('ui.chatApiKeyHint') }}</span>
        <input v-model="form.apiKey" type="password" autocomplete="off" :placeholder="conn.hasKey ? t('ui.chatApiKeyStored') : t('ui.chatApiKeyNone')" />
      </label>
      <label v-if="conn.hasKey" class="check"><input v-model="form.clearKey" type="checkbox" /> {{ t('ui.chatApiKeyClear') }}</label>
      <div class="row">
        <button class="btn small" :disabled="!form.baseUrl || test.busy" @click="testConnection">{{ test.busy ? t('ui.chatTesting') : t('ui.chatTest') }}</button>
        <span class="spacer" />
        <button class="btn primary small" :disabled="!form.baseUrl || !form.model" @click="save()">{{ connected() ? t('common.save') : t('ui.chatConnect') }}</button>
      </div>
      <div v-if="test.ok" class="ok">{{ test.ok }}</div>
      <div v-if="test.error" class="warn">{{ test.error }}</div>
      <p class="hint">{{ t('ui.chatSettingsIn') }} <code>{{ conn.path || '~/.config/dyadox/ai.json' }}</code>{{ t('ui.chatSettingsNotInDocs') }}</p>
    </section>
    <div v-else-if="connected()" class="status" :title="conn.baseUrl"><span class="dot" /> {{ conn.model }}</div>

    <div v-if="connected()" ref="listEl" class="list" @click="onListClick">
      <div v-if="!chat.turns.length" class="empty">
        <p>{{ t('ui.chatEmptyIntro') }} {{ t('ui.chatEmptyModeBefore') }}<b>{{ t('ui.chatModeReview') }}</b>{{ t('ui.chatEmptyModeAfter') }}</p>
        <button v-for="q in examples" :key="q" class="example" @click="useExample(q)">{{ q }}</button>
      </div>
      <div v-for="turn in chat.turns" :key="turn.id" class="turn" :class="turn.role">
        <div v-if="turn.role === 'user'" class="bubble">{{ turn.text }}</div>
        <template v-else>
          <ul v-if="turn.steps?.length" class="steps">
            <li v-for="(s, i) in turn.steps" :key="i" :class="{ err: s.error, write: s.write }">
              <Icon :name="s.error ? 'warn' : s.write ? 'pencil' : 'search'" :size="12" /> {{ s.label }}
            </li>
          </ul>
          <div v-if="turn.pending && !turn.text" class="typing">{{ t('ui.chatWorking') }}</div>
          <!-- eslint-disable-next-line vue/no-v-html -- markdown-it with html: false (ai/links.ts): the answer cannot bring its own markup -->
          <div v-if="turn.text" class="answer" v-html="html(turn.text)" />
          <div v-if="turn.error" class="warn">{{ turn.error }}</div>
          <div v-if="turn.applied?.length" class="applied">
            <Icon name="check" :size="13" /> {{ t('ui.chatApplied', { files: turn.applied.join(', ') }) }} · <kbd>{{ t('ui.chatUndoKey') }}</kbd> {{ t('ui.chatUndoHint') }}
          </div>
        </template>
      </div>

      <section v-if="changes.list.length" class="review" :aria-label="t('ui.chatProposals')">
        <div class="review-head">
          <b>{{ t('ui.chatProposalCount', { n: changes.list.length }) }}</b>
          <span class="spacer" />
          <button class="btn small" @click="rejectAll">{{ t('ui.chatRejectAll') }}</button>
          <button class="btn primary small" @click="acceptAll">{{ t('ui.chatAcceptAll') }}</button>
        </div>
        <div v-for="r in rows" :key="r.p.path" class="prop">
          <div class="prop-head">
            <button class="icon" :title="open.has(r.p.path) ? t('ui.chatDiffCollapse') : t('ui.chatDiffShow')" @click="toggle(r.p.path)">
              <Icon :name="open.has(r.p.path) ? 'chevron-down' : 'chevron-right'" :size="14" />
            </button>
            <button class="ppath" :title="r.p.path" @click="r.p.base === null ? toggle(r.p.path) : openPage(r.p.path)">
              <span v-if="r.p.base === null" class="new">{{ t('ui.chatNewFile') }}</span>{{ r.p.path }}
            </button>
            <span class="st"><span class="plus">+{{ r.stats.added }}</span> <span class="minus">−{{ r.stats.removed }}</span></span>
            <button class="icon" :title="t('ui.chatReject')" @click="reject([r.p.path])"><Icon name="x" :size="14" /></button>
            <button class="icon ok" :title="r.conflict ? t('ui.chatConflict') : t('common.apply')" :disabled="!!r.conflict" @click="accept([r.p.path])"><Icon name="check" :size="14" /></button>
          </div>
          <div v-if="r.conflict" class="warn">{{ r.conflict }}</div>
          <DiffView v-if="open.has(r.p.path)" :before="r.before" :after="r.after" />
        </div>
      </section>
    </div>

    <footer v-if="connected()" class="foot">
      <textarea ref="inputEl" v-model="input" rows="2" :placeholder="t('ui.chatInputPlaceholder')" @keydown="onKey" />
      <button v-if="conn.generating" class="btn small" @click="stopGenerating">■ {{ t('ui.chatStop') }}</button>
      <button v-else class="btn primary small" :disabled="!input.trim()" @click="send">{{ t('ui.chatSend') }}</button>
    </footer>
  </aside>
</template>

<style scoped>
.chat { display: flex; flex-direction: column; min-height: 0; border-left: 1px solid var(--ui-border); background: var(--ui-side); outline: none; }
.head { display: flex; align-items: center; gap: 4px; padding: 8px 10px 8px 12px; border-bottom: 1px solid var(--ui-border); min-height: 40px; }
.title { font-weight: 600; display: inline-flex; align-items: center; gap: 6px; }
.spacer { flex: 1; }
.icon { border: 0; background: none; cursor: pointer; color: var(--ui-muted); border-radius: var(--ui-r-s); width: 26px; height: 26px; display: grid; place-items: center; flex: none; }
.icon:hover:not(:disabled) { background: var(--ui-hover); color: var(--ui-text); }
.icon.active { background: var(--ui-active); color: var(--ui-accent); }
.icon:disabled { opacity: .35; cursor: default; }
.icon.ok:not(:disabled) { color: #2e7d32; }
.seg { display: inline-flex; border: 1px solid var(--ui-border); border-radius: var(--ui-r-m); overflow: hidden; margin-right: 4px; }
.seg button { border: 0; background: var(--ui-bg); padding: 2px 8px; font-size: 12px; cursor: pointer; color: var(--ui-muted); }
.seg button + button { border-left: 1px solid var(--ui-border); }
.seg button.on { background: var(--ui-active); color: var(--ui-text); font-weight: 600; }
.settings { padding: 10px 12px; border-bottom: 1px solid var(--ui-border); font-size: 12.5px; }
.settings h2 { font-size: 14px; margin: 2px 0 4px; }
.settings h2 + p { margin: 0 0 12px; }
.settings .field { display: block; margin: 8px 0; }
.settings .field input { margin-top: 3px; font-size: 12.5px; }
.settings .check { display: flex; gap: 6px; align-items: center; margin-bottom: 8px; }
.settings .check input { width: auto; }
.presets { display: flex; gap: 4px; flex-wrap: wrap; }
.row { display: flex; gap: 6px; align-items: center; }
.muted { color: var(--ui-muted); }
.hint { color: var(--ui-muted); margin: 8px 0 0; }
.hint code { font-size: 11.5px; }
.ok { color: #2e7d32; margin-top: 6px; }
.warn { color: var(--ui-warn); margin-top: 4px; font-size: 12.5px; white-space: pre-wrap; }
.status { display: flex; align-items: center; gap: 6px; padding: 5px 12px; border-bottom: 1px solid var(--ui-border); font-size: 12px; color: var(--ui-muted); }
.dot { width: 7px; height: 7px; border-radius: 50%; background: #2e7d32; }
.dot.off { background: var(--ui-muted); }
.link { border: 0; background: none; color: var(--ui-accent); cursor: pointer; padding: 0; font-size: 12px; }
.list { flex: 1; overflow-y: auto; overflow-x: hidden; padding: 10px 12px; display: flex; flex-direction: column; gap: 10px; }
.empty { color: var(--ui-muted); font-size: 13px; }
.example { display: block; margin: 6px 0; border: 1px solid var(--ui-border); background: var(--ui-bg); border-radius: var(--ui-r-m); padding: 5px 9px; cursor: pointer; text-align: left; font-size: 12.5px; }
.example:hover { border-color: var(--ui-accent); }
.turn.user { align-self: flex-end; max-width: 88%; }
.bubble { background: var(--ui-active); padding: 6px 10px; border-radius: var(--ui-r-l) var(--ui-r-l) 2px var(--ui-r-l); white-space: pre-wrap; }
.steps { list-style: none; margin: 0 0 6px; padding: 0; font-size: 11.5px; color: var(--ui-muted); }
.steps li { display: flex; gap: 5px; align-items: center; padding: 1px 0; }
.steps li.write { color: var(--ui-text); }
.steps li.err { color: var(--ui-warn); }
.answer { font-size: 13.5px; line-height: 1.5; overflow-wrap: anywhere; }
.answer :deep(p) { margin: 0 0 6px; }
.answer :deep(ul), .answer :deep(ol) { margin: 0 0 6px; padding-left: 20px; }
.answer :deep(code) { font-family: var(--doc-font-mono); font-size: 12px; background: var(--ui-hover); padding: 0 3px; border-radius: var(--ui-r-s); }
.answer :deep(pre) { background: var(--ui-hover); padding: 6px 8px; border-radius: var(--ui-r-s); overflow-x: auto; }
.answer :deep(a.doc-link) { color: var(--ui-accent); text-decoration: none; border-bottom: 1px solid color-mix(in srgb, var(--ui-accent) 40%, transparent); }
.answer :deep(a.doc-link:hover) { border-bottom-color: var(--ui-accent); }
.answer :deep(a.broken) { color: var(--ui-warn); text-decoration: line-through; border: 0; }
.typing { color: var(--ui-muted); font-style: italic; font-size: 12.5px; }
.applied { font-size: 12px; color: #2e7d32; display: flex; gap: 5px; align-items: center; flex-wrap: wrap; }
.applied kbd { font-size: 11px; }
.chip { border: 1px solid var(--ui-border); background: var(--ui-bg); border-radius: var(--ui-r-l); padding: 1px 8px; font-size: 12px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }
.chip:hover, .chip.on { border-color: var(--ui-accent); }
.review { min-width: 0; border: 1px solid var(--ui-accent); border-radius: var(--ui-r-m); background: var(--ui-bg); padding: 8px; display: flex; flex-direction: column; gap: 6px; }
.review-head { display: flex; align-items: center; gap: 6px; font-size: 13px; flex-wrap: wrap; }
.prop { display: flex; flex-direction: column; gap: 4px; }
.prop-head { display: flex; align-items: center; gap: 2px; font-size: 12.5px; }
.ppath { flex: 1; min-width: 0; border: 0; background: none; text-align: left; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 2px 4px; border-radius: var(--ui-r-s); }
.ppath:hover { background: var(--ui-hover); }
.new { font-size: 10.5px; background: var(--ui-active); color: var(--ui-accent); border-radius: var(--ui-r-s); padding: 0 4px; margin-right: 5px; }
.st { font-family: var(--doc-font-mono); font-size: 11px; margin: 0 4px; white-space: nowrap; }
.plus { color: #2e7d32; }
.minus { color: #c62828; }
.foot { display: flex; gap: 6px; align-items: flex-end; padding: 8px 12px; border-top: 1px solid var(--ui-border); }
.foot textarea { font-family: var(--doc-font); font-size: 13px; resize: none; }
</style>
