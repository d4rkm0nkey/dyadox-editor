<script setup lang="ts">
// Status of a decision as a dot in tree, breadcrumbs, quick open and the status menu; color from core/status.ts like the status badge.
import { statusLook, statusColor } from '../core/status';

defineProps<{ status: string }>();
</script>

<template>
  <span class="dot" :class="statusLook(status)" :style="{ '--st': statusColor(status) }" role="img" :aria-label="status" :title="status" />
</template>

<style scoped>
/* Each look has its own shape, not only its own color, so the dots stay apart without color vision (WCAG 1.4.1):
   active = filled dot, open = dashed ring, closed = ring with a slash (no longer valid), rejected = cross. */
.dot { width: 7px; height: 7px; border-radius: 50%; flex: none; display: inline-block; box-sizing: border-box; vertical-align: middle; border: 1px solid var(--st); background: var(--st); }
.open { border-style: dashed; background: transparent; }
.closed { background: linear-gradient(135deg, transparent 45%, var(--st) 45% 55%, transparent 55%); }
.rejected { border: none; border-radius: 0;
  background: linear-gradient(45deg, transparent 38%, var(--st) 38% 62%, transparent 62%), linear-gradient(-45deg, transparent 38%, var(--st) 38% 62%, transparent 62%); }
</style>
