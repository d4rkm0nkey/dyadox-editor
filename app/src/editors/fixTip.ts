// The small window over a marked place in the text: what is wrong there and the repairs as buttons. Used for broken
// links (brokenLinks.ts) and for problems of components and diagrams (problems.ts).
import { EditorView } from '@codemirror/view';
import { iconEl } from '../ui/iconDom';

export interface Repair { icon: string; label: string; detail?: string; run(): void }

export function fixTip(entries: { message: string; warning?: boolean; repairs: Repair[] }[]): HTMLElement {
  const dom = document.createElement('div');
  dom.className = 'cm-fix-tip';
  for (const e of entries) {
    const head = document.createElement('div');
    head.className = `cm-fix-head${e.warning ? ' warning' : ''}`;
    const text = document.createElement('span');
    text.textContent = e.message;
    head.append(iconEl('warn', 14), text);
    dom.append(head);
    for (const r of e.repairs) {
      const b = document.createElement('button');
      b.append(iconEl(r.icon, 14), r.label);
      if (r.detail) b.title = r.detail;
      b.onmousedown = (ev) => ev.preventDefault();
      b.onclick = () => r.run();
      dom.append(b);
    }
  }
  return dom;
}

export const fixTipTheme = EditorView.theme({
  '.cm-tooltip.cm-tooltip-hover:has(.cm-fix-tip)': { border: '0', background: 'transparent' },
  '.cm-fix-tip': { display: 'flex', flexDirection: 'column', gap: '2px', padding: '6px', minWidth: '220px', maxWidth: '420px',
    background: 'var(--ui-raised)', color: 'var(--ui-text)', borderRadius: 'var(--ui-r-l)', boxShadow: 'var(--ui-shadow-2)', font: '13px var(--ui-font)' },
  '.cm-fix-head': { display: 'flex', alignItems: 'flex-start', gap: '6px', padding: '3px 6px 5px', color: 'var(--ui-danger)', fontWeight: '600', lineHeight: '1.4' },
  '.cm-fix-head.warning': { color: 'var(--ui-warn)' },
  '.cm-fix-head .sd-icon-wrap': { paddingTop: '2px' },
  '.cm-fix-tip button': { display: 'flex', alignItems: 'center', gap: '8px', border: '0', background: 'none', color: 'inherit', textAlign: 'left',
    padding: '5px 8px', borderRadius: 'var(--ui-r-s)', cursor: 'pointer', font: 'inherit' },
  '.cm-fix-tip button:hover': { background: 'var(--ui-hover)' },
  '.cm-fix-tip button:first-of-type': { color: 'var(--ui-accent)' },
});
