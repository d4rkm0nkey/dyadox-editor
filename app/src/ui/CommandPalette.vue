<script setup lang="ts">
import Icon from './Icon.vue';
import StatusDot from './StatusDot.vue';
// One input field for everything (as in VS Code):
//   text  → open pages and views, below them hits in the text (full-text search, core/search.ts)
//   >     → commands
//   # @   → headings of the current page (# as in Markdown, @ as in VS Code)
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { single } from '../core/single';
import { ui, allCommands, hasHandler, canRun, runCommand, bindingsOf, pushModal, recent, recentFiles, mac } from '../core/commands';
import { SCOPE_NAMES } from '../core/commandDefs';
import { fuzzyScore } from '../core/keys';
import { state, getCached } from '../core/store';
import { createPage } from '../core/ops';
import { nav, openFile, popTo, pageNameOf } from './nav';
import { ext, stem } from '../core/paths';
import { liveIndex } from '../core/liveSearch';
import { parseQuery, inSubtree, type Hit } from '../core/search';
import { openHit, specFinder } from './searchJump';
import { host, type HostSearchHit } from './host';
import Kbd from './Kbd.vue';
import { t, getLocale } from '../core/i18n';
import { compareText } from '../core/i18n/docLang';

/** `opens`: opens something new → do not return the focus, the new editor takes it. `stay`: the palette stays open */
interface Item {
  key: string; label: string; detail?: string; icon?: string; binding?: string; opens?: boolean; stay?: boolean; run: () => void | Promise<void>;
  /** Heading of the group the entry belongs to */
  section?: string;
  /** Excerpt with marked matches (as parts: [text, marked?]) */
  excerpt?: [string, boolean][];
  /** Status of a decision (dot) and file of a page (second line) */
  status?: string;
  file?: string;
}

const p = ui.palette!;
const query = ref(p.initial);
const active = ref(0);
const input = ref<HTMLInputElement | null>(null);
const list = ref<HTMLElement | null>(null);
const popModal = pushModal('palette');
onBeforeUnmount(popModal);

