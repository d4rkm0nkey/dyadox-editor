// Todo lists in the live preview: "- [ ]" appears as a checkbox, a click checks it off (writes [x] into the text).
// On the cursor line, as with all lists, the raw text is shown.
import { EditorView, WidgetType } from '@codemirror/view';
import { taskBoxAfter, toggleChange, type TaskBox } from '../core/tasks';
import { t } from '../core/i18n';

export class TaskWidget extends WidgetType {
  constructor(readonly checked: boolean) { super(); }
  eq(o: TaskWidget) { return o.checked === this.checked; }
  toDOM(view: EditorView) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-lp-task';
    box.checked = this.checked;
    box.tabIndex = -1;
    // Not clickable in read mode (CSS on .sd-read); checked on click because the mode can change
    box.title = this.checked ? t('editor.taskMarkOpen') : t('editor.taskCheck');
    box.setAttribute('aria-label', this.checked ? t('editor.taskDone') : t('editor.taskOpen'));
    // A click should neither set the cursor nor toggle the checkbox itself: the text decides
    box.addEventListener('mousedown', (e) => e.preventDefault());
    box.addEventListener('click', (e) => {
      e.preventDefault();
      if (!view.state.facet(EditorView.editable)) return;
      const box = boxAt(view, view.posAtDOM(e.target as Node));
      if (box) view.dispatch({ changes: toggleChange(box), userEvent: 'input.task' });
    });
    return box;
  }
  ignoreEvent() { return true; }
}

/** The box of the list line `pos` lies in (the checkbox replaces list marker and box). */
function boxAt(view: EditorView, pos: number): TaskBox | null {
  const line = view.state.doc.lineAt(pos);
  const m = /^\s*(?:[-*+]|\d+[.)])/.exec(line.text);
  if (!m) return null;
  return taskBoxAfter(line.text.slice(m[0].length), line.from + m[0].length);
}

export const taskTheme = EditorView.theme({
  '.cm-lp-task': { width: '15px', height: '15px', margin: '0 7px 0 3px', verticalAlign: '-2px', accentColor: 'var(--ui-accent)', cursor: 'pointer' },
  '&.sd-read .cm-lp-task': { pointerEvents: 'none' },
});
