<script setup lang="ts">
// Name and description of a diagram element (create and edit in the preview).
// Enter saves, Esc cancels. While the dialog is open, the app dispatcher rests (class .backdrop).
import { computed, nextTick, ref, watch } from 'vue';
import { leaveInert } from './motion';
import { nodeDialog, closeNodeDialog } from '../core/nodeDialog';

const req = computed(() => nodeDialog.req);
const name = ref('');
const desc = ref('');
const input = ref<HTMLInputElement | null>(null);
const error = computed(() => (req.value && name.value.trim() ? req.value.check(name.value.trim()) : ''));

watch(req, async (r) => {
  if (!r) return;
  name.value = r.name;
  desc.value = r.desc;
  await nextTick();
  input.value?.focus();
  if (r.caretAtEnd) input.value?.setSelectionRange(r.name.length, r.name.length);
  else input.value?.select();
});

function submit() {
  const r = req.value;
  const n = name.value.trim();
  if (!r || (!n && !r.allowEmpty) || error.value) return;
  closeNodeDialog();
  r.save(n, desc.value.trim());
}

function unpin() {
  const r = req.value;
  closeNodeDialog();
  r?.unpin?.();
}

function remove() {
  const r = req.value;
  closeNodeDialog();
  r?.remove?.();
}
</script>

<template>
  <Transition name="sd-out-flow" @before-leave="leaveInert">
  <div v-if="req" class="backdrop" @mousedown.self="closeNodeDialog" @keydown.esc.stop="closeNodeDialog">
    <form class="dialog" role="dialog" aria-modal="true" aria-labelledby="sd-node-dialog-title" @submit.prevent="submit">
      <h3 id="sd-node-dialog-title">{{ req.title }}</h3>
      <label class="field"><span>{{ req.nameLabel ?? t('ui.dialogName') }}</span><input ref="input" v-model="name" spellcheck="false" /></label>
      <p v-if="error" class="err">{{ error }}</p>
      <label v-if="req.withDesc" class="field"><span>{{ t('ui.nodeDescription') }}</span><input v-model="desc" :placeholder="t('ui.nodeOptional')" /></label>
      <div class="actions">
        <button v-if="req.remove" type="button" class="btn danger" @click="remove">{{ t('common.delete') }}</button>
        <button v-if="req.unpin" type="button" class="btn" :title="t('ui.nodeUnpinTitle')" @click="unpin">{{ t('ui.nodeUnpin') }}</button>
        <span class="spacer" />
        <button type="button" class="btn" @click="closeNodeDialog">{{ t('common.cancel') }}</button>
        <button type="submit" class="btn primary" :disabled="(!name.trim() && !req.allowEmpty) || !!error">{{ req.remove || req.allowEmpty ? t('common.save') : t('ui.dialogCreate') }}</button>
      </div>
    </form>
  </div>
  </Transition>
</template>

<style scoped>
.backdrop { position: fixed; inset: 0; background: var(--ui-scrim); display: flex; align-items: flex-start; justify-content: center; padding-top: 12vh; z-index: 100; animation: sd-fade var(--ui-dur-flow) var(--ui-ease-flow); }
.dialog { background: var(--ui-raised); border-radius: var(--ui-r-l); padding: 20px 22px; width: min(440px, 92vw); box-shadow: var(--ui-shadow-2); animation: sd-grow var(--ui-dur-flow) var(--ui-ease-flow); }
h3 { margin: 0 0 12px; font-size: 16px; font-weight: 700; }
.err { margin: -6px 0 10px; color: var(--ui-danger); font-size: 13px; }
.actions { display: flex; gap: 8px; align-items: center; margin-top: 18px; }
.spacer { flex: 1; }
</style>
