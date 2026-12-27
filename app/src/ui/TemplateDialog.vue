<script setup lang="ts">
// Dialog "New page from template" (docs/23-entscheidungen.md, section 1). Opened via
// nav.dialog = { kind: 'fromTemplate', node?, template? } from the tree, command palette or page.
import { computed, ref, watch, nextTick } from 'vue';
import { nav, openFile } from './nav';
import { state, getCached, setText, createFile, transact } from '../core/store';
import { childDirOf, type TreeNode } from '../core/tree';
import { readTemplates, instantiate, type PageTemplate } from '../core/templates';
import { readFrontmatter, setFrontmatterValue, asText } from '../core/frontmatter';
import { supersededWord, isClosedStatus } from '../core/status';
import { pageTitle } from '../core/printDoc';
import { pageLabel } from '../core/properties';
import { relativeFrom, dirname, isPage } from '../core/paths';
import { serviceUrl } from '../core/backend';
import { requestFocus } from './regions';
import { intlLocale, parseProjectConfig, PROJECT_CONFIG_FILE } from '../core/i18n/docLang';
import { translate } from '../core/i18n';
import { leaveInert } from './motion';

const d = computed(() => (nav.dialog?.kind === 'fromTemplate' ? nav.dialog : null));
/** Document language of the project (dyadox.yaml, else the current one): `dyadox init` names the template file in it. */
const projectLang = computed(() => {
  void state.version;
  const cfg = getCached(PROJECT_CONFIG_FILE);
  return (cfg !== undefined ? parseProjectConfig(cfg).lang : undefined) ?? state.docLang;
});
const templates = computed<PageTemplate[]>(() => {
  void state.version;
  return readTemplates(state.files.filter((f) => f.type === 'file').map((f) => [f.path, getCached(f.path) ?? ''] as [string, string]));
});
const chosen = ref('');
const title = ref('');
const folder = ref('');
const supersedes = ref('');
const markOld = ref(true);
const busy = ref(false);
const author = ref('');
const input = ref<HTMLInputElement | null>(null);

const tpl = computed(() => templates.value.find((tp) => tp.name === chosen.value) ?? null);
/** Templates with status (decisions): offer "Supersedes" */
const hasStatus = computed(() => !!tpl.value && readFrontmatter(tpl.value.body).data.status !== undefined);
const files = computed(() => state.files.map((f) => f.path));
const preview = computed(() => (tpl.value && title.value.trim()
  ? instantiate(tpl.value, { title: title.value, folder: folder.value, files: files.value, author: author.value })
  : null));
/** Pages in the target folder that can be superseded */
const candidates = computed(() => {
  void state.version;
  const dir = folder.value.replace(/^\/+|\/+$/g, '');
  return state.files
    .filter((f) => f.type === 'file' && isPage(f.path) && dirname(f.path) === dir)
    .map((f) => ({ path: f.path, label: pageLabel(f.path, pageTitle(f.path, getCached(f.path) ?? '')) }))
    .sort((a, b) => b.path.localeCompare(a.path, intlLocale(), { numeric: true }));
});

watch(d, async (v, before) => {
  if (!v || before) return;
  const node = (v.node ?? null) as TreeNode | null;
  chosen.value = (v.template as string | undefined) ?? templates.value[0]?.name ?? '';
  title.value = '';
  supersedes.value = '';
  markOld.value = true;
  busy.value = false;
  applyFolder(node);
  const gitUser = serviceUrl('/api/git-user');
  if (!author.value && gitUser) {
    fetch(gitUser).then((r) => r.json()).then((j: { name?: string }) => { author.value = j.name ?? ''; }).catch(() => {});
  }
  await nextTick();
  input.value?.focus();
});

watch(chosen, () => applyFolder((d.value?.node ?? null) as TreeNode | null));

/** Target folder: the template's, otherwise the selected entry in the tree. */
function applyFolder(node: TreeNode | null) {
  const tp = tpl.value;
  folder.value = tp?.folder || (node ? childDirOf(node) : '');
  supersedes.value = '';
}

function close() {
  nav.dialog = null;
  requestFocus('editor', false);
}

async function submit() {
  const tp = tpl.value, p = preview.value;
  if (!tp || !p || busy.value) return;
  busy.value = true;
  try {
    let text = p.text;
    const old = supersedes.value;
    if (old) text = setFrontmatterValue(text, 'supersedes', [relativeFrom(p.path, old)]);
    await transact(async () => {
      await createFile(p.path, text);
      if (old && markOld.value) {
        const oldText = getCached(old) ?? '';
        const st = asText(readFrontmatter(oldText).data.status);
        if (!isClosedStatus(st)) setText(old, setFrontmatterValue(oldText, 'status', supersededWord(st)));
      }
    });
    nav.dialog = null;
    await openFile(p.path);
  } catch (e) {
    state.error = (e as Error).message;
    busy.value = false;
  }
}
</script>

