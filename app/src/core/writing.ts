// The question "How do you want to write?" (visual mode or Markdown, docs/30-editor-ohne-markdown.md): asked once,
// before the first editing. The local app asks at its first start with Markdown preselected (boot.ts); a page that
// embeds the editor can ask in its own way. The answer is the setting editor.writing; that it was asked is
// remembered in the state (state.json), because choosing the default writes nothing into the settings.
import { reactive } from 'vue';
import { getPref, setPref } from './prefs';
import { getSetting, setSetting } from './settings';
import { readOnly } from './lock';

export type Writing = 'visual' | 'markdown';

export const writingQuestion = reactive<{ open: boolean; preselect: Writing | null; later: boolean }>({ open: false, preselect: null, later: false });

const ASKED = 'writing.asked';

/** The local app: asks once, unless only reading; the current setting is preselected. */
export function askWritingOnce() {
  if (getPref('state', ASKED, false) || readOnly.value) return;
  Object.assign(writingQuestion, { open: true, preselect: getSetting('editor.writing'), later: false });
}

/** The answer; null (Esc, "Decide later") keeps the setting as it is. Either way the question is not asked again. */
export function answerWriting(choice: Writing | null) {
  if (choice) setSetting('editor.writing', choice);
  setPref('state', ASKED, true);
  writingQuestion.open = false;
}
