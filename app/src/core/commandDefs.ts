// All commands of the app with title, scope and shortcuts. Components attach the execution at runtime
// (see `useCommands` in commands.ts). Plugins can later register further commands via `defineCommands`.
//
// Texts come from the catalog (src/core/i18n/messages/core.ts) and are translated when read: `title`,
// `category` and `hint` are getters, so this module can be loaded before the UI language is set (CLI, tests).
// Title key: `cmd` + id in PascalCase ('app.quickOpen' → core.cmdAppQuickOpen), explanation: the same + `Hint`.
import type { KeySpec } from './keys';
import { t, hasMessage, type MessageKey } from './i18n';
import type { en as coreMessages } from './i18n/messages/core';

/** Scope in which a shortcut applies. More specific scopes win over `global`. */
export type Scope = 'global' | 'tree' | 'editor.md' | 'editor.html' | 'editor.props' | 'editor.graph' | 'editor.board' | 'editor.timeline' | 'fullscreen' | (string & {});

export interface CommandDef {
  id: string;
  title: string;
  category: string;
  scope?: Scope;
  keys?: KeySpec;
  /** In form fields (input, textarea). Default: only shortcuts with Ctrl/Alt/F key. */
  forms?: boolean;
  /** In text editors (CodeMirror). Default: only shortcuts with Ctrl/Alt/F key. */
  code?: boolean;
  /** Offer in the command palette (default: yes). */
  palette?: boolean;
  /** Explanation for the overview and the palette. */
  hint?: string;
}

type CoreKey = keyof typeof coreMessages;
const tc = (key: CoreKey, params?: Record<string, string | number>) => t(`core.${key}`, params);

type Category = 'navigation' | 'search' | 'file' | 'help' | 'edit' | 'settings' | 'ai' | 'view' | 'page' | 'tree' | 'text' | 'insert' | 'diagram' | 'board' | 'timeline' | 'fullscreen';
const CATEGORY_KEYS: Record<Category, CoreKey> = {
  navigation: 'catNavigation', search: 'catSearch', file: 'catFile', help: 'catHelp', edit: 'catEdit', settings: 'catSettings',
  ai: 'catAi', view: 'catView', page: 'catPage', tree: 'catTree', text: 'catText', insert: 'catInsert', diagram: 'catDiagram',
  board: 'catBoard', timeline: 'catTimeline', fullscreen: 'catFullscreen',
};

/** Definition as written below: texts as catalog keys or functions, translated on access. */
interface CommandSpec extends Omit<CommandDef, 'title' | 'category' | 'hint'> {
  category: Category;
  /** Catalog key of the title, if it differs from the one derived from the id */
  key?: CoreKey;
  title?: () => string;
  hint?: () => string;
}

/** Catalog key derived from a command id: 'app.quickOpen' → 'cmdAppQuickOpen'. */
export function commandKey(id: string): string {
  return 'cmd' + id.split('.').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join('');
}

function localize(spec: CommandSpec): CommandDef {
  const { key, title, hint, category, ...rest } = spec;
  const base = key ?? commandKey(spec.id);
  const titleText = title ?? (() => (hasMessage(`core.${base}`) ? t(`core.${base}` as MessageKey) : spec.id));
  const hintText = hint ?? (hasMessage(`core.${base}Hint`) ? () => t(`core.${base}Hint` as MessageKey) : undefined);
  const def = rest as CommandDef;
  Object.defineProperty(def, 'title', { get: titleText, enumerable: true, configurable: true });
  Object.defineProperty(def, 'category', { get: () => tc(CATEGORY_KEYS[category]), enumerable: true, configurable: true });
  if (hintText) Object.defineProperty(def, 'hint', { get: hintText, enumerable: true, configurable: true });
  return def;
}

/** Object whose values are translated when read; Object.keys keeps the order. */
function translatedRecord(keys: Record<string, CoreKey>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, key] of Object.entries(keys)) Object.defineProperty(out, k, { get: () => tc(key), enumerable: true });
  return out;
}

