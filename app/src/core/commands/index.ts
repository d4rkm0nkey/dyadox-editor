// Commands at runtime. The public module: import from 'core/commands', the parts behind it are
//
//   registry.ts   which commands exist and what runs them (useCommands, runCommand)
//   bindings.ts   which keys run them: layout, preset, Vim, the user's own bindings, display, tips
//   scopes.ts     where keys apply: data-scope of the focus, overlays that lock (pushModal)
//   dispatch.ts   the app's only keydown listener, key sequences, commandKeys() for CodeMirror
//   overlays.ts   palette, shortcut overview, settings dialog, hints of the dispatcher
//   history.ts    recently used commands and opened files
//
// Definitions (title, shortcuts, scope) are in commandDefs.ts.
export type { CommandDef, Scope } from '../commandDefs';
export { defineCommands, commandDef, allCommands, bindCommand, useCommands, hasHandler, canRun, runCommand } from './registry';
export {
  mac, kb, detectLayout, setLayout, preset, setPreset, vimSettings, setVim, setVimDeleteToClipboard,
  userKeys, loadUserKeys, saveUserKeys, setUserBinding, isCustomized,
  bindingsOf, currentConflicts, shortcut, formatBinding, tip, tips, setTips, noteMouseUse,
} from './bindings';
export type { LayoutSetting, UserBinding } from './bindings';
export { pushModal, modalOpen, focusedElement, activeScopes } from './scopes';
export { setEditorKeyFilter, dispatchToApp, passKeysToBrowser, findCommand, startsSequence, usableBindings, installKeyDispatcher, commandKeys } from './dispatch';
export { ui, ranByKey, openPalette, openPicker, openSettings, openShortcuts } from './overlays';
export type { PickItem } from './overlays';
export { recent, noteRecentFile, recentFiles } from './history';
// Notice line (core/notice.ts): also offered here so existing imports keep working
export { setTipSink, showNotice } from '../notice';
