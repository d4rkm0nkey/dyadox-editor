<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import Icon from '../../src/ui/Icon.vue';
import { applyTheme, type Theme } from '../../src/core/colorScheme';
import { bridge, type Boot, type Recent } from '../bridge';
import { td } from '../i18n';

const props = defineProps<{ boot: Boot; theme: Theme; language: string }>();

const mac = props.boot.platform === 'macos';
const keys = (k: string) => (mac ? `⌘${k.replace('Shift+', '⇧')}` : `${props.boot.language === 'de' ? 'Strg' : 'Ctrl'}+${k.replace('Shift', props.boot.language === 'de' ? 'Umschalt' : 'Shift')}`); // i18n-ok: names on the keys
const ACTIONS = [
  { what: 'open-file', icon: 'file-text', title: td('startOpenFile'), hint: td('startOpenFileHint'), keys: keys('O') },
  { what: 'open-folder', icon: 'folder', title: td('startOpenFolder'), hint: td('startOpenFolderHint'), keys: keys('Shift+O') },
  { what: 'new', icon: 'file-plus', title: td('startNew'), hint: td('startNewHint'), keys: keys('N') },
];

const recent = ref<Recent[]>(props.boot.recent);
const dragging = ref(false);
const message = ref('');
const restore = ref(props.boot.restore);
const theme = ref<Theme>(props.theme);
const list = ref<HTMLElement>();

const nameOf = (r: Recent) => r.path.split(/[\\/]/).filter(Boolean).pop() ?? r.path;

async function open(r: Recent) {
  message.value = '';
  if (!(await bridge.invoke<boolean>('open_recent', { path: r.path }))) message.value = td('startMissingOpen', { path: r.path });
}

async function forget(r: Recent, i: number) {
  recent.value = await bridge.invoke<Recent[]>('forget_recent', { path: r.path });
  await nextTick();
  focusEntry(Math.min(i, recent.value.length - 1));
}

const entries = () => [...(list.value?.querySelectorAll<HTMLElement>('.entry') ?? [])];
function focusEntry(i: number) {
  const all = entries();
  if (all.length) all[Math.max(0, Math.min(i, all.length - 1))].focus();
  else document.querySelector<HTMLElement>('.action')?.focus();
}

/** Up and down walk through the list, Delete takes an entry off it. */
function onKey(e: KeyboardEvent, r: Recent, i: number) {
  if (e.key === 'ArrowDown') focusEntry(i + 1);
  else if (e.key === 'ArrowUp') focusEntry(i - 1);
  else if (e.key === 'Home') focusEntry(0);
  else if (e.key === 'End') focusEntry(recent.value.length - 1);
  else if (e.key === 'Delete') void forget(r, i);
  else return;
  e.preventDefault();
}

const save = (key: string, value: string) => bridge.invoke('save_prefs', { kind: 'settings', patch: { [key]: value === 'auto' ? null : value } });
async function setTheme(value: Theme) {
  theme.value = value;
  applyTheme(value);
  await save('ui.theme', value);
}
/** The texts are looked up once when the window loads. */
async function setLanguage(value: string) {
  await save('ui.language', value);
  location.reload();
}

const THEMES: [Theme, string][] = [['auto', td('startThemeAuto')], ['light', td('startThemeLight')], ['dark', td('startThemeDark')]];
const LANGUAGES: [string, 'common.languageAuto' | 'common.languageEnNative' | 'common.languageDeNative'][] = [['auto', 'common.languageAuto'], ['en', 'common.languageEnNative'], ['de', 'common.languageDeNative']];

onMounted(() => {
  void bridge.listen<boolean>('drag', (over) => { dragging.value = over; });
  (entries()[0] ?? document.querySelector<HTMLElement>('.action'))?.focus({ preventScroll: true });
});
</script>

<template>
  <main class="start" :class="{ dragging }">
    <div class="sheet">
      <section class="open" aria-labelledby="start-title">
        <svg class="mark" viewBox="0 0 720 480" fill="currentColor" aria-hidden="true"><rect width="336" height="72" rx="24" /><rect x="36" y="180" width="264" height="264" rx="48" fill="none" stroke="currentColor" stroke-width="72" /><path d="M468 0H696a24 24 0 0 1 24 24V48a24 24 0 0 1-24 24H468a12 12 0 0 0-12 12V192a12 12 0 0 0 12 12H648a24 24 0 0 1 24 24V252a24 24 0 0 1-24 24H468a12 12 0 0 0-12 12V396a12 12 0 0 0 12 12H696a24 24 0 0 1 24 24V456a24 24 0 0 1-24 24H468a84 84 0 0 1-84-84V84a84 84 0 0 1 84-84Z" /></svg>
        <h1 id="start-title">{{ td('startTitle') }}</h1>
        <p class="intro">{{ td('startIntro') }}</p>
        <button v-for="a in ACTIONS" :key="a.what" class="action" @click="bridge.invoke('choose', { what: a.what })">
          <span class="tile"><Icon :name="a.icon" :size="18" /></span>
          <span class="words"><b>{{ a.title }}</b><small>{{ a.hint }}</small></span>
          <kbd>{{ a.keys }}</kbd>
        </button>
        <p class="drop">{{ td('startDrop') }}</p>
      </section>
      <section class="recent" aria-labelledby="start-recent">
        <h2 id="start-recent">{{ td('startRecent') }}</h2>
        <p v-if="message" class="message" role="alert"><Icon name="warn" :size="15" />{{ message }}</p>
        <p v-if="!recent.length" class="none">{{ td('startRecentEmpty') }}</p>
        <ul v-else ref="list">
          <li v-for="(r, i) in recent" :key="r.path">
            <button class="entry" :class="{ missing: r.missing }" :title="r.path" @click="open(r)" @keydown="onKey($event, r, i)">
              <Icon :name="r.kind === 'folder' ? 'folder' : 'file-text'" :size="16" :title="r.kind === 'folder' ? td('kindFolder') : td('kindFile')" />
              <span class="words"><b>{{ nameOf(r) }}</b><small><template v-if="r.missing">{{ td('startMissing') }} · </template><bdi>{{ r.folder }}</bdi></small></span>
            </button>
            <button class="icon-btn forget" :title="td('startForgetShort')" :aria-label="td('startForget', { name: nameOf(r) })" @click="forget(r, i)"><Icon name="x" :size="15" /></button>
          </li>
        </ul>
      </section>
    </div>
    <footer>
      <label class="restore"><input v-model="restore" type="checkbox" @change="bridge.invoke('set_restore', { on: restore })" />{{ td('startRestore') }}</label>
      <span class="spacer" />
      <div class="btn-group switch" role="group" :aria-label="td('startLanguage')">
        <button v-for="[value, key] in LANGUAGES" :key="value" :aria-pressed="language === value" @click="setLanguage(value)">{{ t(key) }}</button>
      </div>
      <div class="btn-group switch" role="group" :aria-label="td('startTheme')">
        <button v-for="[value, text] in THEMES" :key="value" :aria-pressed="theme === value" @click="setTheme(value)">{{ text }}</button>
      </div>
    </footer>
    <div v-if="dragging" class="dropping" role="status"><span><Icon name="file-plus" :size="20" />{{ td('startDropNow') }}</span></div>
  </main>
