<script setup lang="ts">
// Search & replace across all pages (Ctrl+Shift+F): lists all matches per page with a preview of the
// replacement. Single pages or places can be deselected. Replacing is a single step in the history,
// so undo reverts all files at once (transact in store.ts).
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Icon from './Icon.vue';
import { state, getCached, setText, transact } from '../core/store';
import { ext } from '../core/paths';
import { makePattern, findMatches, applyReplacements, inSubtree, titleOf, type TextMatch } from '../core/search';
import { replacePanel, closeReplacePanel, openAt, regexFinder } from './searchJump';
import { registerFocuser, focusRegion } from './regions';
import { shortcut, mac, runCommand } from '../core/commands';
import { nav } from './nav';
import { t } from '../core/i18n';
import { compareText } from '../core/i18n/docLang';

const findEl = ref<HTMLInputElement | null>(null);
const find = ref(replacePanel.find);
const replace = ref('');
const within = ref('');
const caseSensitive = ref(replacePanel.options?.caseSensitive ?? false);
const wholeWord = ref(replacePanel.options?.wholeWord ?? false);
const regex = ref(replacePanel.options?.regex ?? false);
/** deselected pages and places ("path" or "path:start") */
const off = ref(new Set<string>());
const collapsed = ref(new Set<string>());
const MAX = 5000;

/** `text`: the state the matches are based on */
interface PageResult { path: string; title: string; dir: string; matches: TextMatch[]; text: string }

// Compute the result slightly delayed so that typing stays smooth in large documentations
const results = ref<PageResult[]>([]);
const error = ref('');
const truncated = ref(false);
let timer = 0;
function compute() {
  error.value = '';
  truncated.value = false;
  let re: RegExp | null = null;
  try { re = makePattern(find.value, { caseSensitive: caseSensitive.value, wholeWord: wholeWord.value, regex: regex.value }); }
  catch (e) { error.value = (e as Error).message; }
  if (!re) { results.value = []; return; }
  const out: PageResult[] = [];
  let total = 0;
  const files = state.files.filter((f) => f.type === 'file' && (ext(f.path) === '.md' || ext(f.path) === '.viz')).map((f) => f.path)
    .filter((p) => !within.value.trim() || inSubtree(p, within.value.trim().replace(/^in:/, '')))
    .sort((a, b) => compareText(a, b));
  for (const path of files) {
    const text = getCached(path);
    if (!text) continue;
    const matches = findMatches(text, re, replace.value, regex.value, MAX - total);
    if (!matches.length) continue;
    out.push({ path, title: titleOf(path), dir: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '', matches, text });
    total += matches.length;
    if (total >= MAX) { truncated.value = true; break; }
  }
  results.value = out;
}
function schedule() {
  clearTimeout(timer);
  timer = window.setTimeout(compute, 120);
}
watch([find, replace, within, caseSensitive, wholeWord, regex], () => { off.value = new Set(); schedule(); });
watch(() => state.version, schedule);
onBeforeUnmount(() => clearTimeout(timer));

const pattern = computed(() => {
  try { return makePattern(find.value, { caseSensitive: caseSensitive.value, wholeWord: wholeWord.value, regex: regex.value }); } catch { return null; }
});
const key = (p: PageResult, m: TextMatch) => `${p.path}:${m.start}`;
const chosen = (p: PageResult, m: TextMatch) => !off.value.has(p.path) && !off.value.has(key(p, m));
const counts = computed(() => {
  let n = 0, pages = 0;
  for (const p of results.value) {
    const k = p.matches.filter((m) => chosen(p, m)).length;
    n += k;
    if (k) pages++;
  }
  return { n, pages, all: results.value.reduce((s, p) => s + p.matches.length, 0) };
});

function toggle(k: string) {
  const s = new Set(off.value);
  if (s.has(k)) s.delete(k); else s.add(k);
  off.value = s;
}
function toggleCollapse(path: string) {
  const s = new Set(collapsed.value);
  if (s.has(path)) s.delete(path); else s.add(path);
  collapsed.value = s;
}