export const SCOPE_NAMES: Record<string, string> = translatedRecord({
  global: 'scopeGlobal',
  tree: 'scopeTree',
  'editor.md': 'scopeEditorMd',
  'editor.html': 'scopeEditorHtml',
  'editor.graph': 'scopeEditorGraph',
  'editor.board': 'scopeEditorBoard',
  'editor.timeline': 'scopeEditorTimeline',
  'editor.props': 'scopeEditorProps',
  fullscreen: 'scopeFullscreen',
  panel: 'scopePanel',
  source: 'scopeSource',
  preview: 'scopePreview',
});

/** Hint bar: the most important shortcuts per scope (only executable ones are shown). */
export const HINTS: Record<string, string[]> = {
  tree: ['tree.open', 'tree.preview', 'tree.rename', 'tree.menu', 'app.nextRegion'],
  'editor.md': ['md.enter', 'app.quickOpen', 'nav.back', 'app.commandPalette', 'app.shortcuts'],
  'editor.graph': ['graph.selectRight', 'graph.moveRight', 'graph.addNode', 'graph.connect', 'graph.rename', 'app.shortcuts'],
  'editor.board': ['board.selectRight', 'board.moveRight', 'board.enter', 'board.delete', 'app.shortcuts'],
  'editor.timeline': ['timeline.selectRight', 'timeline.moveRight', 'timeline.endLater', 'timeline.addBar', 'app.shortcuts'],
  panel: ['panel.leave', 'app.nextRegion'],
  source: ['source.leave', 'app.nextRegion', 'app.save'],
  preview: ['graphPreview.edit', 'graphPreview.delete', 'graphPreview.unpin', 'app.shortcuts'],
  global: ['app.quickOpen', 'app.commandPalette', 'app.nextRegion', 'app.jump', 'app.shortcuts'],
};

const ARROWS = [['Left', 'dirLeft', 'ArrowLeft', 'H'], ['Right', 'dirRight', 'ArrowRight', 'L'], ['Up', 'dirUp', 'ArrowUp', 'K'], ['Down', 'dirDown', 'ArrowDown', 'J']] as const;

/** Arrows select (with Shift: extend the selection); with the Vim preset also hjkl. */
const selectArrows = (prefix: string, scope: Scope, category: Category): CommandSpec[] => ARROWS.map(([n, dir, k, v]) => ({
  id: `${prefix}.select${n}`, title: () => tc('selectDir', { dir: tc(dir) }), category, scope,
  keys: { all: [k, `Shift+${k}`], vim: [v, `Shift+${v}`] }, hint: () => tc('selectDirHint'), palette: false,
}));

/** Alt+arrows move (with Shift a large step). */
const moveArrows = (prefix: string, scope: Scope, category: Category, what: CoreKey, hint: CoreKey = 'moveHint'): CommandSpec[] => ARROWS.map(([n, dir, k]) => ({
  id: `${prefix}.move${n}`, title: () => tc('moveDir', { what: tc(what), dir: tc(dir) }), category, scope,
  keys: [`Alt+${k}`, `Alt+Shift+${k}`], hint: () => tc(hint), palette: false,
}));

