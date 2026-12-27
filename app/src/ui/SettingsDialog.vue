<script setup lang="ts">
// All user settings in one dialog, generated from the registry (core/settings.ts): a new setting there appears
// here with its texts from the catalog (core/i18n/messages/settings.ts). Changes apply and are saved right away.
// The last section holds the settings of the documentation itself (dyadox.yaml in the docs folder, shared via Git).
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import Icon from './Icon.vue';
import { pushModal, ui, useCommands } from '../core/commands';
import { SECTIONS, getSetting, isDefault, isFixed, resetSetting, setSetting, settingDef, settingDefault, settingKeys, type SettingKey, type SettingSection } from '../core/settings';
import { prefsInfo } from '../core/prefs';
import { hasMessage, t, type MessageKey } from '../core/i18n';
import { vGlideBar } from './motion';
import { DOC_LANGUAGES } from '../core/i18n/docLang';
import { readOnly } from '../core/lock';
import { projectDocLang, setProjectDocLang } from '../core/store';
import { assistantShown } from '../ai/host';
import { single } from '../core/single';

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

/** The settings file in the user's home folder as ~/…, the full path is in the tooltip. A page that embeds the editor has no file to name. */
const home = (p: string) => p.replace(/^(?:\/home|\/Users|[A-Za-z]:\\Users)[/\\][^/\\]+/, '~');

/** Without an assistant its settings would change nothing. */
const sections = computed(() => SECTIONS.filter((s) => s !== 'ai' || assistantShown()).map((s) => ({ name: s, keys: settingKeys(s).filter((k) => !isFixed(k)) })).filter((s) => s.keys.length));
const sectionTitle = (s: SettingSection) => msg(`section${cap(s)}`);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const set = (key: SettingKey, value: string | boolean) => setSetting(key, value as any);
const value = (key: SettingKey) => getSetting(key) as string | boolean;

// Settings of the documentation: the language from dyadox.yaml. '' = key not set, the language is detected.
// A language set by hand that the dialog does not offer (lang: fr) is shown as its own option, so it is not lost.
const projectLang = computed(() => projectDocLang() ?? '');
const projectLangs = computed(() => {
  const known: string[] = ['', ...DOC_LANGUAGES];
  return known.includes(projectLang.value) ? known : [...known, projectLang.value];
});
const projectLangLabel = (l: string) => (!l ? msg('projectLangOptAuto') : has(`projectLangOpt${cap(l)}`) ? msg(`projectLangOpt${cap(l)}`) : l);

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
  // A radio group is one Tab stop, its checked radio: an unchecked one is never focused by Tab, so it cannot be "last"
  const focusable = Array.from(box.value.querySelectorAll<HTMLElement>('button, input, select, [tabindex]:not([tabindex="-1"])'))
    .filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null && !(el instanceof HTMLInputElement && el.type === 'radio' && !el.checked));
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
          <!-- Choice: a group of radio buttons, shown as segments. Toggle: a switch. The hint stays outside the
               label, so the reset link can sit next to the label without becoming part of its name. -->
          <component :is="settingDef(key).kind === 'choice' ? 'fieldset' : 'div'" v-for="key in s.keys" :key="key" class="row"
            :aria-describedby="settingDef(key).kind === 'choice' && hint(key) ? `sd-hint-${key}` : undefined">
            <legend v-if="settingDef(key).kind === 'choice'" class="lbl">{{ label(key) }}</legend>
            <label v-else class="lbl" :for="`sd-set-${key}`">{{ label(key) }}</label>
            <button v-if="!isDefault(key)" class="reset" :title="t('settings.resetTitle', { value: defaultText(key) })"
              :aria-label="`${label(key)}: ${t('settings.resetTitle', { value: defaultText(key) })}`"
              @click="resetSetting(key)">{{ msg('reset') }}</button>
            <span v-if="hint(key)" :id="`sd-hint-${key}`" class="hint">{{ hint(key) }}</span>
            <div class="ctl">
              <div v-if="settingDef(key).kind === 'choice'" v-glide-bar class="seg btn-group switch">
                <label v-for="o in options(key)" :key="o" :class="{ on: value(key) === o }">
                  <input type="radio" :name="key" :value="o" :checked="value(key) === o" @change="set(key, o)" />
                  <span>{{ optionLabel(key, o) }}</span>
                </label>
              </div>
              <input v-else :id="`sd-set-${key}`" class="switch sd-travel" type="checkbox" role="switch" :checked="value(key) === true"
                :aria-describedby="hint(key) ? `sd-hint-${key}` : undefined"
                @change="set(key, ($event.target as HTMLInputElement).checked)" />
            </div>
          </component>
        </section>
        <!-- dyadox.yaml lies in the folder: not with a single file -->
        <section v-if="!single && readOnly === null" aria-labelledby="sd-set-project">
          <h3 id="sd-set-project">{{ msg('sectionProject') }}</h3>
          <p class="note">{{ msg('projectNote') }}</p>
          <fieldset class="row" aria-describedby="sd-hint-project-lang">
            <legend class="lbl">{{ msg('projectLangLabel') }}</legend>
            <span id="sd-hint-project-lang" class="hint">{{ msg('projectLangHint') }}</span>
            <div class="ctl">
              <div v-glide-bar class="seg btn-group switch">
                <label v-for="l in projectLangs" :key="l" :class="{ on: projectLang === l }">
                  <input type="radio" name="project.lang" :value="l" :checked="projectLang === l" @change="setProjectDocLang(l || null)" />
                  <span>{{ projectLangLabel(l) }}</span>
                </label>
              </div>
            </div>
          </fieldset>
        </section>
      </div>
      <footer :title="prefsInfo.paths.settings">
        {{ prefsInfo.paths.settings ? t('settings.footer', { path: home(prefsInfo.paths.settings) }) : msg('footerPlain') }}
      </footer>
    </div>
  </div>