const mode = computed(() => (p.pick ? 'pick' : query.value.startsWith('>') ? 'cmd' : /^[#@]/.test(query.value) ? 'heading' : 'file'));
const q = computed(() => (mode.value === 'file' || mode.value === 'pick' ? query.value : query.value.slice(1)).trim());

const placeholder = computed(() => ({
  file: t('ui.paletteSearchFiles'),
  cmd: t('ui.paletteSearchCommand'),
  heading: t('ui.paletteSearchHeading'),
  pick: p.pick?.placeholder ?? '',
}[mode.value]));

function rank<T>(items: T[], text: (t: T) => string, boost: (t: T) => number = () => 0): T[] {
  if (!q.value) return items;
  return rankBy(q.value, items, text, boost);
}
function rankBy<T>(query: string, items: T[], text: (t: T) => string, boost: (t: T) => number = () => 0): T[] {
  return items
    .map((it) => ({ it, s: fuzzyScore(query, text(it)) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s + boost(b.it) - (a.s + boost(a.it)))
    .map((x) => x.it);
}

// --- Pages ---------------------------------------------------------------------------------
const ICON: Record<string, string> = { '.md': 'file-text', '.viz': 'chart', '.css': 'palette', '.json': 'file-code', '.yaml': 'blocks' };
/** Only the words of the query (without -word, in:, type:, OR) for comparison with file names */
const nameQuery = computed(() => q.value.split(/\s+/).filter((w) => w && w !== 'OR' && !w.startsWith('-') && !/^(in|typ|type):/i.test(w)).join(' ').replace(/"/g, ''));
function fileItems(): Item[] {
  const pq = parseQuery(q.value);
  let files = state.files.filter((f) => f.type === 'file' && !f.path.endsWith('/layout.json')).map((f) => f.path);
  if (pq.within.length) files = files.filter((f) => pq.within.some((w) => inSubtree(f, w)));
  if (pq.type) files = files.filter((f) => ext(f) === `.${pq.type}`);
  const order = (f: string) => (ext(f) === '.md' ? 0 : ext(f) === '.viz' ? 1 : 2);
  let sorted: string[];
  if (!q.value) {
    const rec = recentFiles().filter((f) => files.includes(f));
    sorted = [...rec, ...files.filter((f) => !rec.includes(f)).sort((a, b) => order(a) - order(b) || compareText(a, b))];
  } else {
    sorted = nameQuery.value ? rankBy(nameQuery.value, files, (f) => `${ext(f) === '.md' ? pageNameOf(f).label : ''} ${stem(f)} ${f}`, (f) => (2 - order(f)) * 3) : files.sort((a, b) => order(a) - order(b) || compareText(a, b));
  }
  // With search text: a few title hits on top, below them the hits in the text
  return sorted.slice(0, q.value ? 6 : 60).map((f) => {
    const dir = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '';
    const page = ext(f) === '.md' ? pageNameOf(f) : null;
    return { key: f, label: page?.label ?? f.split('/').pop()!, status: page?.status, file: page ? f : undefined, detail: page ? undefined : dir, icon: ICON[ext(f)] ?? 'paperclip', opens: true, run: () => openFile(f), section: q.value ? t('ui.paletteSectionTitle') : undefined };
  });
}

// --- Hits of the embedding page (ui/host.ts), e.g. other documentations -----------------------
// A synchronous search answers at once; a promise (a search on a server) is asked for after a pause in typing, and
// only the answer to the latest query counts.
const HOST_PAUSE_MS = 120;
const hostHits = shallowRef<HostSearchHit[]>([]);
const hostPending = ref(false);
/** Whether the page's search answered with a promise: then the next queries wait for a pause in typing */
let hostAsync = false;
let hostAsked = 0;
let hostTimer: ReturnType<typeof setTimeout> | undefined;
function takeHost(ask: number, answer: HostSearchHit[] | Promise<HostSearchHit[]>): void {
  if (!(answer instanceof Promise)) { hostHits.value = answer; hostPending.value = false; return; }
  hostAsync = true;
  answer
    .then((hits) => { if (ask === hostAsked) hostHits.value = hits; }, () => { if (ask === hostAsked) hostHits.value = []; })
    .finally(() => { if (ask === hostAsked) hostPending.value = false; });
}
function askHost(text: string): void {
  clearTimeout(hostTimer);
  const ask = ++hostAsked;
  const search = host.search;
  if (!text || !search || mode.value !== 'file') { hostHits.value = []; hostPending.value = false; return; }
  if (!hostAsync) { takeHost(ask, search(text)); return; }
  hostPending.value = true;
  hostTimer = setTimeout(() => takeHost(ask, search(text)), HOST_PAUSE_MS);
}
watch(q, (text) => askHost(text), { immediate: true });
onBeforeUnmount(() => { clearTimeout(hostTimer); hostAsked++; });
function hostItems(): Item[] {
  if (!q.value) return [];
  return hostHits.value.slice(0, 8).map((h) => ({
    key: `host:${h.id}`, label: h.label, detail: h.detail, icon: h.icon ?? 'arrow-up-right', opens: true, section: h.section, excerpt: h.excerpt, run: async () => { await h.run(); },
  }));
}

// --- In the text (full-text search) --------------------------------------------------------
/** Split an excerpt into parts: [text, marked?] */
function parts(text: string, marks: [number, number][]): [string, boolean][] {
  const out: [string, boolean][] = [];
  let pos = 0;
  for (const [a, b] of marks) {
    if (a > pos) out.push([text.slice(pos, a), false]);
    out.push([text.slice(a, b), true]);
    pos = b;
  }
  if (pos < text.length) out.push([text.slice(pos), false]);
  return out;
}
function textItems(): Item[] {
  if (!q.value || q.value.length < 2) return [];
  const idx = liveIndex();
  const hits: Hit[] = idx.searchPages(q.value, 15, 3, { mode: 'all' });
  if (!hits.length) return [];
  const find = specFinder(idx.highlight(q.value));
  return hits.map((h) => {
    const where = [...h.headings, ...(h.element ? [h.element.name] : [])].join(' › ');
    const dir = h.path.includes('/') ? h.path.slice(0, h.path.lastIndexOf('/')) : '';
    return {
      key: `t:${h.path}:${h.match?.line ?? h.line}:${h.element?.name ?? ''}`,
      label: ext(h.path) === '.md' ? pageNameOf(h.path).label : h.title,
      detail: [where, dir && !where ? dir : ''].filter(Boolean).join(' · ') || (h.block ? t('ui.paletteDiagram') : ''),
      icon: h.block || ext(h.path) === '.viz' ? 'chart' : 'file-text',
      opens: true,
      section: t('ui.paletteSectionText'),
      excerpt: h.match ? parts(h.match.excerpt, h.match.marks) : undefined,
      run: () => openHit(h, find),
    };
  });
}

/** Nothing found: create the page, or look among the commands */
function offerItems(): Item[] {
  const name = nameQuery.value;
  const section = t('ui.paletteNothingFound');
  return [
    ...(single.value ? [] : [{ key: 'new', label: t('ui.paletteCreatePage', { name }), icon: 'file-plus', opens: true, section, run: async () => openFile(await createPage('', name)) }]),
    { key: 'cmd', label: t('ui.paletteSearchCommands'), icon: 'command', stay: true, section, run: () => { query.value = `>${q.value}`; } },
  ];
}

// --- Commands ------------------------------------------------------------------------------
function cmdItems(): Item[] {
  const defs = allCommands().filter((d) => d.palette !== false && hasHandler(d.id) && p.scopes.includes(d.scope ?? 'global') && canRun(d.id));
  let sorted: typeof defs;
  if (!q.value) {
    const r = recent.commands;
    sorted = [...defs].sort((a, b) => {
      const ra = r.indexOf(a.id), rb = r.indexOf(b.id);
      if (ra !== rb) return (ra < 0 ? 999 : ra) - (rb < 0 ? 999 : rb);
      return a.category.localeCompare(b.category, getLocale()) || a.title.localeCompare(b.title, getLocale());
    });
  } else sorted = rank(defs, (d) => `${d.category}: ${d.title}`);
  return sorted.map((d) => ({
    key: d.id,
    label: d.title,
    detail: d.scope && d.scope !== 'global' ? `${d.category} · ${SCOPE_NAMES[d.scope] ?? d.scope}` : d.category,
    binding: bindingsOf(d.id)[0],
    run: () => { runCommand(d.id); },
  }));
}

// --- Headings --------------------------------------------------------------------------------
const page = computed(() => {
  const b = nav.stack[0];
  return b && b.kind === 'page' ? b.file : undefined;
});
function headingItems(): Item[] {
  if (!page.value) return [];
  const text = getCached(page.value) ?? '';
  const out: { line: number; level: number; title: string }[] = [];
  let fence = false;
  text.split('\n').forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    const m = !fence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l);
    if (m) out.push({ line: i + 1, level: m[1].length, title: m[2] });
  });
  return rank(out, (h) => h.title).map((h) => ({
    key: `h${h.line}`,
    label: `${'  '.repeat(h.level - 1)}${h.title}`,
    detail: t('ui.paletteLine', { line: h.line }),
    icon: `H${h.level}`,
    run: async () => {
      if (nav.stack.length > 1) { popTo(0); await nextTick(); await nextTick(); }
      runCommand('md.gotoLine', h.line);
    },
  }));
}

function pickItems(): Item[] {
  return rank(p.pick!.items, (it) => `${it.label} ${it.detail ?? ''}`).map((it) => ({ ...it, run: async () => { await it.run(); } }));
}

const found = computed<Item[]>(() => {
  switch (mode.value) {
    case 'pick': return pickItems();
    case 'cmd': return cmdItems();
    case 'heading': return headingItems();
    default: return [...fileItems(), ...hostItems(), ...textItems()];
  }
});
/** Search without hits: offers instead, and the query syntax below them */
const noHits = computed(() => mode.value === 'file' && !!q.value && !found.value.length && !hostPending.value);
const items = computed(() => (noHits.value && nameQuery.value ? offerItems() : found.value));
watch(query, () => { active.value = 0; });
watch(active, async () => {
  await nextTick();
  list.value?.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
});

const empty = computed(() => {
  if (mode.value === 'heading' && !page.value) return t('ui.paletteNoPage');
  return t('ui.paletteNothingFound');
});

function close(restore = true) {
  const back = p.returnFocus;
  ui.palette = null;
  if (restore && back instanceof HTMLElement) back.focus();
}

async function choose(it: Item | undefined) {
  if (!it) return;
  if (it.stay) return it.run();
  close(!it.opens);
  // The palette fades out and keeps the focus meanwhile: release it, so that the editor that opens takes it (as the
  // file tree does on Enter); otherwise the focus ends up nowhere once the palette is gone
  if (it.opens) (document.activeElement as HTMLElement | null)?.blur();
  await nextTick();
  await it.run();
}

function onKey(e: KeyboardEvent) {
  const mod = mac ? e.metaKey : e.ctrlKey;
  if (e.key === 'ArrowDown') { e.preventDefault(); active.value = Math.min(items.value.length - 1, active.value + 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); active.value = Math.max(0, active.value - 1); }
  else if (e.key === 'PageDown') { e.preventDefault(); active.value = Math.min(items.value.length - 1, active.value + 8); }
  else if (e.key === 'PageUp') { e.preventDefault(); active.value = Math.max(0, active.value - 8); }
  else if (e.key === 'Enter') { e.preventDefault(); choose(items.value[active.value]); }
  else if (e.key === 'Escape') { e.preventDefault(); close(); }
  else if (e.key === 'Tab') e.preventDefault();
  else if (mod && e.key.toLowerCase() === 'p' && !p.pick) { e.preventDefault(); query.value = e.shiftKey ? '>' : ''; }
}

onMounted(() => { input.value?.focus(); });
</script>

<template>
  <div class="sd-overlay" @mousedown.self="close()">
    <div class="pal" role="dialog" :aria-label="t('ui.paletteLabel')">
      <input ref="input" v-model="query" class="q" :placeholder="placeholder" spellcheck="false" autocomplete="off"
        role="combobox" aria-expanded="true" aria-controls="sd-pal-list" :aria-activedescendant="items[active] ? `sd-pal-${active}` : undefined" @keydown="onKey" />
      <ul id="sd-pal-list" ref="list" class="list" role="listbox">
        <template v-for="(it, i) in items" :key="it.key">
          <li v-if="it.section && (i === 0 || items[i - 1].section !== it.section)" class="grp" role="presentation">{{ it.section }}</li>
          <li :id="`sd-pal-${i}`" role="option" :aria-selected="i === active" :class="{ on: i === active }"
            @mousemove="active = i" @click="choose(it)">
            <div class="row">
              <span v-if="it.icon" class="ic"><Icon :name="it.icon" /></span>
              <span v-else-if="it.status" class="ic"><StatusDot :status="it.status" /></span>
              <StatusDot v-if="it.icon && it.status" :status="it.status" />
              <span class="lbl">{{ it.label }}</span>
              <span v-if="it.detail" class="det">{{ it.detail }}</span>
              <span class="sp" />
              <Kbd v-if="it.binding" :binding="it.binding" />
            </div>
            <div v-if="it.file" class="ex">{{ it.file }}</div>
            <div v-if="it.excerpt" class="ex"><template v-for="(pt, k) in it.excerpt" :key="k"><mark v-if="pt[1]">{{ pt[0] }}</mark><template v-else>{{ pt[0] }}</template></template></div>
          </li>
        </template>
        <li v-if="!items.length" class="none">{{ empty }}</li>
        <li v-if="noHits" class="none syn" :title="t('ui.paletteSyntaxTitle')">{{ t('ui.paletteSyntax') }}</li>
      </ul>
      <div class="foot">
        <span><kbd>↑</kbd><kbd>↓</kbd> {{ t('ui.paletteKeySelect') }}</span>
        <span><kbd>Enter</kbd> {{ mode === 'pick' ? t('ui.paletteKeyChoose') : t('ui.paletteKeyOpen') }}</span>
        <span><kbd>Esc</kbd> {{ t('ui.paletteKeyClose') }}</span>
        <span class="sp" />
        <template v-if="mode !== 'pick'">
        <span :class="{ on: mode === 'file' }">{{ t('ui.palettePages') }}</span>
        <span :class="{ on: mode === 'cmd' }"><kbd>&gt;</kbd> {{ t('ui.paletteCommands') }}</span>
        <span :class="{ on: mode === 'heading' }"><kbd>#</kbd> {{ t('ui.paletteHeadings') }}</span>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sd-overlay { position: fixed; inset: 0; z-index: 900; background: var(--ui-scrim); display: flex; justify-content: center; align-items: flex-start; padding-top: 12vh; animation: sd-fade var(--ui-dur-base) var(--ui-ease-snap); }
.pal { width: min(640px, calc(100vw - 32px)); background: var(--ui-raised); border-radius: var(--ui-r-l); box-shadow: var(--ui-shadow-2); animation: sd-pop var(--ui-dur-base) var(--ui-ease-snap); transform-origin: top; display: flex; flex-direction: column; max-height: 70vh; overflow: hidden; }
.q { border: 0; border-bottom: 1px solid var(--ui-border); border-radius: 0; padding: 14px 18px; font-size: 16px; box-shadow: none; background: transparent; }
.q:focus { outline: none; box-shadow: none; }
.list { list-style: none; margin: 0; padding: 6px; overflow: auto; flex: 1; }
.list li { display: flex; flex-direction: column; justify-content: center; padding: 6px 10px; border-radius: var(--ui-r-m); cursor: pointer; min-height: 34px; position: relative; }
/* Chosen entry: a well with a bar before it */
.list li.on { background: var(--ui-well); }
.list li.on::before { content: ''; position: absolute; left: 2px; top: 50%; width: 4px; height: 16px; margin-top: -8px; border-radius: 2px; background: var(--ui-accent); }
.row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.list li.grp { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--ui-muted); min-height: 0; padding: 8px 10px 4px; cursor: default; }
.ex { margin-left: 30px; margin-top: 2px; font-size: 13px; color: var(--ui-muted); line-height: 1.4; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.ex mark { background: var(--ui-badge); color: var(--ui-text); padding: 0 1px; }
.list li.syn { color: var(--ui-muted); font-size: 13px; min-height: 0; padding-top: 10px; }
.ic { width: 20px; display: grid; place-items: center; font-size: 12px; color: var(--ui-muted); font-weight: 600; flex: none; }
.list li.on .ic { color: var(--ui-text); }
.lbl { white-space: pre; overflow: hidden; text-overflow: ellipsis; }
.det { color: var(--ui-muted); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.sp { flex: 1; }
.none { color: var(--ui-muted); cursor: default !important; }
.foot { flex: none; display: flex; gap: 14px; padding: 8px 14px; background: var(--ui-surface); font-size: 13px; color: var(--ui-muted); white-space: nowrap; overflow: hidden; }
.foot .on { color: var(--ui-text); font-weight: 600; }
.foot kbd { margin-right: 2px; }
</style>