const SPECS: CommandSpec[] = [
  // --- App ----------------------------------------------------------------------------------
  { id: 'app.quickOpen', category: 'navigation', keys: ['Mod+K', '/', 'Mod+P'] },
  { id: 'app.commandPalette', category: 'navigation', keys: ['Mod+Shift+P', 'F1'], palette: false },
  { id: 'app.gotoHeading', category: 'navigation' },
  { id: 'app.brokenLinks', category: 'search' },
  { id: 'app.trust', category: 'file' },
  { id: 'docs.addShipped', category: 'file' },
  { id: 'app.untrust', category: 'file' },
  { id: 'app.print', category: 'file', keys: ['Mod+Alt+P'], forms: true, code: true },
  { id: 'viz.editFile', category: 'file' },
  { id: 'app.searchReplace', category: 'search', keys: ['Mod+Shift+F'], forms: true, code: true },
  { id: 'editor.find', category: 'search', keys: ['Mod+F'], forms: true, code: true },
  { id: 'app.shortcuts', category: 'help', keys: { all: ['?'], de: ['Mod+#'], us: ['Mod+/'] } },
  { id: 'nav.back', category: 'navigation', keys: ['Escape'], forms: true, code: true },
  { id: 'app.save', category: 'file', keys: ['Mod+S'] },
  { id: 'app.undo', category: 'edit', keys: ['Mod+Z'], forms: false },
  { id: 'app.redo', category: 'edit', keys: ['Mod+Y', 'Mod+Shift+Z'], forms: false },
  { id: 'app.home', category: 'navigation', keys: ['G H'] },
  { id: 'nav.parent', category: 'navigation', keys: ['G P'] },
  { id: 'app.focusEditor', category: 'navigation', keys: ['G E'] },
  { id: 'app.jump', category: 'navigation', keys: { de: ['Mod+ö'], us: ['Mod+;'] } }, // i18n-ok: key on the German layout
  { id: 'app.settings', category: 'settings', keys: ['Mod+,'] },
  { id: 'settings.close', category: 'settings', scope: 'settings', keys: ['Escape'], forms: true, palette: false },
  { id: 'writing.close', category: 'settings', scope: 'writing', keys: ['Escape'], forms: true, palette: false },
  { id: 'settings.theme.auto', category: 'settings' },
  { id: 'settings.theme.light', category: 'settings' },
  { id: 'settings.theme.dark', category: 'settings' },
  { id: 'settings.lineNumbers.off', category: 'settings' },
  { id: 'settings.lineNumbers.on', category: 'settings' },
  { id: 'settings.lineNumbers.relative', category: 'settings' },
  { id: 'settings.preset.standard', category: 'settings' },
  { id: 'settings.preset.vim', category: 'settings' },
  { id: 'settings.vim.toggle', category: 'settings' },
  { id: 'settings.vim.deleteClipboard', category: 'settings' },
  { id: 'app.toggleTips', category: 'settings' },
  { id: 'settings.media.removeLocation', category: 'settings' },
  { id: 'ai.toggleChat', category: 'ai', keys: ['Mod+Shift+L'], forms: true, code: true },
  { id: 'ai.explainDiagram', category: 'ai' },
  { id: 'app.focusTree', category: 'navigation', keys: ['Mod+Shift+E', 'G T'] },
  { id: 'app.toggleTree', category: 'view', keys: ['Mod+Shift+B'], forms: true, code: true },
  { id: 'app.nextRegion', category: 'navigation', keys: ['F6'] },
  { id: 'app.prevRegion', category: 'navigation', keys: ['Shift+F6'] },
  { id: 'app.nextProblem', category: 'text', keys: ['F8'] },
  { id: 'app.prevProblem', category: 'text', keys: ['Shift+F8'] },
  // In a page md.fixLink has the same key: a broken link at the cursor comes first
  { id: 'app.fixProblem', category: 'text', keys: ['Mod+.'], code: true },
  { id: 'nav.historyBack', category: 'navigation', keys: ['Alt+ArrowLeft'] },
  { id: 'nav.historyForward', category: 'navigation', keys: ['Alt+ArrowRight'] },
  { id: 'app.toggleHints', category: 'view' },
  { id: 'app.toggleKeyDisplay', category: 'view' },
  { id: 'page.newSub', category: 'page', keys: ['Mod+Alt+N'] },
  { id: 'page.newViz', category: 'page' },
  { id: 'page.fromTemplate', category: 'page' },
  { id: 'page.backlinks', category: 'page' },
  { id: 'page.rename', category: 'page' },
  { id: 'page.delete', category: 'page' },
  { id: 'page.moveTo', category: 'page', keys: ['Mod+Alt+M'] },
  { id: 'page.reveal', category: 'page' },

  // --- File tree ---------------------------------------------------------------------------
  { id: 'tree.up', category: 'tree', scope: 'tree', keys: { all: ['ArrowUp'], vim: ['K'] }, palette: false },
  { id: 'tree.down', category: 'tree', scope: 'tree', keys: { all: ['ArrowDown'], vim: ['J'] }, palette: false },
  { id: 'tree.expand', category: 'tree', scope: 'tree', keys: { all: ['ArrowRight'], vim: ['L'] }, palette: false },
  { id: 'tree.collapse', category: 'tree', scope: 'tree', keys: { all: ['ArrowLeft'], vim: ['H'] }, palette: false },
  { id: 'tree.first', category: 'tree', scope: 'tree', keys: { all: ['Home'], vim: ['G G'] }, palette: false },
  { id: 'tree.last', category: 'tree', scope: 'tree', keys: { all: ['End'], vim: ['Shift+G'] }, palette: false },
  { id: 'tree.open', category: 'tree', scope: 'tree', keys: ['Enter'], palette: false },
  { id: 'tree.preview', category: 'tree', scope: 'tree', keys: ['Space'], palette: false },
  { id: 'tree.toggle', category: 'tree', scope: 'tree', keys: ['Shift+Enter'], palette: false },
  { id: 'tree.elements', category: 'tree', scope: 'tree', keys: ['.'] },
  { id: 'tree.rename', category: 'tree', scope: 'tree', keys: ['F2'] },
  { id: 'tree.delete', category: 'tree', scope: 'tree', keys: ['Delete'] },
  { id: 'tree.newPage', category: 'tree', scope: 'tree', keys: ['Mod+Alt+N'] },
  { id: 'tree.fromTemplate', category: 'tree', scope: 'tree' },
  { id: 'tree.newViz', category: 'tree', scope: 'tree', keys: ['Mod+Alt+D'] },
  { id: 'tree.newFolder', category: 'tree', scope: 'tree', keys: ['Mod+Alt+F'] },
  { id: 'tree.cut', category: 'tree', scope: 'tree', keys: ['Mod+X'] },
  { id: 'tree.paste', category: 'tree', scope: 'tree', keys: ['Mod+V'] },
  { id: 'tree.moveUp', category: 'tree', scope: 'tree', keys: ['Alt+ArrowUp'] },
  { id: 'tree.moveDown', category: 'tree', scope: 'tree', keys: ['Alt+ArrowDown'] },
  { id: 'tree.moveTo', category: 'tree', scope: 'tree', keys: ['Mod+Alt+M'] },
  { id: 'tree.select', category: 'tree', scope: 'tree', keys: ['Mod+Space'] },
  { id: 'tree.selectUp', category: 'tree', scope: 'tree', keys: ['Shift+ArrowUp'], palette: false },
  { id: 'tree.selectDown', category: 'tree', scope: 'tree', keys: ['Shift+ArrowDown'], palette: false },
  { id: 'tree.menu', category: 'tree', scope: 'tree', keys: ['Shift+F10', 'ContextMenu'] },

  // --- Properties panel --------------------------------------------------------------------
  { id: 'shortcuts.close', category: 'help', scope: 'shortcuts', keys: ['Escape'], forms: true, palette: false },
  { id: 'source.leave', category: 'navigation', scope: 'source', keys: ['Escape'], code: true, palette: false },
  { id: 'panel.leave', category: 'navigation', scope: 'panel', keys: ['Escape'], forms: true, palette: false },
  { id: 'settings.layout.auto', category: 'settings' },
  { id: 'settings.layout.de', category: 'settings' },
  { id: 'settings.layout.us', category: 'settings' },
  // Language names in their own language, so a person who cannot read the current UI language still finds theirs
  { id: 'settings.language.auto', category: 'settings', title: () => t('common.languageCommand', { name: t('common.languageAuto') }) },
  { id: 'settings.language.en', category: 'settings', title: () => t('common.languageCommand', { name: t('common.languageEnNative') }) },
  { id: 'settings.language.de', category: 'settings', title: () => t('common.languageCommand', { name: t('common.languageDeNative') }) },

  // --- Page editor -------------------------------------------------------------------------
  { id: 'md.bold', category: 'text', scope: 'editor.md', keys: ['Mod+B'] },
  { id: 'md.italic', category: 'text', scope: 'editor.md', keys: ['Mod+I'] },
  { id: 'md.strike', category: 'text', scope: 'editor.md', keys: ['Mod+Shift+X'] },
  { id: 'md.code', category: 'text', scope: 'editor.md', keys: ['Mod+E'] },
  { id: 'md.link', category: 'insert', scope: 'editor.md', keys: ['Mod+Alt+K'] },
  { id: 'md.paragraph', category: 'text', scope: 'editor.md', keys: ['Mod+0'] },
  { id: 'md.h1', category: 'text', scope: 'editor.md', keys: ['Mod+1'] },
  { id: 'md.h2', category: 'text', scope: 'editor.md', keys: ['Mod+2'] },
  { id: 'md.h3', category: 'text', scope: 'editor.md', keys: ['Mod+3'] },
  { id: 'md.ul', category: 'text', scope: 'editor.md', keys: ['Mod+Shift+8'] },
  { id: 'md.ol', category: 'text', scope: 'editor.md', keys: ['Mod+Shift+7'] },
  { id: 'md.task', category: 'text', scope: 'editor.md', keys: ['Mod+Shift+9'] },
  { id: 'md.quote', category: 'text', scope: 'editor.md', keys: ['Mod+Alt+Z'] },
  { id: 'md.codeBlock', category: 'text', scope: 'editor.md' },
  { id: 'md.table', category: 'insert', scope: 'editor.md', keys: ['Mod+Alt+G'] },
  { id: 'md.rule', category: 'insert', scope: 'editor.md', keys: ['Mod+Alt+H'] },
  { id: 'md.insertFile', category: 'insert', scope: 'editor.md', keys: ['Mod+Alt+B'] },
  { id: 'md.diagram', category: 'insert', scope: 'editor.md', keys: ['Mod+Alt+D'] },
  { id: 'md.toggleRaw', category: 'view', scope: 'editor.md', keys: ['Mod+Alt+R'] },
  { id: 'md.mode.edit', category: 'view', scope: 'editor.md' },
  { id: 'md.mode.read', category: 'view', scope: 'editor.md' },
  { id: 'md.mode.raw', category: 'view', scope: 'editor.md' },
  { id: 'md.toggleWriting', category: 'view', scope: 'editor.md' },
  { id: 'md.toggleToolbar', category: 'view', scope: 'editor.md' },
  { id: 'md.fullscreen', category: 'view', scope: 'editor.md', keys: ['Mod+Shift+Enter'] },
  { id: 'md.export', category: 'view', scope: 'editor.md', keys: ['Mod+Shift+S'] },
  { id: 'md.exportSvg', category: 'view', scope: 'editor.md' },
  { id: 'md.exportPng', category: 'view', scope: 'editor.md' },
  { id: 'md.exportJpg', category: 'view', scope: 'editor.md' },
  { id: 'md.width.default', category: 'view', key: 'cmdMdWidthDefault', scope: 'editor.md' },
  { id: 'md.width.readable', category: 'view', key: 'cmdMdWidthReadable', scope: 'editor.md' },
  { id: 'md.width.wide', category: 'view', key: 'cmdMdWidthWide', scope: 'editor.md' },
  { id: 'md.width.full', category: 'view', key: 'cmdMdWidthFull', scope: 'editor.md' },
  { id: 'md.enter', category: 'navigation', scope: 'editor.md', keys: ['Mod+Enter'] },
  { id: 'md.play', category: 'diagram', scope: 'editor.md', keys: ['Space'], code: true },
  { id: 'md.playBack', category: 'diagram', scope: 'editor.md', keys: ['Shift+Space'], code: true, palette: false },
  { id: 'md.gotoLine', category: 'navigation', scope: 'editor.md', palette: false },
  { id: 'md.scrollDown', category: 'navigation', scope: 'editor.md', keys: ['ArrowDown', 'J'], code: true, palette: false },
  { id: 'md.scrollUp', category: 'navigation', scope: 'editor.md', keys: ['ArrowUp', 'K'], code: true, palette: false },
  { id: 'md.fixLink', category: 'text', scope: 'editor.md', keys: ['Mod+.'], code: true },
  { id: 'md.copyHeadingLink', category: 'text', scope: 'editor.md' },
  { id: 'md.copyCode', category: 'text', scope: 'editor.md', keys: ['Mod+Alt+C'] },
  { id: 'md.clearSearch', category: 'search', scope: 'editor.md', keys: ['Escape'], code: true },

  // --- Diagram editor (graph) --------------------------------------------------------------
  { id: 'graph.addNode', category: 'diagram', scope: 'editor.graph', keys: ['N', 'Insert'] },
  { id: 'graph.connect', category: 'diagram', scope: 'editor.graph', keys: ['C'] },
  { id: 'graph.nextEdge', category: 'diagram', scope: 'editor.graph', keys: ['E', 'Shift+E'] },
  { id: 'graph.toggleArrow', category: 'diagram', scope: 'editor.graph', keys: ['-'] },
  { id: 'graph.rename', category: 'diagram', scope: 'editor.graph', keys: ['Enter', 'F2'] },
  { id: 'graph.selectAll', category: 'diagram', scope: 'editor.graph', keys: ['Mod+A'], forms: false, code: false },
  { id: 'graph.copy', category: 'diagram', scope: 'editor.graph', keys: ['Mod+C'], forms: false, code: false },
  { id: 'graph.paste', category: 'diagram', scope: 'editor.graph', keys: ['Mod+V'], forms: false, code: false },
  { id: 'graph.duplicate', category: 'diagram', scope: 'editor.graph', keys: ['Mod+D'], forms: false, code: false },
  { id: 'graphPreview.delete', category: 'diagram', scope: 'preview', keys: ['Delete'] },
  { id: 'graphPreview.unpin', category: 'diagram', scope: 'preview', keys: ['P'] },
  { id: 'graphPreview.unpinAll', category: 'diagram', scope: 'preview', keys: ['Shift+P'] },
  { id: 'graphPreview.edit', category: 'diagram', scope: 'preview', keys: ['Enter', 'F2'] },
  { id: 'steps.next', category: 'diagram', scope: 'steps', keys: ['ArrowRight', 'ArrowDown'], palette: false },
  { id: 'steps.back', category: 'diagram', scope: 'steps', keys: ['ArrowLeft', 'ArrowUp'], palette: false },
  { id: 'graph.deselect', category: 'diagram', scope: 'editor.graph', keys: ['Escape'] },
  { id: 'graph.delete', category: 'diagram', scope: 'editor.graph', keys: ['Delete', 'Backspace'] },
  ...selectArrows('graph', 'editor.graph', 'diagram'),
  ...moveArrows('graph', 'editor.graph', 'diagram', 'moveWhatElements', 'moveHintPinned'),
  { id: 'graph.enter', category: 'diagram', scope: 'editor.graph', keys: ['Mod+Enter'] },
  { id: 'graph.toSource', category: 'diagram', scope: 'editor.graph', keys: ['Mod+J'], code: true },
  { id: 'graph.unpinSelected', category: 'diagram', scope: 'editor.graph', keys: ['P'] },
  { id: 'graph.unpinAll', category: 'diagram', scope: 'editor.graph', keys: ['Shift+P'] },
  { id: 'graph.toggleDirection', category: 'diagram', scope: 'editor.graph' },
  { id: 'graph.alignLeft', category: 'diagram', scope: 'editor.graph' },
  { id: 'graph.alignCenter', category: 'diagram', scope: 'editor.graph' },
  { id: 'graph.alignRight', category: 'diagram', scope: 'editor.graph' },
  { id: 'graph.alignTop', category: 'diagram', scope: 'editor.graph' },
  { id: 'graph.alignMiddle', category: 'diagram', scope: 'editor.graph' },
  { id: 'graph.alignBottom', category: 'diagram', scope: 'editor.graph' },
  { id: 'graph.distributeX', category: 'diagram', scope: 'editor.graph', keys: ['Alt+Shift+H'] },
  { id: 'graph.distributeY', category: 'diagram', scope: 'editor.graph', keys: ['Alt+Shift+V'] },
  { id: 'graph.zoomFit', category: 'diagram', scope: 'editor.graph', keys: ['0'] },
  { id: 'graph.zoomActual', category: 'diagram', scope: 'editor.graph', keys: ['1'] },
  { id: 'graph.pan', category: 'diagram', scope: 'editor.graph', keys: ['Space'], palette: false },

  // --- Board-Editor ------------------------------------------------------------------------
  { id: 'board.selectAll', category: 'board', scope: 'editor.board', keys: ['Mod+A'], forms: false, code: false },
  { id: 'board.deselect', category: 'board', scope: 'editor.board', keys: ['Escape'] },
  { id: 'board.delete', category: 'board', scope: 'editor.board', keys: ['Delete', 'Backspace'] },
  ...selectArrows('board', 'editor.board', 'board'),
  ...moveArrows('board', 'editor.board', 'board', 'moveWhatBlocks'),
  { id: 'board.enter', category: 'board', scope: 'editor.board', keys: ['Enter', 'Mod+Enter'] },
  { id: 'board.toSource', category: 'board', scope: 'editor.board', keys: ['Mod+J'], code: true },

  // --- Timeline ----------------------------------------------------------------------------
  { id: 'timeline.addBar', category: 'timeline', scope: 'editor.timeline', keys: ['N'] },
  { id: 'timeline.addMilestone', category: 'timeline', scope: 'editor.timeline', keys: ['M'] },
  { id: 'timeline.addLane', category: 'timeline', scope: 'editor.timeline', keys: ['B'] },
  { id: 'timeline.rename', category: 'timeline', scope: 'editor.timeline', keys: ['Enter', 'F2'] },
  { id: 'timeline.deselect', category: 'timeline', scope: 'editor.timeline', keys: ['Escape'] },
  { id: 'timeline.delete', category: 'timeline', scope: 'editor.timeline', keys: ['Delete', 'Backspace'] },
  ...selectArrows('timeline', 'editor.timeline', 'timeline'),
  { id: 'timeline.moveLeft', category: 'timeline', scope: 'editor.timeline', keys: ['Alt+ArrowLeft', 'Alt+Shift+ArrowLeft'], palette: false },
  { id: 'timeline.moveRight', category: 'timeline', scope: 'editor.timeline', keys: ['Alt+ArrowRight', 'Alt+Shift+ArrowRight'], palette: false },
  { id: 'timeline.endLater', category: 'timeline', scope: 'editor.timeline', keys: { de: ['+'], us: ['=', '+'] }, palette: false },
  { id: 'timeline.endEarlier', category: 'timeline', scope: 'editor.timeline', keys: ['-'], palette: false },
  { id: 'timeline.toSource', category: 'timeline', scope: 'editor.timeline', keys: ['Mod+J'], code: true },

  // --- Properties and HTML editor: Mod+J like on the canvases above ------------------------
  { id: 'props.toSource', category: 'diagram', scope: 'editor.props', keys: ['Mod+J'], forms: true, code: true },
  { id: 'html.toSource', category: 'diagram', scope: 'editor.html', keys: ['Mod+J'], code: true },

  // --- Fullscreen --------------------------------------------------------------------------
  { id: 'fullscreen.close', category: 'fullscreen', scope: 'fullscreen', keys: ['Escape'] },
  { id: 'fullscreen.zoomIn', category: 'fullscreen', scope: 'fullscreen', keys: { de: ['+'], us: ['=', '+'] } },
  { id: 'fullscreen.zoomOut', category: 'fullscreen', scope: 'fullscreen', keys: ['-'] },
  { id: 'fullscreen.fit', category: 'fullscreen', scope: 'fullscreen', keys: ['0'] },
  { id: 'fullscreen.actual', category: 'fullscreen', scope: 'fullscreen', keys: ['1'] },
  { id: 'fullscreen.play', category: 'fullscreen', scope: 'fullscreen', keys: ['Space'] },
  { id: 'fullscreen.playBack', category: 'fullscreen', scope: 'fullscreen', keys: ['Shift+Space'], palette: false },
  { id: 'fullscreen.stepNext', category: 'fullscreen', scope: 'fullscreen', keys: ['ArrowRight', 'ArrowDown'], palette: false },
  { id: 'fullscreen.stepBack', category: 'fullscreen', scope: 'fullscreen', keys: ['ArrowLeft', 'ArrowUp'], palette: false },
  { id: 'fullscreen.exportSvg', category: 'fullscreen', scope: 'fullscreen', keys: ['S'] },
  { id: 'fullscreen.exportPng', category: 'fullscreen', scope: 'fullscreen', keys: ['P'] },
  { id: 'fullscreen.exportJpg', category: 'fullscreen', scope: 'fullscreen', keys: ['J'] },
];

export const COMMANDS: CommandDef[] = SPECS.map(localize);