</template>

<style scoped>
.sd-overlay { position: fixed; inset: 0; z-index: 900; background: var(--ui-scrim, rgba(15, 20, 30, .25)); display: flex; justify-content: center; align-items: flex-start; padding: 6vh 16px; animation: sd-fade var(--ui-dur-flow) var(--ui-ease-flow); }
.st { width: min(720px, 100%); max-height: 88vh; background: var(--ui-raised); border-radius: var(--ui-r-l); box-shadow: var(--ui-shadow-2); display: flex; flex-direction: column; overflow: hidden; animation: sd-grow var(--ui-dur-flow) var(--ui-ease-flow); }
header { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; }
h2 { font-size: 16px; font-weight: 700; margin: 0; display: flex; align-items: center; gap: 8px; }
.body { overflow: auto; padding: 4px 20px 16px;
  /* Shadow above the footer while there is more below (darker surface, so it shows in dark mode too): the cover
     scrolls with the content and hides it at the end */
  background: linear-gradient(transparent, var(--ui-raised) 60%) bottom / 100% 32px no-repeat local,
    radial-gradient(farthest-side at 50% 100%, oklch(from var(--ui-raised) calc(l - .14) c h), transparent) bottom / 100% 12px no-repeat scroll; }
h3 { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--ui-muted); margin: 18px 0 4px; }
.note { margin: 0; font-size: 13px; color: var(--ui-muted); }
.row { display: grid; grid-template: 'lbl reset ctl' 'hint hint ctl' / auto 1fr auto; gap: 2px 8px; align-items: center; padding: 10px 0; border: 0; margin: 0; min-width: 0; }
/* A legend does not take part in the grid: float takes it into the row */
legend.lbl { float: left; padding: 0; }
.lbl { grid-area: lbl; font-size: 14px; }
.hint { grid-area: hint; font-size: 13px; color: var(--ui-muted); }
.ctl { grid-area: ctl; display: flex; justify-content: flex-end; margin-left: 8px; }
/* On the phone the segments go below the label and the hint gets the full width */
@media (max-width: 760px) {
  fieldset.row { grid-template: 'lbl reset' 'hint hint' 'ctl ctl' / auto 1fr; }
  fieldset.row .ctl { justify-content: flex-start; margin: 6px 0 0; }
}
/* Choices are a joined switch (.btn-group.switch, app.css); the radio input covers its label unseen */
.seg input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
.seg label:has(input:focus-visible) { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
/* A switch is a thing, not a person: rounded square track and knob instead of a pill */
input.switch { appearance: none; width: 34px; height: 20px; border-radius: var(--ui-r-m); background: var(--ui-border-strong); position: relative; cursor: pointer; margin: 0; border: 0; transition: background var(--ui-fast); }
input.switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: var(--ui-r-s); background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform var(--ui-dur-base) var(--ui-ease-snap); }
input.switch:checked { background: var(--ui-accent); }
input.switch:checked::after { transform: translateX(14px); }
input.switch:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
.reset { grid-area: reset; justify-self: start; padding: 0 2px; border: 0; background: none; color: var(--ui-accent); font: inherit; font-size: 13px; cursor: pointer; border-radius: var(--ui-r-s); }
.reset:hover { text-decoration: underline; }
.reset:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
.err { margin: 0; padding: 8px 16px; color: var(--ui-danger); font-size: 13px; }
footer { background: var(--ui-surface); padding: 8px 16px; font-size: 13px; color: var(--ui-muted); }
footer code { font-size: 12px; }
</style>
