<script setup lang="ts">
// Update of a diagram type from the catalog, in the workshop: a band with the state and, on request, the
// comparison. Unchanged copies are replaced, changed ones merged with the new version (three-way, conflicts
// chosen per region). Before writing, every usage is checked against the result.
// Concept: docs/28-diagrammtypen-aktualisieren.md.
import { computed, ref, watch } from 'vue';
import Icon from '../ui/Icon.vue';
import { getCached, state } from '../core/store';
import { types, statusOfFile, planTypeUpdate, applyTypeText, keepTypeVersion, buildTypeDef } from '../core/components';
import { setOrigin, type UpdatePlan } from '../core/catalog';
import { resolveWith, hasConflictMarkers, type MergeHunk } from '../core/merge';
import { pluginFor } from '../core/registry';
import { usagesOf } from '../core/usageIndex';
import { compareUsages, type UsageComparison } from '../core/usages';
import { openAt } from '../ui/searchJump';
import { t } from '../core/i18n';

const props = defineProps<{ file: string }>();

const status = computed(() => { void types.version; void state.version; return statusOfFile(props.file); });
const open = ref(false);
const plan = ref<UpdatePlan | null>(null);
const choices = ref<(('local' | 'theirs') | undefined)[]>([]);
const busy = ref(false);
const failed = ref('');

const kind = computed(() => status.value?.state);
const shown = computed(() => ['outdated', 'diverged', 'retired', 'clash'].includes(kind.value ?? ''));

async function compare() {
  if (!status.value) return;
  failed.value = '';
  // Markers of a merge on the command line: resolve them on the left first, then "Keep mine"
  if (hasConflictMarkers(getCached(props.file) ?? '')) { failed.value = t('diagramEditor.wsUpdateMarkers'); return; }
  try {
    plan.value = await planTypeUpdate(status.value);
    choices.value = new Array(plan.value.conflicts).fill(undefined);
    open.value = true;
  } catch (e) { failed.value = (e as Error).message; }
}
// The file changed while the comparison was open (e.g. edited on the left): compute again
watch(() => getCached(props.file), () => { if (open.value) void compare(); });

const unresolved = computed(() => choices.value.filter((c) => !c).length);
const labels = computed(() => ({ local: 'docs', theirs: `${status.value?.name}@${status.value?.latest}` }));
/** Text that would be written: the merge with the chosen sides, or the new version for unchanged copies. */
const result = computed(() => {
  const p = plan.value, s = status.value;
  if (!p || !s) return '';
  if (!p.merge) return p.text;
  return setOrigin(resolveWith(p.merge, choices.value, labels.value) + '\n', { name: s.name, version: s.latest, variant: s.variant });
});

/** Usages checked against the result (only without open conflicts). */
const check = computed<{ cmp?: UsageComparison; error?: string } | null>(() => {
  if (!plan.value || unresolved.value || !status.value) return null;
  void state.version;
  const name = status.value.localName ?? status.value.name;
  let after;
  try { after = buildTypeDef(result.value); } catch (e) { return { error: (e as Error).message }; }
  const usages = usagesOf(name).map((usage) => ({ usage, text: getCached(usage.file) ?? '' }));
  return { cmp: compareUsages(usages, pluginFor(name), after) };
});

/** Hunks for display: long unchanged runs collapsed. */
const rows = computed(() => {
  const out: ({ kind: 'same'; lines: string[]; folded: number } | Exclude<MergeHunk, { kind: 'same' }> & { index?: number })[] = [];
  let conflict = 0;
  for (const h of plan.value?.merge?.hunks ?? []) {
    if (h.kind === 'same') {
      const folded = h.lines.length > 4 ? h.lines.length - 2 : 0;
      out.push({ kind: 'same', lines: folded ? [h.lines[0], h.lines[h.lines.length - 1]] : h.lines, folded });
    } else if (h.kind === 'conflict') out.push({ ...h, index: conflict++ });
    else out.push(h);
  }
  return out;
});

async function run(fn: () => void | Promise<void>, done?: string) {
  busy.value = true;
  try { await fn(); if (done) state.notice = done; open.value = false; plan.value = null; }
  catch (e) { state.error = (e as Error).message; }
  finally { busy.value = false; }
}
const latest = computed(() => status.value?.latest ?? 0);
function apply() { void run(() => applyTypeText(props.file, result.value), t('diagramEditor.wsUpdateDone', { to: latest.value })); }
function takeTheirs() { void run(() => applyTypeText(props.file, plan.value!.theirs), t('diagramEditor.wsUpdateDone', { to: latest.value })); }
async function quickUpdate() {
  if (!status.value) return;
  await compare();
  // Unchanged copy: write at once if no usage breaks, otherwise leave the comparison open with the findings
  if (plan.value && !plan.value.merge && check.value?.cmp && !check.value.cmp.broken.length && !check.value.error) apply();
}
function keep() { if (status.value) void run(() => keepTypeVersion(status.value!), t('diagramEditor.wsUpdateKept', { to: latest.value })); }
</script>

