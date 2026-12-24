// Questions the app asks in its own window, all about something that would be lost: closing with unsaved changes, changing
// to the folder with them, links that cannot follow. In a native message box Enter means the first button on one system and
// something else on the next; here Enter and Escape always mean the safe answer.
import './question.css';
import { td, type DesktopKey } from './i18n';

export interface Question {
  title: DesktopKey;
  /** What it is about, one line each. */
  lines: string[];
  text: DesktopKey;
  /** The answer that loses something, and the safe one. */
  go: DesktopKey;
  stay: DesktopKey;
}

/** The person is being asked something. */
export const isAsking = () => !!document.querySelector('dialog.question[open]');

/** True: go on and lose it. */
export function ask({ title, lines, text, go, stay }: Question): Promise<boolean> {
  const dialog = document.createElement('dialog');
  dialog.className = 'question';
  dialog.setAttribute('role', 'alertdialog');
  dialog.setAttribute('aria-labelledby', 'question-title');
  dialog.setAttribute('aria-describedby', 'question-text');
  const add = <K extends keyof HTMLElementTagNameMap>(to: HTMLElement, tag: K, text = '', className = '') => {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = className;
    to.append(el);
    return el;
  };
  add(dialog, 'h3', td(title)).id = 'question-title';
  const list = add(dialog, 'ul');
  lines.forEach((line) => add(list, 'li', line));
  add(dialog, 'p', td(text)).id = 'question-text';
  const row = add(dialog, 'div', '', 'actions');
  const goOn = add(row, 'button', td(go), 'btn');
  const keep = add(row, 'button', td(stay), 'btn primary');
  document.body.append(dialog);
  dialog.showModal();
  keep.focus();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'go');
      dialog.remove();
      // Asked on top of a dialog of the editor (rename): if that stays open, the keyboard goes back into it
      setTimeout(() => {
        const below = document.querySelector('[role="dialog"]');
        if (below && !below.contains(document.activeElement)) below.querySelector<HTMLElement>('input, button:not(:disabled)')?.focus();
      }, 50);
    });
    goOn.addEventListener('click', () => dialog.close('go'));
    keep.addEventListener('click', () => dialog.close());
  });
}