/** Shorten the line: some text before the match, cut off the rest */
function around(m: TextMatch): { before: string; hit: string; after: string } {
  const len = m.end - m.start;
  const endCol = Math.min(m.lineText.length, m.col + len);
  const startCut = Math.max(0, m.col - 40);
  return {
    before: (startCut > 0 ? '…' : '') + m.lineText.slice(startCut, m.col).trimStart(),
    hit: m.lineText.slice(m.col, endCol) + (m.col + len > m.lineText.length ? '↵' : ''),
    after: m.lineText.slice(endCol, endCol + 80),
  };
}

function open(p: PageResult, m: TextMatch) {
  const re = pattern.value;
  openAt(p.path, m.line, re ? regexFinder(re) : null);
}

const replaceKey = computed(() => shortcut('app.undo'));
async function run(only?: PageResult) {
  const pages = (only ? [only] : results.value).filter((p) => !off.value.has(p.path));
  let n = 0, files = 0;
  await transact(() => {
    for (const p of pages) {
      const text = getCached(p.path);
      if (text === undefined) continue;
      const picked = p.matches.filter((m) => chosen(p, m));
      if (!picked.length) continue;
      // If the page has changed since the search, the positions are no longer correct
      if (text !== p.text) { state.error = t('ui.replaceChanged', { title: p.title }); continue; }
      setText(p.path, applyReplacements(text, picked));
      n += picked.length;
      files++;
    }
  });
  if (n) {
    const text = t(replace.value ? 'ui.replaceDone' : 'ui.replaceDeleted', { places: t('ui.replacePlaces', { n }), pages: t('ui.replacePages', { n: files }) });
    state.noticeAction = { text, label: t('editor.undo'), run: () => runCommand('app.undo'), step: state.undoStep };
    state.notice = text;
  }
  compute();
}

/** Deleting (replacing with nothing) is a side action and always asks first */
function askDelete() {
  nav.dialog = {
    kind: 'confirm',
    title: t('ui.replaceDeleteTitle'),
    text: t('ui.replaceDeleteText', { places: t('ui.replacePlaces', { n: counts.value.n }), pages: t('ui.replacePages', { n: counts.value.pages }) }),
    actions: [{ label: t('common.delete'), primary: true, run: () => run() }],
  };
}

function close() {
  closeReplacePanel();
  focusRegion('editor');
}

function focusFind() {
  findEl.value?.focus();
  findEl.value?.select();
  return !!findEl.value;
}
const unreg = registerFocuser('search', focusFind);
onBeforeUnmount(unreg);
watch(() => replacePanel.seq, async () => {
  if (replacePanel.find) find.value = replacePanel.find;
  const o = replacePanel.options;
  if (o) [caseSensitive.value, wholeWord.value, regex.value] = [!!o.caseSensitive, !!o.wholeWord, !!o.regex];
  await nextTick();
  focusFind();
});
onMounted(() => { focusFind(); compute(); });
</script>

