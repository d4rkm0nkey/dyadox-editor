<script setup lang="ts">
// Status of a decision as a dot in tree, breadcrumbs and quick open; same looks as the status badge (core/status.ts, theme/doc.css).
import { statusLook } from '../core/status';

defineProps<{ status: string }>();
</script>

<template>
  <span class="dot" :class="statusLook(status)" role="img" :aria-label="status" :title="status" />
</template>

<style scoped>
.dot { width: 7px; height: 7px; border-radius: 50%; flex: none; display: inline-block; box-sizing: border-box; vertical-align: middle; border: 1px solid var(--ui-muted); }
.open { border-style: dashed; }
.active { background: var(--ui-success); border-color: var(--ui-success); }
.rejected { background: var(--ui-danger); border-color: var(--ui-danger); }
.closed { background: var(--ui-faint); border-color: var(--ui-faint); }
</style>