<template>
  <Transition name="sd-out-flow" @before-leave="leaveInert">
  <div v-if="d" class="backdrop" @mousedown.self="close" @keydown.esc.stop="close">
    <form class="dialog" role="dialog" aria-modal="true" aria-labelledby="sd-template-dialog-title" @submit.prevent="submit">
      <h3 id="sd-template-dialog-title">{{ t('ui.templateTitle') }}</h3>
      <p v-if="!templates.length" class="text">
        {{ t('ui.templateNoneBefore') }} <code>templates/</code> {{ t('ui.templateNoneKey') }} <code>template:</code> {{ t('ui.templateNoneHeader') }}
        <code>dyadox init</code> {{ t('ui.templateInitCreates') }} <code>{{ translate(projectLang, 'ui.templateInitFile') }}</code>{{ t('ui.templateInitAfter') }}
      </p>
      <template v-else>
        <div v-if="templates.length > 1" class="tpls">
          <label v-for="tp in templates" :key="tp.name" class="tpl" :class="{ on: chosen === tp.name }">
            <input type="radio" :value="tp.name" v-model="chosen" />
            <span><b>{{ tp.title }}</b><br /><span class="hint">{{ tp.description || tp.file }}</span></span>
          </label>
        </div>
        <p v-else class="hint">{{ tpl?.title }}<template v-if="tpl?.description"> – {{ tpl.description }}</template></p>
        <p v-if="tpl?.error" class="err">{{ t('ui.templateError', { file: tpl.file, error: tpl.error }) }}</p>
        <label class="field"><span>{{ t('ui.templateFieldTitle') }}</span><input ref="input" v-model="title" :placeholder="t('ui.templateTitlePlaceholder')" /></label>
        <label class="field"><span>{{ t('common.folder') }}</span><input v-model="folder" :placeholder="t('ui.dialogRoot')" /></label>
        <template v-if="hasStatus">
          <label class="field"><span>{{ t('ui.templateSupersedes') }}</span>
            <select v-model="supersedes">
              <option value="">{{ t('ui.templateSupersedesNothing') }}</option>
              <option v-for="c in candidates" :key="c.path" :value="c.path">{{ c.label }}</option>
            </select>
          </label>
          <label v-if="supersedes" class="check"><input type="checkbox" v-model="markOld" /> {{ t('ui.templateMarkOld', { status: supersededWord(asText(readFrontmatter(getCached(supersedes) ?? '').data.status)) }) }}</label>
        </template>
        <p class="hint">{{ t('ui.dialogTypeFile') }} <code>{{ preview?.path ?? '…' }}</code></p>
      </template>
      <div class="actions">
        <button type="button" class="btn" @click="close">{{ t('common.cancel') }}</button>
        <button type="submit" class="btn primary" :disabled="busy || !preview">{{ t('ui.dialogCreate') }}</button>
      </div>
    </form>
  </div>
  </Transition>
</template>

<style scoped>
.backdrop { position: fixed; inset: 0; background: var(--ui-scrim); display: flex; align-items: flex-start; justify-content: center; padding-top: 12vh; z-index: 100; animation: sd-fade var(--ui-dur-flow) var(--ui-ease-flow); }
.dialog { background: var(--ui-raised); border-radius: var(--ui-r-l); padding: 20px 22px; width: min(560px, 92vw); box-shadow: var(--ui-shadow-2); max-height: 76vh; overflow: auto; animation: sd-grow var(--ui-dur-flow) var(--ui-ease-flow); }
h3 { margin: 0 0 12px; font-size: 16px; font-weight: 700; }
.text { margin: 0 0 14px; }
.actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 18px; }
.tpls { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
.tpl { display: flex; gap: 10px; align-items: flex-start; background: var(--ui-surface); border-radius: var(--ui-r-l); padding: 8px 10px 8px 14px; cursor: pointer; font-size: 14px; position: relative; }
.tpl:hover { background: var(--ui-hover); }
/* Chosen: a well with a bar before it, no accent area and no colored frame */
.tpl.on { background: var(--ui-well); }
.tpl.on::before { content: ''; position: absolute; left: 2px; top: 50%; width: 4px; height: 16px; margin-top: -8px; border-radius: 2px; background: var(--ui-accent); }
.tpl input { display: none; }
.check { display: flex; gap: 8px; align-items: center; font-size: 14px; margin: 6px 0; }
.check input { width: auto; }
.err { color: var(--ui-danger); font-size: 13px; }
select { width: 100%; }
code { font-size: 12px; }
</style>