<template>
  <aside class="srp" data-region="search" :aria-label="t('ui.replaceLabel')" @keydown.esc.stop.prevent="close">
    <header class="head">
      <span class="title"><Icon name="search" :size="15" />{{ t('ui.replaceTitle') }}</span>
      <span class="spacer" />
      <button class="icon" :title="t('ui.closeEsc')" @click="close"><Icon name="x" :size="15" /></button>
    </header>
    <div class="form">
      <div class="line">
        <input ref="findEl" v-model="find" :placeholder="t('ui.replaceFindPlaceholder')" spellcheck="false" :aria-label="t('common.search')" @keydown.enter.prevent="compute" />
        <div class="opts" role="group" :aria-label="t('ui.replaceOptions')">
          <button :class="{ on: caseSensitive }" :aria-pressed="caseSensitive" :title="t('ui.replaceCase')" @click="caseSensitive = !caseSensitive">Aa</button>
          <button :class="{ on: wholeWord }" :aria-pressed="wholeWord" :title="t('ui.replaceWholeWord')" @click="wholeWord = !wholeWord"><u>ab</u></button>
          <button :class="{ on: regex }" :aria-pressed="regex" :title="t('ui.replaceRegex')" @click="regex = !regex">.*</button>
        </div>
      </div>
      <input v-model="replace" :placeholder="t('ui.replaceWithPlaceholder')" spellcheck="false" :aria-label="t('ui.replaceWith')" @keydown.enter.prevent="(e) => (e.ctrlKey || e.metaKey) && replace && counts.n && run()" />
      <input v-model="within" class="small" :placeholder="t('ui.replaceWithinPlaceholder')" spellcheck="false" :aria-label="t('ui.replaceWithin')" />
      <div v-if="error" class="err">{{ error }}</div>
      <div v-else-if="find" class="sum">
        <span>{{ t('ui.replaceSummary', { hits: t('ui.replaceHits', { n: counts.all }), pages: t('ui.replacePages', { n: results.length }) }) }}<template v-if="truncated"> {{ t('ui.replaceTruncated') }}</template></span>
        <span class="spacer" />
        <button v-if="!replace && counts.n" class="mini" @click="askDelete">{{ t('ui.replaceDeleteButton') }}</button>
        <button class="primary" :disabled="!replace || !counts.n" :title="t('ui.replaceRunTitle', { mod: mac ? '⌘' : t('ui.keyCtrl'), key: replaceKey })" @click="run()">
          {{ counts.n === counts.all ? t('ui.replaceAllButton') : t('ui.replaceNButton', { n: counts.n }) }}
        </button>
      </div>
    </div>
    <div class="list" role="list">
      <section v-for="p in results" :key="p.path" class="page" role="listitem">
        <div class="ph">
          <input type="checkbox" :checked="!off.has(p.path)" :title="off.has(p.path) ? t('ui.replaceIncludePage') : t('ui.replaceSkipPage')" @change="toggle(p.path)" />
          <button class="tog" :aria-expanded="!collapsed.has(p.path)" @click="toggleCollapse(p.path)">
            <Icon :name="collapsed.has(p.path) ? 'chevron-right' : 'chevron-down'" :size="13" />
            <Icon :name="ext(p.path) === '.viz' ? 'chart' : 'file-text'" :size="14" />
            <b>{{ p.title }}</b><span class="dir">{{ p.dir }}</span>
          </button>
          <span class="cnt">{{ p.matches.length }}</span>
          <button class="mini" :disabled="!replace || off.has(p.path)" :title="t('ui.replaceOnlyPage')" @click="run(p)">{{ t('ui.replaceButton') }}</button>
        </div>
        <template v-if="!collapsed.has(p.path)">
          <div v-for="m in p.matches" :key="m.start" class="m" :class="{ dim: !chosen(p, m) }">
            <input type="checkbox" :checked="chosen(p, m)" :disabled="off.has(p.path)" :title="t('ui.replaceThisPlace')" @change="toggle(key(p, m))" />
            <button class="txt" :title="t('ui.brokenLinksOpenLine', { line: m.line })" @click="open(p, m)">
              <span class="ln">{{ m.line }}</span>
              <span class="ctx">{{ around(m).before }}<template v-if="replace"><del>{{ around(m).hit }}</del><ins>{{ m.replacement }}</ins></template><mark v-else>{{ around(m).hit }}</mark>{{ around(m).after }}</span>
            </button>
          </div>
        </template>
      </section>
      <p v-if="find && !error && !results.length" class="none">{{ t('ui.replaceNoHits') }}</p>
      <p v-if="!find" class="none">{{ t('ui.replaceIntro') }}</p>
    </div>
  </aside>
</template>

