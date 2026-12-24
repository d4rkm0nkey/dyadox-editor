// "Not everything is saved": asked in the window itself. In a native message box Enter means the first button on one system
// and something else on the next; here Enter and Escape always keep the window open.
import './closeQuestion.css';
import { td } from './i18n';

/** True: close and lose these changes. */
export function askToClose(unsaved: string[]): Promise<boolean> {
  const dialog = document.createElement('dialog');
  dialog.className = 'close-question';
  dialog.setAttribute('role', 'alertdialog');
  dialog.setAttribute('aria-labelledby', 'close-title');
  dialog.setAttribute('aria-describedby', 'close-text');
  const add = <K extends keyof HTMLElementTagNameMap>(to: HTMLElement, tag: K, text = '', className = '') => {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = className;
    to.append(el);
    return el;
  };
  add(dialog, 'h3', td('closeTitle')).id = 'close-title';
  const list = add(dialog, 'ul');
  unsaved.forEach((line) => add(list, 'li', line));
  add(dialog, 'p', td('closeText')).id = 'close-text';
  const row = add(dialog, 'div', '', 'actions');
  const anyway = add(row, 'button', td('nativeCloseAnyway'), 'btn');
  const keep = add(row, 'button', td('nativeKeepOpen'), 'btn primary');
  document.body.append(dialog);
  dialog.showModal();
  keep.focus();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => { resolve(dialog.returnValue === 'close'); dialog.remove(); });
    anyway.addEventListener('click', () => dialog.close('close'));
    keep.addEventListener('click', () => dialog.close());
  });
}