<template>
  <template v-if="shown && status">
    <div class="banner upd" :class="kind">
      <Icon :name="kind === 'retired' || kind === 'clash' ? 'warn' : 'download'" :size="14" />
      <span class="msg">
        <template v-if="kind === 'outdated'">{{ t('diagramEditor.wsUpdateAvailable', { to: status.latest, from: status.base ?? 1 }) }}</template>
        <template v-else-if="kind === 'diverged'">{{ t('diagramEditor.wsUpdateAvailableChanged', { to: status.latest }) }}</template>
        <template v-else-if="kind === 'retired'">{{ status.replacedBy ? t('diagramEditor.wsUpdateRetiredBy', { successor: status.replacedBy }) : t('diagramEditor.wsUpdateRetired') }}</template>
        <template v-else>{{ t('diagramEditor.wsUpdateClash') }}</template>
      </span>
      <template v-if="kind === 'outdated' && !open">
        <button class="btn small primary" :disabled="busy" @click="quickUpdate">{{ t('diagramEditor.wsUpdateApply') }}</button>
        <button class="btn small" :disabled="busy" @click="compare">{{ t('diagramEditor.wsUpdateCompare') }}</button>
      </template>
      <template v-else-if="kind === 'diverged' && !open">
        <button class="btn small primary" :disabled="busy" @click="compare">{{ t('diagramEditor.wsUpdateMerge') }}</button>
        <button class="btn small" :disabled="busy" :title="t('diagramEditor.wsUpdateKeepTitle')" @click="keep">{{ t('diagramEditor.wsUpdateKeep') }}</button>
      </template>
      <span v-if="failed" class="bad">{{ failed }}</span>
    </div>
    <div v-if="open && plan" class="cmp">
      <div class="panel-title">{{ t('diagramEditor.wsUpdateTitle', { to: status.latest }) }}
        <span class="spacer" />
        <button class="btn small" @click="open = false">{{ t('common.close') }}</button>
      </div>
      <p v-if="status.baseAssumed" class="hint">{{ t('diagramEditor.wsUpdateBaseAssumed') }}</p>
      <template v-if="plan.merge">
        <p class="hint">{{ plan.conflicts ? t('diagramEditor.wsUpdateConflicts', { n: plan.conflicts }) : t('diagramEditor.wsUpdateNoConflicts') }}</p>
        <div class="hunks">
          <template v-for="(r, i) in rows" :key="i">
            <div v-if="r.kind === 'same'" class="h same">
              <pre>{{ r.lines[0] }}</pre>
              <div v-if="r.folded" class="fold">{{ t('diagramEditor.wsUpdateUnchangedLines', { n: r.folded }) }}</div>
              <pre v-for="(l, j) in r.lines.slice(1)" :key="j">{{ l }}</pre>
            </div>
            <div v-else-if="r.kind === 'merged'" class="h merged" :class="r.from">
              <span class="who">{{ r.from === 'local' ? t('diagramEditor.wsUpdateFromLocal') : r.from === 'theirs' ? t('diagramEditor.wsUpdateFromTheirs') : t('diagramEditor.wsUpdateFromBoth') }}</span>
              <pre v-for="(l, j) in r.lines" :key="j">{{ l }}</pre>
              <pre v-if="!r.lines.length" class="gone">{{ t('diagramEditor.wsUpdateRemoved') }}</pre>
            </div>
            <div v-else-if="r.kind === 'conflict'" class="h conflict">
              <label class="side" :class="{ on: choices[r.index!] === 'local' }">
                <input type="radio" :name="`c${r.index}`" value="local" v-model="choices[r.index!]" />
                <span class="who">{{ t('diagramEditor.wsUpdateMine') }}</span>
                <pre v-for="(l, j) in r.local" :key="j">{{ l }}</pre>
                <pre v-if="!r.local.length" class="gone">{{ t('diagramEditor.wsUpdateRemoved') }}</pre>
              </label>
              <label class="side" :class="{ on: choices[r.index!] === 'theirs' }">
                <input type="radio" :name="`c${r.index}`" value="theirs" v-model="choices[r.index!]" />
                <span class="who">{{ t('diagramEditor.wsUpdateTheirs') }}</span>
                <pre v-for="(l, j) in r.theirs" :key="j">{{ l }}</pre>
                <pre v-if="!r.theirs.length" class="gone">{{ t('diagramEditor.wsUpdateRemoved') }}</pre>
              </label>
            </div>
          </template>
        </div>
      </template>
      <div class="check">
        <p v-if="unresolved" class="hint">{{ t('diagramEditor.wsUpdatePending') }}</p>
        <p v-else-if="check?.error" class="bad">{{ t('diagramEditor.wsUpdateSpecError', { error: check.error }) }}</p>
        <template v-else-if="check?.cmp">
          <p v-if="!check.cmp.total" class="hint">{{ t('diagramEditor.wsUpdateUsagesNone') }}</p>
          <p v-else-if="!check.cmp.broken.length" class="ok"><Icon name="check" :size="13" /> {{ t('diagramEditor.wsUpdateUsagesOk', { n: check.cmp.total }) }}</p>
          <template v-else>
            <p class="bad">{{ t('diagramEditor.wsUpdateUsagesBroken', { n: check.cmp.broken.length, total: check.cmp.total }) }}</p>
            <ul class="broken">
              <li v-for="b in check.cmp.broken" :key="`${b.usage.file}:${b.usage.start}`">
                <a href="#" @click.prevent="openAt(b.usage.file, b.usage.line, null)">{{ b.usage.file }}:{{ b.usage.line }}</a>
                {{ b.problems.map((p) => p.message).join('; ') }}
              </li>
            </ul>
          </template>
        </template>
      </div>
      <div class="actions">
        <button v-if="kind === 'diverged'" class="btn small" :disabled="busy" :title="t('diagramEditor.wsUpdateKeepTitle')" @click="keep">{{ t('diagramEditor.wsUpdateKeep') }}</button>
        <button v-if="plan.merge" class="btn small" :disabled="busy" :title="t('diagramEditor.wsUpdateTakeTheirsTitle')" @click="takeTheirs">{{ t('diagramEditor.wsUpdateTakeTheirs') }}</button>
        <button class="btn small primary" :disabled="busy || unresolved > 0 || !!check?.error" @click="apply">
          {{ plan.merge ? t('diagramEditor.wsUpdateTakeResult') : t('diagramEditor.wsUpdateApply') }}
        </button>
      </div>
    </div>
  </template>