</template>

<style scoped>
.start { height: 100%; display: flex; flex-direction: column; background: var(--ui-frame); user-select: none; -webkit-user-select: none; cursor: default; }
.sheet { flex: 1; min-height: 0; margin: var(--ui-sheet-gap) var(--ui-sheet-gap) 0; border-radius: var(--ui-r-xl); background: var(--ui-sheet);
  display: grid; grid-template-columns: minmax(300px, 5fr) 6fr; overflow: hidden; }
.open { padding: 40px 36px 28px; overflow: auto; }
.mark { width: 48px; height: 32px; display: block; margin-bottom: 20px; }
h1 { font-size: 20px; line-height: 1.3; font-weight: 700; margin: 0 0 4px; }
.intro { margin: 0 0 20px; color: var(--ui-muted); }
.action { display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 12px 8px 8px; margin: 0 0 4px; border: 0; border-radius: var(--ui-r-l); background: none;
  text-align: left; cursor: pointer; transition: background var(--ui-fast); }
.action:hover { background: var(--ui-hover); }
.tile { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: var(--ui-r-m); background: var(--ui-well); }
.words { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.words b { font-weight: 600; }
.words small { font-size: 13px; line-height: 1.35; color: var(--ui-muted); }
.entry :is(b, small) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
kbd { flex: none; font: 11px var(--ui-font-mono); color: var(--ui-muted); background: var(--ui-hover); border-radius: var(--ui-r-s); padding: 2px 6px; }
.drop { margin: 20px 0 0; padding-left: 8px; font-size: 13px; color: var(--ui-muted); }
.recent { background: var(--ui-surface); padding: 28px 16px 16px; overflow: auto; }
h2 { font-size: 12px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--ui-muted); margin: 0 12px 8px; }
.none { margin: 0 12px; color: var(--ui-muted); }
.message { display: flex; gap: 8px; align-items: center; margin: 0 12px 8px; color: var(--ui-danger); overflow-wrap: anywhere; }
ul { list-style: none; margin: 0; padding: 0; }
li { position: relative; }
.entry { display: flex; align-items: center; gap: 12px; width: 100%; padding: 7px 44px 7px 12px; border: 0; border-radius: var(--ui-r-m); background: none; text-align: left; cursor: pointer;
  transition: background var(--ui-fast); }
.entry > :deep(.sd-icon) { color: var(--ui-muted); }
li:hover .entry, .entry:focus-visible { background: var(--ui-hover); }
.entry.missing b { color: var(--ui-muted); font-weight: 400; }
.forget { position: absolute; right: 8px; top: 50%; margin-top: -15px; opacity: 0; }
li:hover .forget, .forget:focus-visible, .entry:focus-visible + .forget { opacity: 1; }
:is(.action, .entry, .forget, footer button):focus-visible { outline: 2px solid var(--ui-accent); outline-offset: -2px; }
footer { display: flex; align-items: center; gap: 8px 16px; flex-wrap: wrap; padding: 10px 20px 14px; font-size: 13px; }
.spacer { flex: 1; }
.restore { display: inline-flex; align-items: center; gap: 8px; }
.restore input { margin: 0; }
.dropping { position: fixed; inset: 0; display: grid; place-items: center; background: var(--ui-scrim); pointer-events: none; }
.dropping span { display: flex; gap: 10px; align-items: center; padding: 16px 24px; font-weight: 600; border-radius: var(--ui-r-l); background: var(--ui-raised); box-shadow: var(--ui-shadow-2); }
@media (max-width: 720px) {
  .sheet { display: block; overflow: auto; border-radius: var(--ui-r-l); margin: 8px 8px 0; }
  .open { padding: 24px 16px 16px; overflow: visible; }
  .mark { margin-bottom: 12px; }
  .recent { overflow: visible; padding: 20px 8px; }
  .drop { display: none; }
  .spacer { display: none; }
}
@media (hover: none) { .forget { opacity: 1; } }
</style>
