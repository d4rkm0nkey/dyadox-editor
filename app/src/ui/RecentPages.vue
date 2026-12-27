<script setup lang="ts">
// Recently opened pages as cards with a short preview, shown when no page is open (e.g. right after starting).
// The most recent card has the focus: arrows choose, Enter opens, Esc goes to the page tree.
import { computed, nextTick, onMounted, ref } from 'vue';
import { recentFiles } from '../core/commands';
import { getCached, getText, hasFile, state } from '../core/store';
import { summaryOf } from '../core/printDoc';
import { dirname, isPage } from '../core/paths';
import { openFile, pageNameOf } from './nav';
import { focusRegion } from './regions';
import Kbd from './Kbd.vue';
import Icon from './Icon.vue';
import { t } from '../core/i18n';

const MAX = 6;

const files = computed(() => {
  void state.version; // pages deleted or renamed meanwhile drop out
  return recentFiles().filter((f) => isPage(f) && hasFile(f)).slice(0, MAX);
});
const cards = computed(() => files.value.map((file) => {
  const text = getCached(file);
  const dir = dirname(file);
  return { file, title: pageNameOf(file).label, dir: dir === '.' ? '' : dir, summary: text === undefined ? '' : summaryOf(text) };
}));

const active = ref(0);
const grid = ref<HTMLElement | null>(null);
const buttons = () => [...(grid.value?.querySelectorAll<HTMLElement>('.card') ?? [])];

function focusCard(i: number) {
  active.value = Math.max(0, Math.min(cards.value.length - 1, i));
  buttons()[active.value]?.focus();
}

/** Cards per row, for up and down. */
function columns(): number {
  const list = buttons();
  const top = list[0]?.offsetTop;
  const n = list.findIndex((b) => b.offsetTop !== top);
  return n < 0 ? list.length : n;
}

function onKey(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns(), ArrowUp: -columns() };
  if (e.key in step) {
    e.preventDefault();
    focusCard(active.value + step[e.key]);
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    focusCard(e.key === 'Home' ? 0 : cards.value.length - 1);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    focusRegion('tree');
  }
}

onMounted(async () => {
  // Load the texts for the previews (in parallel; a page that cannot be read just has none)
  await Promise.all(files.value.map((f) => getText(f).catch(() => '')));
  await nextTick();
  // Start with the most recent page, unless the focus is already somewhere (search, dialog …)
  const a = document.activeElement;
  if (!a || a === document.body) focusCard(0);
});
</script>

<template>
  <section v-if="cards.length" class="recent" :aria-label="t('ui.recentTitle')">
    <h2>{{ t('ui.recentTitle') }}</h2>
    <div ref="grid" class="grid" @keydown="onKey">
      <button v-for="(c, i) in cards" :key="c.file" type="button" class="card" :tabindex="i === active ? 0 : -1"
        :data-focus-default="i === active ? '' : undefined" @focus="active = i" @click="openFile(c.file)">
        <span class="title"><Icon name="file-text" :size="15" /><span>{{ c.title }}</span></span>
        <span v-if="c.dir" class="dir">{{ c.dir }}</span>
        <span class="summary">{{ c.summary }}</span>
      </button>
    </div>
    <p class="keys">
      <Kbd binding="ArrowLeft" /><Kbd binding="ArrowRight" /><Kbd binding="ArrowUp" /><Kbd binding="ArrowDown" /> {{ t('ui.recentKeysChoose') }} ·
      <Kbd binding="Enter" /> {{ t('ui.recentKeysOpen') }} ·
      <Kbd binding="Escape" /> {{ t('ui.recentKeysTree') }}
    </p>
  </section>
</template>

<style scoped>
.recent { width: min(760px, 100%); display: flex; flex-direction: column; gap: 10px; text-align: left; }
h2 { font-size: 13px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--ui-muted); margin: 0 2px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
.card { position: relative; display: flex; flex-direction: column; gap: 4px; min-height: 112px; padding: 12px 14px; text-align: left; cursor: pointer;
  font: inherit; color: var(--ui-text); background: var(--ui-surface); border: 1px solid var(--ui-border); border-radius: var(--ui-r-l); overflow: hidden; }
.card:hover { background: var(--ui-hover); }
/* chosen card: bar on the left, as in the palette */
.card:focus-visible { outline: none; background: var(--ui-well); border-color: var(--ui-border-strong); }
.card:focus-visible::before { content: ''; position: absolute; left: 0; top: 14px; bottom: 14px; width: 4px; border-radius: 0 2px 2px 0; background: var(--ui-accent); }
.title { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 14px; }
.title > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.title :deep(svg) { flex: none; color: var(--ui-muted); }
.dir { font-size: 12px; color: var(--ui-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.summary { font-size: 13px; color: var(--ui-muted); display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.keys { display: flex; align-items: center; justify-content: center; gap: 4px; flex-wrap: wrap; font-size: 12px; color: var(--ui-muted); margin: 4px 0 0; }
</style>