</template>

<style scoped>
.banner.upd { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; background: color-mix(in srgb, var(--ui-accent) 10%, var(--ui-bg)); }
.banner.upd.retired, .banner.upd.clash { background: var(--doc-warning-bg); }
.banner .msg { flex: 1; min-width: 200px; }
.bad { color: var(--ui-danger); }
.ok { color: var(--ui-success); display: flex; align-items: center; gap: 4px; }
.cmp { margin: 0 14px 10px; padding: 10px 12px; border: 1px solid var(--ui-border-strong); border-radius: var(--ui-r-l); background: var(--ui-raised); max-height: 55vh; overflow: auto; }
.panel-title { display: flex; align-items: center; gap: 8px; }
.spacer { flex: 1; }
.hunks { font: 12px/1.45 var(--doc-font-mono, monospace); border: 1px solid var(--ui-border); border-radius: var(--ui-r-m); overflow: hidden; }
.h { padding: 2px 8px; position: relative; }
.h pre { margin: 0; white-space: pre-wrap; word-break: break-word; font: inherit; }
.h.same { color: var(--ui-muted); }
.fold { font: 12px var(--ui-font, inherit); color: var(--ui-faint); padding: 1px 0; }
.h.merged.local { background: color-mix(in srgb, var(--ui-accent) 9%, transparent); }
.h.merged.theirs, .h.merged.both { background: color-mix(in srgb, var(--ui-success) 10%, transparent); }
.who { float: right; font: 600 12px var(--ui-font, inherit); color: var(--ui-muted); text-transform: uppercase; letter-spacing: .06em; }
.gone { font-style: italic; color: var(--ui-faint); }
.h.conflict { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 6px 8px; background: color-mix(in srgb, var(--ui-warn) 9%, transparent); }
/* The chosen side: a well with a bar before it, no colored frame */
.side { position: relative; border-radius: var(--ui-r-s); padding: 4px 6px 4px 12px; cursor: pointer; background: var(--ui-bg); }
.side.on { background: var(--ui-well); }
.side.on::before { content: ''; position: absolute; left: 2px; top: 50%; width: 4px; height: 16px; margin-top: -8px; border-radius: 2px; background: var(--ui-accent); }
.side input { margin: 0 4px 0 0; }
.check { margin-top: 8px; font-size: 13px; }
.check p { margin: 4px 0; }
.broken { margin: 4px 0; padding-left: 18px; font-size: 12px; }
.actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 8px; flex-wrap: wrap; }
</style>
