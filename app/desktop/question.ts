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
  /** Asked again and again while the question is open: nothing would be lost any more, so it answers itself. */
  settled?(): boolean;
}

/** The person is being asked something. */
export const isAsking = () => !!document.querySelector('dialog.question[open]');

/** `go`: go on and lose it; `settled`: there is nothing to lose any more. `onLines` gives a way to change what is listed. */
export function decide({ title, lines, text, go, stay, settled }: Question, onLines?: (change: (lines: string[]) => void) => void): Promise<'go' | 'stay' | 'settled'> {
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
  const show = (all: string[]) => { list.replaceChildren(); all.forEach((line) => add(list, 'li', line)); };
  show(lines);
  onLines?.(show);
  add(dialog, 'p', td(text)).id = 'question-text';
  const row = add(dialog, 'div', '', 'actions');
  const goOn = add(row, 'button', td(go), 'btn');
  const keep = add(row, 'button', td(stay), 'btn primary');
  document.body.append(dialog);
  dialog.showModal();
  keep.focus();
  const watch = settled && setInterval(() => { if (settled()) dialog.close('settled'); }, 150);
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      clearInterval(watch);
      const answer = dialog.returnValue;
      resolve(answer === 'go' || answer === 'settled' ? answer : 'stay');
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

/** True: go on and lose it. */
export const ask = async (q: Question): Promise<boolean> => await decide(q) === 'go';
