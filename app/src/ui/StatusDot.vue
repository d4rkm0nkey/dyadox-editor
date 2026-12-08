<script setup lang="ts">
// Status of a decision as a dot in tree, breadcrumbs, quick open and the status menu; color from core/status.ts like the status badge.
import { statusLook, statusColor } from '../core/status';

defineProps<{ status: string }>();
</script>

<template>
  <span class="dot" :class="statusLook(status)" :style="{ '--st': statusColor(status) }" role="img" :aria-label="status" :title="status" />
</template>

<style scoped>
.dot { width: 7px; height: 7px; border-radius: 50%; flex: none; display: inline-block; box-sizing: border-box; vertical-align: middle; border: 1px solid var(--st); background: var(--st); }
.open { border-style: dashed; background: transparent; }
</style>
