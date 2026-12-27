<script setup lang="ts">
import Icon from './Icon.vue';
// Overview of all keyboard shortcuts, generated from the command registry. Scopes that currently apply are on top.
// Every shortcut can be changed here ("✎", then press the new combination) – stored per user.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  ui, allCommands, bindingsOf, pushModal, kb, setLayout, openPalette, preset, setPreset, vimSettings, setVim, mac, useCommands,
  userKeys, setUserBinding, isCustomized, currentConflicts, formatBinding, type LayoutSetting,
} from '../core/commands';
import { SCOPE_NAMES, type CommandDef } from '../core/commandDefs';
import { PRESETS, fuzzyScore, bindingFromEvent, localKey, type Layout, type Preset } from '../core/keys';
import Kbd from './Kbd.vue';
import { blockedBySingle } from '../core/single';
import { assistantShown } from '../ai/host';
import { t } from '../core/i18n';

/** Display names of the keyboard layouts; the values 'de' and 'us' are layout identifiers. */
const LAYOUT_NAMES: Record<Layout, string> = { de: t('ui.layoutDe'), us: t('ui.layoutUs') };
const PRESET_NAMES: Record<Preset, string> = { standard: t('ui.presetStandard'), vim: t('ui.presetVim') };
const presetKeys = Object.keys(PRESETS) as Preset[];

const s = ui.shortcuts!;
const query = ref('');
const input = ref<HTMLInputElement | null>(null);
const showAll = ref(false); // also commands without a shortcut (to assign one)
const popModal = pushModal('shortcuts');
onBeforeUnmount(popModal);

const groups = computed(() => {
  const byScope = new Map<string, CommandDef[]>();
  for (const d of allCommands()) {
    if (blockedBySingle(d.id) || (d.category === 'ai' && !assistantShown())) continue;
    if (!bindingsOf(d.id).length && !showAll.value && !isCustomized(d.id)) continue;
    if (query.value && fuzzyScore(query.value, `${d.title} ${d.category} ${d.hint ?? ''} ${bindingsOf(d.id).join(' ')}`) < 0) continue;
    const sc = d.scope ?? 'global';
    byScope.set(sc, [...(byScope.get(sc) ?? []), d]);
  }
  const active = (sc: string) => s.scopes.includes(sc);
  return [...byScope.entries()]
    .sort(([a], [b]) => {
      // active scopes first (most specific on top), then the rest in a fixed order
      const ia = s.scopes.indexOf(a), ib = s.scopes.indexOf(b);
      if (active(a) !== active(b)) return active(a) ? -1 : 1;
      if (active(a)) return ia - ib;
      return Object.keys(SCOPE_NAMES).indexOf(a) - Object.keys(SCOPE_NAMES).indexOf(b);
    })
    .map(([scope, defs]) => ({ scope, name: SCOPE_NAMES[scope] ?? scope, active: active(scope), defs }));
});

// --- Keyboard: arrows in the search field choose a row, Enter records, Mod+Delete removes ----------
const rows = computed(() => groups.value.flatMap((g) => g.defs));
const active = ref(0);
const body = ref<HTMLElement | null>(null);
watch([query, showAll], () => { active.value = 0; });
watch(active, async () => {
  await nextTick();
  body.value?.querySelector('.row.on')?.scrollIntoView({ block: 'nearest' });
});

function onSearchKey(e: KeyboardEvent) {
  const n = rows.value.length;
  if (!n) return;
  const mod = mac ? e.metaKey : e.ctrlKey;
  const move = (d: number) => { e.preventDefault(); active.value = Math.max(0, Math.min(n - 1, active.value + d)); };
  if (e.key === 'ArrowDown') move(1);
  else if (e.key === 'ArrowUp') move(-1);
  else if (e.key === 'PageDown') move(8);
  else if (e.key === 'PageUp') move(-8);
  else if (e.key === 'Enter') { e.preventDefault(); void startRecord(rows.value[Math.min(active.value, n - 1)].id); }
  else if (mod && e.key === 'Delete') {
    e.preventDefault();
    const id = rows.value[Math.min(active.value, n - 1)].id;
    if (bindingsOf(id).length) void save(id, '');
  }
}

/** Recording ended without a new key (Esc, click elsewhere): back to the search field, if the focus has nowhere to go. */
async function stopRecord() {
  recording.value = null;
  await nextTick();
  if (!document.activeElement || document.activeElement === document.body) input.value?.focus();
}

const layoutSel = computed({ get: () => kb.setting, set: (v: LayoutSetting) => setLayout(v) });
const presetSel = computed({ get: () => preset.value, set: (v: Preset) => setPreset(v) });
const conflicts = computed(() => { void userKeys.list; void kb.layout; void preset.value; return currentConflicts(); });

// --- Recording ---------------------------------------------------------------------------------
const recording = ref<string | null>(null);
const recorded = ref('');
const error = ref('');

async function startRecord(id: string) {
  recording.value = id;
  recorded.value = '';
  error.value = '';
  await nextTick();
  document.querySelector<HTMLElement>('.rec-sink')?.focus();
}