<style scoped>
.srp { display: flex; flex-direction: column; min-height: 0; border-left: 1px solid var(--ui-border); background: var(--ui-side); font-size: 13px; }
.head { display: flex; align-items: center; gap: 4px; padding: 8px 10px 8px 12px; border-bottom: 1px solid var(--ui-border); min-height: 40px; }
.title { font-weight: 600; display: inline-flex; align-items: center; gap: 6px; }
.spacer { flex: 1; }
.icon { border: 0; background: none; cursor: pointer; color: var(--ui-muted); border-radius: var(--ui-r-s); width: 26px; height: 26px; display: grid; place-items: center; flex: none; }
.icon:hover { background: var(--ui-hover); color: var(--ui-text); }
.form { display: flex; flex-direction: column; gap: 6px; padding: 10px 12px; border-bottom: 1px solid var(--ui-border); }
.form input { font-size: 13px; }
.form input.small { font-size: 12px; }
.line { display: flex; gap: 4px; align-items: center; }
.line input { flex: 1; min-width: 0; }
.opts { display: flex; gap: 2px; }
.opts button { border: 1px solid transparent; background: none; border-radius: var(--ui-r-s); padding: 2px 5px; font-size: 12px; cursor: pointer; color: var(--ui-muted); font-family: var(--ui-font-mono); }
.opts button:hover { background: var(--ui-hover); }
.opts button.on { background: var(--ui-active); color: var(--ui-accent); border-color: color-mix(in srgb, var(--ui-accent) 30%, transparent); }
.sum { display: flex; align-items: center; gap: 6px; color: var(--ui-muted); font-size: 12px; }
.primary { border: 0; background: var(--ui-accent); color: var(--ui-on-accent); border-radius: var(--ui-r-s); padding: 4px 10px; cursor: pointer; font-size: 12.5px; }
.primary:disabled { background: var(--ui-hover); color: var(--ui-muted); cursor: default; }
.err { color: var(--ui-danger); font-size: 12px; }
.list { flex: 1; overflow: auto; padding: 4px 6px 12px; }
.page { margin-top: 6px; }
.ph { display: flex; align-items: center; gap: 4px; padding: 2px 4px; }
.ph input, .m input { width: auto; margin: 0; flex: none; }
.tog { display: flex; align-items: center; gap: 4px; border: 0; background: none; cursor: pointer; padding: 2px; min-width: 0; flex: 1; text-align: left; color: var(--ui-text); }
.tog b { font-weight: 600; white-space: nowrap; }
.dir { color: var(--ui-faint); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cnt { background: var(--ui-hover); border-radius: var(--ui-r-m); padding: 0 6px; font-size: 11px; color: var(--ui-muted); }
.mini { border: 0; background: none; color: var(--ui-accent); cursor: pointer; font-size: 11.5px; padding: 2px 4px; border-radius: var(--ui-r-s); }
.mini:hover:not(:disabled) { background: var(--ui-hover); }
.mini:disabled { opacity: .4; cursor: default; }
.m { display: flex; align-items: flex-start; gap: 4px; padding: 0 4px 0 22px; }
.m.dim .ctx { opacity: .45; }
.txt { display: flex; gap: 6px; border: 0; background: none; cursor: pointer; text-align: left; padding: 3px 4px; border-radius: var(--ui-r-s); min-width: 0; flex: 1; color: var(--ui-text); }
.txt:hover { background: var(--ui-hover); }
.ln { color: var(--ui-faint); font-size: 11px; min-width: 22px; text-align: right; font-variant-numeric: tabular-nums; padding-top: 1px; }
.ctx { font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
del { background: color-mix(in srgb, var(--ui-danger) 16%, transparent); text-decoration: line-through; color: var(--ui-text); }
ins { background: color-mix(in srgb, var(--ui-success) 18%, transparent); text-decoration: none; }
mark { background: var(--ui-badge); color: var(--ui-text); border-radius: 2px; }
.none { color: var(--ui-muted); padding: 8px; font-size: 12.5px; }
</style>
