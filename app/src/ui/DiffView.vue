<script setup lang="ts">
// Before/after comparison as a line diff with context (changed places only).
import { computed } from 'vue';
import { diffLines, hunks } from '../ai/doc';

const props = defineProps<{ before: string; after: string; context?: number }>();
const parts = computed(() => hunks(diffLines(props.before, props.after), props.context ?? 2));
</script>

<template>
  <div class="diff">
    <div v-for="(h, i) in parts" :key="i" class="hunk">
      <div v-if="i > 0 || (h.lines[0]?.oldNo ?? h.lines[0]?.newNo ?? 1) > 1" class="gap">⋯</div>
      <div v-for="(l, j) in h.lines" :key="j" class="line" :class="{ add: l.type === '+', del: l.type === '-' }">
        <span class="no">{{ l.type === '+' ? l.newNo : l.oldNo }}</span>
        <span class="sign">{{ l.type === ' ' ? '' : l.type }}</span>
        <span class="txt">{{ l.text || ' ' }}</span>
      </div>
    </div>
    <div v-if="!parts.length" class="same">{{ t('ui.diffNoChanges') }}</div>
  </div>
</template>

<style scoped>
.diff { font-family: var(--ui-font-mono); font-size: 12px; line-height: 1.5; border: 1px solid var(--ui-border); border-radius: var(--ui-r-m); overflow: hidden; background: var(--ui-bg); }
.line { display: grid; grid-template-columns: 30px 12px 1fr; white-space: pre-wrap; overflow-wrap: anywhere; }
.no { color: var(--ui-muted); text-align: right; padding-right: 4px; user-select: none; opacity: .7; }
.sign { color: var(--ui-muted); user-select: none; }
.add { background: color-mix(in srgb, var(--ui-success) 16%, transparent); }
.add .sign { color: color-mix(in srgb, var(--ui-success) 75%, var(--ui-text)); }
.del { background: color-mix(in srgb, var(--ui-danger) 14%, transparent); }
.del .sign { color: color-mix(in srgb, var(--ui-danger) 75%, var(--ui-text)); }
.del .txt { text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--ui-danger) 50%, transparent); }
.gap { color: var(--ui-muted); text-align: center; background: var(--ui-hover); font-size: 12px; }
.same { padding: 6px; color: var(--ui-muted); }
</style>
