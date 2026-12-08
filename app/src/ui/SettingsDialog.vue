<script setup lang="ts">
// All user settings in one dialog, generated from the registry (core/settings.ts): a new setting there appears
// here with its texts from the catalog (core/i18n/messages/settings.ts). Changes apply and are saved right away.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import Icon from './Icon.vue';
import { pushModal, ui, useCommands } from '../core/commands';
import { SECTIONS, getSetting, isDefault, resetSetting, setSetting, settingDef, settingDefault, settingKeys, type SettingKey, type SettingSection } from '../core/settings';
import { prefsInfo } from '../core/prefs';
import { hasMessage, t, type MessageKey } from '../core/i18n';

const popModal = pushModal('settings');
onBeforeUnmount(popModal);
const box = ref<HTMLElement | null>(null);

/** Catalog id of a setting: 'ui.theme' → 'uiTheme'. */
const id = (key: SettingKey) => key.split('.').map((p, i) => (i ? p.charAt(0).toUpperCase() + p.slice(1) : p)).join('');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const msg = (k: string) => t(`settings.${k}` as MessageKey);
const has = (k: string) => hasMessage(`settings.${k}`);
const label = (key: SettingKey) => msg(`${id(key)}Label`);
const hint = (key: SettingKey) => (has(`${id(key)}Hint`) ? msg(`${id(key)}Hint`) : '');
const optionLabel = (key: SettingKey, value: string) => msg(`${id(key)}Opt${cap(value)}`);
const options = (key: SettingKey) => { const d = settingDef(key); return d.kind === 'choice' ? (d.options as readonly string[]) : []; };
const defaultText = (key: SettingKey) => {
  const v = settingDefault(key);
  return typeof v === 'string' ? optionLabel(key, v) : v ? msg('on') : msg('off');
};

const sections = computed(() => SECTIONS.map((s) => ({ name: s, keys: settingKeys(s) })).filter((s) => s.keys.length));
const sectionTitle = (s: SettingSection) => msg(`section${cap(s)}`);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const set = (key: SettingKey, value: string | boolean) => setSetting(key, value as any);
const value = (key: SettingKey) => getSetting(key) as string | boolean;

function close() {
  const back = ui.settings?.returnFocus;
  ui.settings = null;
  if (back instanceof HTMLElement) back.focus();
}
// Esc via the central dispatcher, like the other overlays
useCommands({ 'settings.close': close });