async function save(id: string, key: string | null) {
  try {
    await setUserBinding(id, key);
    recording.value = null;
  } catch (e) {
    error.value = (e as Error).message;
  }
  // The focused button (↺, ✕) may have disappeared now → do not leave the focus nowhere
  await nextTick();
  if (!document.activeElement || document.activeElement === document.body) input.value?.focus();
}

function onRecordKey(e: KeyboardEvent) {
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'Escape') { void stopRecord(); return; }
  const b = bindingFromEvent(localKey(e, kb.layout), mac);
  if (!b) return;
  recorded.value = b;
  void save(recording.value!, b);
}

// --- Closing -----------------------------------------------------------------------------------
function close() {
  const back = s.returnFocus;
  ui.shortcuts = null;
  if (back instanceof HTMLElement) back.focus();
}

// Esc closes via the central dispatcher – even if the focus got lost (not while recording)
useCommands({ 'shortcuts.close': { run: close, enabled: () => !recording.value } });

function toPalette() {
  ui.shortcuts = null;
  openPalette('>');
}

onMounted(() => input.value?.focus());
</script>

<template>
  <div class="sd-overlay" @mousedown.self="close">
    <div class="sc" role="dialog" :aria-label="t('ui.shortcutsButton')">
      <header>
        <h2>{{ t('ui.shortcutsButton') }}</h2>
        <button class="icon-btn" :title="t('ui.closeEsc')" @click="close"><Icon name="x" :size="16" /></button>
        <input ref="input" v-model="query" class="q" :placeholder="t('ui.shortcutsSearch')" spellcheck="false" @keydown="onSearchKey" />
        <label class="opt" :title="t('ui.shortcutsLayoutTitle')">
          {{ t('ui.shortcutsLayout') }}
          <select v-model="layoutSel">
            <option value="auto">{{ t('common.languageAuto') }} · {{ kb.detected.toUpperCase() }}</option>
            <option value="de">{{ LAYOUT_NAMES.de }}</option>
            <option value="us">{{ LAYOUT_NAMES.us }}</option>
          </select>
        </label>
        <label class="opt" :title="t('ui.shortcutsVimTitle')">
          <input :checked="vimSettings.on" type="checkbox" @change="setVim(($event.target as HTMLInputElement).checked)" /> {{ t('ui.shortcutsVim') }}
        </label>
        <label class="opt" :title="t('ui.shortcutsPresetTitle')">
          {{ t('ui.shortcutsPreset') }}
          <select v-model="presetSel">
            <option v-for="key in presetKeys" :key="key" :value="key">{{ PRESET_NAMES[key] }}</option>
          </select>
        </label>
        <label class="opt"><input v-model="showAll" type="checkbox" /> {{ t('ui.shortcutsShowAll') }}</label>
      </header>
      <div v-if="conflicts.length || userKeys.error" class="warn">
        <div v-if="userKeys.error">{{ userKeys.error }}</div>
        <div v-for="c in conflicts" :key="c">{{ t('ui.shortcutsConflict', { what: c }) }}</div>
      </div>
      <div ref="body" class="body">
        <section v-for="g in groups" :key="g.scope" :class="{ act: g.active }">
          <h3>{{ g.name }} <span v-if="g.active && g.scope !== 'global'" class="here">{{ t('ui.shortcutsActive') }}</span></h3>
          <dl>
            <div v-for="d in g.defs" :key="d.id" class="row" :class="{ on: rows[active]?.id === d.id }" @mousemove="active = rows.indexOf(d)">
              <dt>
                <span>{{ d.title }} <span v-if="isCustomized(d.id)" class="own" :title="t('ui.shortcutsOwnTitle')">{{ t('ui.shortcutsOwn') }}</span></span>
                <span v-if="d.hint" class="hint">{{ d.hint }}</span>
              </dt>
              <dd>
                <template v-if="recording === d.id">
                  <input class="rec-sink" readonly :value="recorded ? formatBinding(recorded) : t('ui.shortcutsPress')" :aria-label="t('ui.shortcutsPressLabel')" @keydown="onRecordKey" @blur="stopRecord" />
                </template>
                <template v-else>
                  <template v-for="(b, i) in bindingsOf(d.id)" :key="b">
                    <span v-if="i > 0" class="or">{{ t('ui.shortcutsOr') }}</span>
                    <Kbd :binding="b" />
                  </template>
                  <span v-if="!bindingsOf(d.id).length" class="none">–</span>
                  <button class="edit" tabindex="-1" :title="t('ui.shortcutsChange', { title: d.title })" @click="startRecord(d.id)"><Icon name="pencil" :size="13" /></button>
                  <button v-if="isCustomized(d.id)" class="edit" tabindex="-1" :title="t('ui.shortcutsReset')" @click="save(d.id, null)">↺</button>
                  <button v-if="bindingsOf(d.id).length" class="edit" tabindex="-1" :title="t('ui.shortcutsRemove')" @click="save(d.id, '')"><Icon name="x" :size="13" /></button>
                </template>
              </dd>
            </div>
          </dl>
        </section>
        <p v-if="!groups.length" class="hint">{{ t('ui.shortcutsNone') }}</p>
        <p v-if="error" class="err">{{ error }}</p>
      </div>
      <footer>
        <p class="keys-help">
          <Kbd binding="ArrowUp" /><Kbd binding="ArrowDown" /> {{ t('ui.shortcutsKeysChoose') }} ·
          <Kbd binding="Enter" /> {{ t('ui.shortcutsKeysChange') }} ·
          <Kbd binding="Mod+Delete" /> {{ t('ui.shortcutsKeysRemove') }}
        </p>
        {{ t('ui.shortcutsFooterBefore') }} <button class="link" @click="toPalette">{{ t('ui.paletteLabel') }}</button> (<Kbd cmd="app.commandPalette" />).
        <template v-if="userKeys.path">
          {{ t('ui.shortcutsFooterOwn') }}
          <!-- A backend may keep them elsewhere than in a file ("in this browser"): then nothing to edit by hand -->
          <template v-if="!/[\\/]/.test(userKeys.path)">{{ userKeys.path }}</template>
          <template v-else><code>{{ userKeys.path }}</code> {{ t('ui.shortcutsFooterEdit') }} <code>"G X"</code>).</template>
        </template>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.sd-overlay { position: fixed; inset: 0; z-index: 900; background: var(--ui-scrim); display: flex; justify-content: center; align-items: flex-start; padding: 6vh 16px; }
