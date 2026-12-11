// What the user did recently: the commands of the palette and the opened files (saved in the state files).
import { reactive } from 'vue';
import { getPref, setPref } from '../prefs';

export const recent = reactive({ commands: getPref<string[]>('state', 'commands.recent', []) });

/** Notes a command run (registry.ts: commands of the palette). */
export function noteRecent(id: string) {
  recent.commands = [id, ...recent.commands.filter((x) => x !== id)].slice(0, 12);
  setPref('state', 'commands.recent', recent.commands);
}


let files: string[] = getPref<string[]>('project', 'files.recent', []).filter((x) => typeof x === 'string');

export function noteRecentFile(f: string) {
  files = [f, ...files.filter((x) => x !== f)].slice(0, 15);
  setPref('project', 'files.recent', files);
}

export function recentFiles(): string[] {
  return files;
}