// Tab stays in the dialog (aria-modal alone does not stop the keyboard focus)
function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Tab' || !box.value) return;
  const focusable = Array.from(box.value.querySelectorAll<HTMLElement>('button, input, select, [tabindex]:not([tabindex="-1"])'))
    .filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0], last = focusable[focusable.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

onMounted(() => {
  // Focus on the selected value of the first setting, so arrow keys work at once
  box.value?.querySelector<HTMLInputElement>('input:checked, input')?.focus();
});
</script>

<template>
  <div class="sd-overlay" @mousedown.self="close">
    <div ref="box" class="st" role="dialog" aria-modal="true" aria-labelledby="sd-settings-title" @keydown="onKeydown">
      <header>
        <h2 id="sd-settings-title"><Icon name="settings" :size="17" /> {{ msg('title') }}</h2>
        <button class="icon-btn" :title="msg('close')" :aria-label="msg('close')" @click="close"><Icon name="x" :size="16" /></button>
      </header>
      <p v-if="prefsInfo.errors.settings" class="err" role="alert">{{ t('settings.fileError', { error: prefsInfo.errors.settings }) }}</p>
      <div class="body">
        <section v-for="s in sections" :key="s.name" :aria-labelledby="`sd-set-${s.name}`">
          <h3 :id="`sd-set-${s.name}`">{{ sectionTitle(s.name) }}</h3>
          <template v-for="key in s.keys" :key="key">
            <!-- Choice: a group of radio buttons, shown as segments -->
            <fieldset v-if="settingDef(key).kind === 'choice'" class="row">
              <legend class="lbl">
                <span>{{ label(key) }}</span>
                <span v-if="hint(key)" class="hint">{{ hint(key) }}</span>
              </legend>
              <div class="ctl">
                <div class="seg">
                  <label v-for="o in options(key)" :key="o" :class="{ on: value(key) === o }">
                    <input type="radio" :name="key" :value="o" :checked="value(key) === o" @change="set(key, o)" />
                    <span>{{ optionLabel(key, o) }}</span>
                  </label>
                </div>
              </div>
            </fieldset>
            <!-- Toggle: a switch -->
            <div v-else class="row">
              <label class="lbl" :for="`sd-set-${key}`">
                <span>{{ label(key) }}</span>
                <span v-if="hint(key)" class="hint">{{ hint(key) }}</span>
              </label>
              <div class="ctl">
                <input :id="`sd-set-${key}`" class="switch" type="checkbox" role="switch" :checked="value(key) === true"
                  @change="set(key, ($event.target as HTMLInputElement).checked)" />
              </div>
            </div>
            <button v-if="!isDefault(key)" class="reset" :title="t('settings.resetTitle', { value: defaultText(key) })"
              :aria-label="`${label(key)}: ${t('settings.resetTitle', { value: defaultText(key) })}`"
              @click="resetSetting(key)">{{ msg('reset') }}</button>
          </template>
        </section>
      </div>
      <footer>
        {{ t('settings.footer', { path: prefsInfo.paths.settings || '~/.config/dyadox/settings.json' }) }}
      </footer>
    </div>
  </div>
</template>

<style scoped>
.sd-overlay { position: fixed; inset: 0; z-index: 900; background: var(--ui-scrim, rgba(15, 20, 30, .25)); display: flex; justify-content: center; align-items: flex-start; padding: 6vh 16px; }
.st { width: min(720px, 100%); max-height: 88vh; background: var(--ui-bg); border: 1px solid var(--ui-border); border-radius: var(--ui-r-l); box-shadow: var(--ui-shadow-3, 0 20px 60px rgba(0,0,0,.3)); display: flex; flex-direction: column; overflow: hidden; animation: sd-pop var(--ui-med); }
header { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid var(--ui-border); }
h2 { font-size: 16px; margin: 0; display: flex; align-items: center; gap: 8px; }
.body { overflow: auto; padding: 4px 20px 16px; }
h3 { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--ui-muted); margin: 18px 0 4px; }
.row { display: grid; grid-template-columns: 1fr auto; gap: 16px; align-items: center; padding: 10px 0; border: 0; border-bottom: 1px solid var(--ui-border); margin: 0; min-width: 0; }
section .row:last-of-type { border-bottom: 0; }
/* A legend does not take part in the grid: float takes it into the row */
fieldset.row { display: flex; justify-content: space-between; flex-wrap: wrap; }
legend.lbl { float: left; padding: 0; max-width: 55%; }
.lbl { display: flex; flex-direction: column; gap: 2px; font-size: 13.5px; }
.hint { font-size: 12px; color: var(--ui-muted); }
.ctl { display: flex; justify-content: flex-end; }
.seg { display: inline-flex; background: var(--ui-hover); border-radius: var(--ui-r-m, 8px); padding: 2px; gap: 2px; flex-wrap: wrap; }
.seg label { position: relative; padding: 4px 10px; border-radius: var(--ui-r-s, 6px); font-size: 12.5px; color: var(--ui-muted); cursor: pointer; white-space: nowrap; }
.seg label.on { background: var(--ui-raised); color: var(--ui-text); font-weight: 500; box-shadow: var(--ui-shadow-1); }
.seg input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
.seg label:has(input:focus-visible) { outline: 2px solid var(--ui-accent); outline-offset: 1px; }
.switch { appearance: none; width: 34px; height: 20px; border-radius: 999px; background: var(--ui-border-strong); position: relative; cursor: pointer; margin: 0; border: 0; transition: background var(--ui-fast); }
.switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform var(--ui-fast); }
.switch:checked { background: var(--ui-accent); }
.switch:checked::after { transform: translateX(14px); }
.switch:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
.reset { display: block; margin: -6px 0 6px auto; padding: 0 2px; border: 0; background: none; color: var(--ui-accent); font: inherit; font-size: 11.5px; cursor: pointer; border-radius: 3px; }
.reset:hover { text-decoration: underline; }
.reset:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 1px; }
.err { margin: 0; padding: 8px 16px; color: var(--ui-danger, #c62828); border-bottom: 1px solid var(--ui-border); font-size: 12.5px; }
footer { border-top: 1px solid var(--ui-border); padding: 8px 16px; font-size: 12px; color: var(--ui-muted); }
footer code { font-size: 11.5px; }
</style>