.sc { width: min(980px, 100%); max-height: 88vh; background: var(--ui-raised); border-radius: var(--ui-r-l); box-shadow: var(--ui-shadow-2); display: flex; flex-direction: column; overflow: hidden; }
/* title and close on top, the search below in full width, the options right-aligned under it */
header { display: flex; align-items: center; justify-content: flex-end; gap: 8px 14px; padding: 12px 16px; flex-wrap: wrap; }
h2 { font-size: 16px; font-weight: 700; margin: 0; flex: 1; }
.q { flex-basis: 100%; }
.opt { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ui-muted); white-space: nowrap; }
.opt select { width: auto; field-sizing: content; padding: 3px 6px; }
.opt input[type="checkbox"] { width: auto; }
.warn { padding: 6px 16px; background: color-mix(in srgb, var(--ui-warn) 12%, var(--ui-bg)); font-size: 13px; }
.body { overflow: auto; padding: 8px 16px 16px; columns: 2 400px; column-gap: 28px; }
section { break-inside: avoid; margin-bottom: 14px; }
h3 { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--ui-muted); margin: 10px 0 6px; display: flex; align-items: center; gap: 8px; }
section.act h3 { color: var(--ui-accent); }
.here { text-transform: none; letter-spacing: 0; font-weight: 600; font-size: 12px; background: color-mix(in srgb, var(--ui-accent) 12%, transparent); color: color-mix(in srgb, var(--ui-accent) 85%, var(--ui-text)); border-radius: var(--ui-r-s); padding: 0 7px; }
dl { display: flex; flex-direction: column; gap: 4px; margin: 0; }
/* one row per command: the description takes what its own keys leave free */
.row { display: flex; align-items: center; gap: 12px; position: relative; padding: 1px 6px; margin: 0 -6px; border-radius: var(--ui-r-s); }
/* chosen row (arrows in the search field): bar on the left, as in the palette */
.row.on { background: var(--ui-well); }
.row.on::before { content: ''; position: absolute; left: -4px; top: 50%; width: 4px; height: 16px; margin-top: -8px; border-radius: 2px; background: var(--ui-accent); }
.row.on .edit { opacity: 1; }
dt { font-size: 14px; display: flex; flex-direction: column; flex: 1; min-width: 0; }
dt .hint { font-size: 13px; }
.own { font-size: 12px; background: color-mix(in srgb, var(--ui-accent) 12%, transparent); border-radius: var(--ui-r-s); padding: 0 6px; color: color-mix(in srgb, var(--ui-accent) 85%, var(--ui-text)); font-weight: 600; }
dd { margin: 0; display: flex; align-items: center; gap: 4px; justify-content: flex-end; flex-wrap: wrap; }
.or, .none { font-size: 12px; color: var(--ui-muted); }
.edit { order: -1; border: 0; background: none; cursor: pointer; opacity: 0; font-size: 13px; padding: 0 3px; border-radius: var(--ui-r-s); color: var(--ui-muted); }
dd:hover .edit, .edit:focus-visible { opacity: 1; }
.edit:hover { background: var(--ui-hover); color: var(--ui-text); }
.rec-sink { width: 190px; font-size: 13px; padding: 2px 6px; border-color: var(--ui-accent); outline: 2px solid var(--ui-accent); text-align: center; }
.err { color: var(--ui-danger); }
footer { background: var(--ui-surface); padding: 8px 14px; font-size: 13px; color: var(--ui-muted); }
footer code { font-size: 12px; }
.keys-help { margin: 0 0 4px; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.link { border: 0; background: none; padding: 0; color: var(--ui-accent); cursor: pointer; text-decoration: underline; }
</style>
