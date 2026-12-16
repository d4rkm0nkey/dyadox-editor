<script setup lang="ts">
// Broken links (click on the counter in the sidebar): all broken links grouped by page.
// An entry jumps to the place, the buttons below repair with one click (ui/linkFix.ts).
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import Icon from './Icon.vue';
import { state, brokenLinks, getCached, type LinkRef } from '../core/store';
import { lineCol } from '../core/linkCheck';
import { titleOf } from '../core/search';
import { ext } from '../core/paths';
import { toggleLinkPanel, fixesFor, openLinkAt, problemText } from './linkFix';
import { registerFocuser, focusRegion } from './regions';
import { compareText } from '../core/i18n/docLang';

const root = ref<HTMLElement | null>(null);

interface Item { link: LinkRef; line: number; col: number }
interface Page { path: string; title: string; dir: string; items: Item[] }

const all = computed(() => { void state.version; void state.files; return brokenLinks(); });
const pages = computed<Page[]>(() => {
  const by = new Map<string, Item[]>();
  for (const l of all.value) {
    const { line, column } = lineCol(getCached(l.from) ?? '', l.start);
    by.set(l.from, [...(by.get(l.from) ?? []), { link: l, line, col: column }]);
  }
  return [...by.entries()].sort(([a], [b]) => compareText(a, b)).map(([path, items]) => ({
    path, title: titleOf(path), dir: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '', items,
  }));
});
const total = computed(() => pages.value.reduce((n, p) => n + p.items.length, 0));
const fixes = (l: LinkRef) => fixesFor(l, all.value);

function close() {
  toggleLinkPanel(false);
  focusRegion('editor');
}

function focusFirst() {
  const b = root.value?.querySelector<HTMLElement>('.txt, .icon');
  b?.focus();
  return !!b;
}
const unreg = registerFocuser('links', focusFirst);
onBeforeUnmount(unreg);
onMounted(focusFirst);
</script>

<template>
  <aside ref="root" class="blp" data-region="links" :aria-label="t('ui.brokenLinksTitle')" @keydown.esc.stop.prevent="close">
    <header class="head">
      <span class="title"><Icon name="warn" :size="15" />{{ t('ui.brokenLinksTitle') }}</span>
      <span class="cnt">{{ total }}</span>
      <span class="spacer" />
      <button class="icon" :title="t('ui.closeEsc')" @click="close"><Icon name="x" :size="15" /></button>
    </header>
    <div class="list" role="list">
      <section v-for="p in pages" :key="p.path" class="page" role="listitem">
        <div class="ph">
          <Icon :name="ext(p.path) === '.viz' ? 'chart' : 'file-text'" :size="14" />
          <b>{{ p.title }}</b><span class="dir">{{ p.dir }}</span>
          <span class="spacer" />
          <span class="cnt">{{ p.items.length }}</span>
        </div>
        <div v-for="it in p.items" :key="it.link.start" class="m">
          <button class="txt" :title="t('ui.brokenLinksOpenAt', { line: it.line, col: it.col })" @click="openLinkAt(it.link)">
            <span class="ln">{{ t('ui.brokenLinksLine', { line: it.line }) }}</span>
            <span class="body">
              <code>{{ it.link.raw }}</code>
              <span class="why">{{ problemText(it.link) }}</span>
            </span>
          </button>
          <div class="fixes">
            <button v-for="f in fixes(it.link)" :key="f.key" class="fix" :class="f.key" :title="f.detail" @click="f.run()">
              <Icon :name="f.icon" :size="13" />{{ f.label }}
            </button>
          </div>
        </div>
      </section>
      <p v-if="!total" class="none"><Icon name="check" :size="15" /> {{ t('ui.brokenLinksNone') }}</p>
      <p v-else class="none small">{{ t('ui.brokenLinksCi') }} <code>dyadox check</code></p>
    </div>
  </aside>
</template>

<style scoped>
/* A side panel lies on the frame beside the sheet, without a line */
.blp { display: flex; flex-direction: column; min-height: 0; background: var(--ui-frame); font-size: 13px; }
.head { display: flex; align-items: center; gap: 6px; padding: 8px 10px 8px 12px; min-height: 46px; }
.title { font-weight: 600; display: inline-flex; align-items: center; gap: 6px; color: var(--ui-warn); }
.spacer { flex: 1; }
.icon { border: 0; background: none; cursor: pointer; color: var(--ui-muted); border-radius: var(--ui-r-m); width: 26px; height: 26px; display: grid; place-items: center; flex: none; }
.icon:hover { background: var(--ui-hover); color: var(--ui-text); }
.cnt { background: var(--ui-well); border-radius: var(--ui-r-s); padding: 0 6px; font-size: 12px; font-weight: 600; color: var(--ui-muted); }
.list { flex: 1; overflow: auto; padding: 4px 6px 12px; }
.page { margin-top: 8px; }
.ph { display: flex; align-items: center; gap: 5px; padding: 2px 6px; }
.ph b { font-weight: 600; white-space: nowrap; }
.dir { color: var(--ui-muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.m { padding: 2px 4px 4px 18px; }
.txt { display: flex; gap: 6px; border: 0; background: none; cursor: pointer; text-align: left; padding: 3px 4px; border-radius: var(--ui-r-m); width: 100%; color: var(--ui-text); }
.txt:hover, .txt:focus-visible { background: var(--ui-hover); }
.ln { color: var(--ui-muted); font-size: 12px; font-family: var(--ui-font-mono); min-width: 34px; white-space: nowrap; text-align: right; font-variant-numeric: tabular-nums; padding-top: 2px; }
.body { display: flex; flex-direction: column; min-width: 0; }
.body code { font-family: var(--ui-font-mono); font-size: 12px; text-decoration: line-through wavy var(--ui-danger); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.why { font-size: 13px; color: var(--ui-muted); }
.fixes { display: flex; flex-wrap: wrap; gap: 2px 4px; padding-left: 44px; }
.fix { display: inline-flex; align-items: center; gap: 4px; border: 0; background: none; color: var(--ui-muted); cursor: pointer; font-size: 13px; padding: 2px 5px; border-radius: var(--ui-r-m); }
.fix:hover { background: var(--ui-hover); color: var(--ui-text); }
.fix.suggest { color: var(--ui-accent); font-weight: 600; }
.none { color: var(--ui-muted); padding: 8px; font-size: 13px; display: flex; align-items: center; gap: 6px; }
.none.small { font-size: 13px; color: var(--ui-muted); }
</style>
