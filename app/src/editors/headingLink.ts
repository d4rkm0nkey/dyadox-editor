// Copy a link to a heading and paste it elsewhere.
//   - Copy: command "Copy link to section" (section at the cursor) or click on the link icon next to a heading.
//     The clipboard gets a Markdown link with the path from the docs root, so it is readable outside too (chat, ticket).
//   - Paste into a page: if the text is exactly the last copied link, the path is written relative to the target page
//     (on the same page only "#anchor"). So the link is right at once, no matter in which folder it is pasted.
import { EditorView, WidgetType } from '@codemirror/view';
import { Facet, Prec, type Extension } from '@codemirror/state';
import { headingAt, headingLink, type Heading } from '../core/linkCheck';
import { showNotice } from '../core/commands';
import { t } from '../core/i18n';
import { iconEl } from '../ui/iconDom';

/** Page the editor shows (for the link button that is created in the shared live preview plugin). */
export const pageFile = Facet.define<string, string>({ combine: (v) => v[0] ?? '' });

let last: { clip: string; target: string; heading: Heading } | null = null;

function copy(target: string, h: Heading) {
  const clip = headingLink('', target, h);
  last = { clip, target, heading: h };
  const done = () => showNotice(t('editor.headingLinkCopied', { heading: h.text }));
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(clip).then(done, () => showNotice(t('editor.copyNoPermission')));
  else showNotice(t('editor.copyImpossible'));
}

/** Copy a link to the section at the cursor. Without a heading before it: false. */
export function copyHeadingLink(view: EditorView, file: string, pos = view.state.selection.main.head): boolean {
  const h = headingAt(view.state.doc.toString(), pos);
  if (!h) return false;
  copy(file, h);
  return true;
}

export const hasHeadingAt = (view: EditorView, pos = view.state.selection.main.head) => !!headingAt(view.state.doc.toString(), pos);

/** Small link button at the end of a heading, visible on hover. */
export class HeadingLinkWidget extends WidgetType {
  eq() { return true; }
  toDOM(view: EditorView) {
    const b = document.createElement('button');
    b.className = 'cm-lp-hlink';
    b.append(iconEl('link', 16));
    b.title = t('editor.headingLinkCopy');
    b.tabIndex = -1;
    // Mouse shortcut; the keyboard has the command md.copyHeadingLink. Hidden, so it does not become part of the heading's name
    b.setAttribute('aria-hidden', 'true');
    b.onmousedown = (e) => { e.preventDefault(); e.stopPropagation(); };
    b.onclick = (e) => {
      e.preventDefault();
      const file = view.state.facet(pageFile);
      if (file) copyHeadingLink(view, file, view.state.doc.lineAt(view.posAtDOM(b)).from);
    };
    return b;
  }
  ignoreEvent() { return true; }
}

export const headingLinkTheme = EditorView.theme({
  '.cm-lp-hlink': {
    display: 'inline-flex', alignItems: 'center', verticalAlign: 'middle', marginLeft: '.4em', padding: '.15em', border: '0', borderRadius: 'var(--doc-radius-s)',
    background: 'none', cursor: 'pointer', color: 'var(--doc-muted)', lineHeight: '1', opacity: '0', transition: 'opacity var(--ui-fast)',
  },
  // Scales with the heading level, but stays small next to the text
  '.cm-lp-hlink svg': { width: '.6em', height: '.6em', minWidth: '14px', minHeight: '14px' },
  '.cm-line:hover .cm-lp-hlink, .cm-lp-hlink:focus-visible': { opacity: '1' },
  '.cm-lp-hlink:hover': { color: 'var(--doc-primary)', background: 'var(--ui-hover)' },
});

/** When pasting the last copied section link, convert the path for the target page. */
export function headingLinkPaste(file: string): Extension {
  return [
    pageFile.of(file),
    Prec.high(EditorView.domEventHandlers({
      paste(e, view) {
        if (!last || e.clipboardData?.getData('text/plain') !== last.clip) return false;
        e.preventDefault();
        const insert = headingLink(file, last.target, last.heading);
        const r = view.state.selection.main;
        view.dispatch({ changes: { from: r.from, to: r.to, insert }, selection: { anchor: r.from + insert.length }, scrollIntoView: true, userEvent: 'input.paste' });
        return true;
      },
    })),
  ];
}
