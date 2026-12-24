<script lang="ts">
// One icon set for the whole app (Lucide). `name` is a Lucide name in kebab-case ("file-text")
// or an emoji/character from older plugin files ("📊", "🧱") that is mapped to a Lucide icon here.
// Unknown characters are shown as text so that custom plugins lose nothing; unknown names get a neutral icon.
// Own icons for diagram types (diagramIcons.ts) in the same style take precedence over Lucide.
import type { Component } from 'vue';
import { DIAGRAM_ICONS } from '../core/diagramIcons';
import {
  FileText, Folder, ChartColumn, Image, Paperclip, Blocks, Diamond, Boxes, Compass, StickyNote, ArrowLeftRight,
  Workflow, Columns3, CalendarRange, TrendingUp, GitBranch, PanelTop, Square, House, Search, Link, Pencil, Trash2,
  PencilLine, TriangleAlert, Pin, PinOff, Keyboard, Undo2, Redo2, X, Plus, Ellipsis, Maximize2, Download, Code, Bold,
  Italic, Strikethrough, Heading1, Heading2, Heading3, Pilcrow, List, ListOrdered, ListChecks, Quote, Table, Minus,
  ChevronRight, ChevronDown, Check, Sparkles, BookOpen, Hourglass, Star, ArrowUpRight, Puzzle, Shapes, FilePlus, Globe,
  FolderPlus, Eye, PanelLeft, Network, Clock, Info, Type, LayoutGrid, Command, Palette, FileCode, Settings, Lock,
  Copy, ChevronUp, ChevronLeft, Printer, MessageSquare, AlignStartVertical, AlignCenterVertical, AlignEndVertical,
  AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal, AlignHorizontalDistributeCenter, AlignVerticalDistributeCenter,
} from 'lucide-vue-next';

const BY_NAME: Record<string, Component> = {
  'file-text': FileText, folder: Folder, chart: ChartColumn, image: Image, paperclip: Paperclip, blocks: Blocks,
  diamond: Diamond, boxes: Boxes, compass: Compass, 'sticky-note': StickyNote, 'arrow-left-right': ArrowLeftRight,
  workflow: Workflow, columns: Columns3, calendar: CalendarRange, 'trending-up': TrendingUp, 'git-branch': GitBranch,
  'panel-top': PanelTop, square: Square, home: House, search: Search, link: Link, pencil: Pencil, trash: Trash2,
  rename: PencilLine, warn: TriangleAlert, pin: Pin, 'pin-off': PinOff, keyboard: Keyboard, undo: Undo2, redo: Redo2,
  x: X, plus: Plus, more: Ellipsis, maximize: Maximize2, download: Download, code: Code, bold: Bold, italic: Italic,
  strike: Strikethrough, h1: Heading1, h2: Heading2, h3: Heading3, paragraph: Pilcrow, list: List,
  'list-ordered': ListOrdered, 'list-checks': ListChecks, quote: Quote, table: Table, minus: Minus,
  'chevron-right': ChevronRight, 'chevron-down': ChevronDown, check: Check, sparkles: Sparkles, book: BookOpen,
  hourglass: Hourglass, star: Star, globe: Globe, 'arrow-up-right': ArrowUpRight, puzzle: Puzzle, lock: Lock, shapes: Shapes,
  'file-plus': FilePlus, 'folder-plus': FolderPlus, eye: Eye, 'panel-left': PanelLeft, network: Network, clock: Clock,
  info: Info, type: Type, grid: LayoutGrid, command: Command, palette: Palette, 'file-code': FileCode, settings: Settings,
  copy: Copy, 'chevron-up': ChevronUp, 'chevron-left': ChevronLeft, printer: Printer, message: MessageSquare,
  'align-left': AlignStartVertical, 'align-center': AlignCenterVertical, 'align-right': AlignEndVertical,
  'align-top': AlignStartHorizontal, 'align-middle': AlignCenterHorizontal, 'align-bottom': AlignEndHorizontal,
  'distribute-x': AlignHorizontalDistributeCenter, 'distribute-y': AlignVerticalDistributeCenter,
};

// Characters from existing *.plugin.yaml and code plugins
const BY_CHAR: Record<string, string> = {
  '📄': 'file-text', '📁': 'folder', '📂': 'folder', '📊': 'chart', '📈': 'trending-up', '🖼': 'image', '📎': 'paperclip',
  '🧩': 'blocks', '◇': 'diamond', '◆': 'diamond', '🧱': 'boxes', '🧭': 'compass', '🟧': 'sticky-note', '↹': 'arrow-left-right',
  '⇶': 'workflow', '▥': 'columns', '📅': 'calendar', '🔀': 'git-branch', '🗂': 'panel-top', '▣': 'square', '🏠': 'home',
  '🔍': 'search', '🔗': 'link', '✎': 'pencil', '✏': 'rename', '🗑': 'trash', '⚠': 'warn', '📌': 'pin', '⌨': 'keyboard',
  '↶': 'undo', '↷': 'redo', '✕': 'x', '＋': 'plus', '⋯': 'more', '⛶': 'maximize', '✦': 'sparkles', '★': 'star',
  // Diagram types: map older emojis to the own icons
  '🔩': 'c4-component', '🖥': 'deployment', '📨': 'messaging', '🗺': 'story-map', '🗃': 'erd', '⚖': 'decisions',
  '🎯': 'impact-map', '🧠': 'mindmap', '🚦': 'states', '🔖': 'status', '🏊': 'swimlane', '▦': 'matrix',
  '⌛': 'hourglass', '↗': 'arrow-up-right', '✓': 'check', '📦': 'boxes', '⟨/⟩': 'code', '🎨': 'palette', '🧾': 'file-code', '📝': 'file-text',
};

/** Lucide component for a name or character (variation selectors like U+FE0F are ignored). */
export function iconFor(name: string | undefined): Component | null {
  if (!name) return null;
  const n = name.replace(/\uFE0F/g, '').trim();
  return BY_NAME[n] ?? BY_NAME[BY_CHAR[n] ?? ''] ?? null;
}

/** SVG content of an own diagram icon for a name or character. */
export function diagramIconFor(name: string | undefined): string | null {
  if (!name) return null;
  const n = name.replace(/\uFE0F/g, '').trim();
  return DIAGRAM_ICONS[n] ?? DIAGRAM_ICONS[BY_CHAR[n] ?? ''] ?? null;
}
</script>

<script setup lang="ts">
import { computed } from 'vue';
const props = withDefaults(defineProps<{ name?: string; size?: number }>(), { size: 16 });
const own = computed(() => diagramIconFor(props.name));
// An unknown icon name ("rocket") would read like a word, so it gets a neutral icon instead of text
const comp = computed(() => (own.value ? null : iconFor(props.name) ?? (/^[a-z][a-z0-9-]+$/.test(props.name ?? '') ? Puzzle : null)));
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- own is one of the built-in diagram icons (core/diagramIcons.ts), never user content -->
  <svg v-if="own" v-html="own" class="sd-icon" :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    :stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" />
  <component :is="comp" v-else-if="comp" class="sd-icon" :size="size" :stroke-width="1.75" aria-hidden="true" />
  <span v-else-if="name" class="sd-icon sd-icon-text" :style="{ fontSize: `${size * 0.85}px`, width: `${size}px` }" aria-hidden="true">{{ name }}</span>
</template>
