// Page header and backlinks in the live preview (docs/23-entscheidungen.md, sections 3 and 4):
//   - The YAML header appears as a properties bar (core/properties.ts). A click on it shows the YAML text,
//     a click on the status opens a menu that only changes the line `status:`.
//   - At the end of the page "Linked from (n)" is shown collapsed.
// Both are redrawn when another page changes (e.g. a new decision that supersedes this one).
import { EditorView, Decoration, ViewPlugin, WidgetType, type DecorationSet } from '@codemirror/view';
import { StateField, StateEffect, RangeSetBuilder, type EditorState, type Extension } from '@codemirror/state';
import { frontmatterRange, frontmatterEdit, readFrontmatter, asText } from '../core/frontmatter';
import { propertiesHtml, backlinksMarkdown } from '../core/properties';
import { statusChoices, supersededWord } from '../core/status';
import { supersededBy } from '../core/backlinkIndex';
import { backlinkIndex } from '../core/backlinks';
import { getCached, subscribeAny } from '../core/store';
import { pageTitle } from '../core/printDoc';
import { mount, docSheet } from '../core/render';
import { openPicker } from '../core/commands';
import { isEngaged, engagedChanged } from './engaged';
import { spaced } from './blockSpace';
import { isTemplateFile } from '../core/templates';
import { t } from '../core/i18n';

const refreshProps = StateEffect.define<null>();

const titleOf = (p: string) => {
  const text = getCached(p);
  return text === undefined ? undefined : pageTitle(p, text);
};

class PropsWidget extends WidgetType {
  constructor(readonly html: string, readonly file: string) { super(); }
  eq(o: PropsWidget) { return o.html === this.html && o.file === this.file; }
  toDOM(view: EditorView) {
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-props';
    wrap.title = t('editor.propsClickToEdit');
    const host = document.createElement('div');
    const sr = host.attachShadow({ mode: 'open' });
    sr.adoptedStyleSheets = [docSheet];
    wrap.appendChild(host);
    mount(sr, this.html, { file: this.file, base: -1, depth: 0, editable: false });
    wrap.addEventListener('mousedown', (e) => {
      const path = e.composedPath();
      if (path.some((x) => x instanceof HTMLAnchorElement)) return;
      e.preventDefault();
      const el = path.find((x): x is HTMLElement => x instanceof HTMLElement && (x.classList.contains('sd-status') || x.classList.contains('sd-prop-fix')));
      const text = view.state.doc.toString();
      const status = asText(readFrontmatter(text).data.status);
      const set = (value: string) => view.dispatch({ changes: frontmatterEdit(view.state.doc.toString(), 'status', value), userEvent: 'input' });
      if (el?.classList.contains('sd-prop-fix')) { set(supersededWord(status)); return; }
      if (el?.classList.contains('sd-status')) {
        const choices = [...new Set([...statusChoices(status), status].filter(Boolean))];
        openPicker(t('editor.propsSetStatus'), choices.map((c) => ({ key: c, label: c, detail: c === status ? t('editor.propsCurrent') : undefined, icon: 'check', run: () => set(c) })));
        return;
      }
      view.focus();
      view.dispatch({ selection: { anchor: Math.min(4, view.state.doc.length) }, scrollIntoView: true });
    });
    return spaced(wrap, 0, 8);
  }
  ignoreEvent() { return true; }
}

class BacklinksWidget extends WidgetType {
  constructor(readonly md: string, readonly file: string) { super(); }
  eq(o: BacklinksWidget) { return o.md === this.md && o.file === this.file; }
  toDOM() {
    const wrap = document.createElement('div');
    wrap.className = 'cm-lp-backlinks';
    const host = document.createElement('div');
    const sr = host.attachShadow({ mode: 'open' });
    sr.adoptedStyleSheets = [docSheet];
    wrap.appendChild(host);
    mount(sr, this.md, { file: this.file, base: -1, depth: 0, editable: false });
    return wrap;
  }
  ignoreEvent() { return true; }
}

function build(state: EditorState, file: string): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const text = state.doc.toString();
  const index = backlinkIndex();
  const r = frontmatterRange(text);
  const sel = state.selection.main;
  if (r) {
    const end = text[r.to - 1] === '\n' ? r.to - 1 : r.to;
    const touching = isEngaged(state) && (sel.empty ? sel.head > 0 && sel.head <= end : sel.from <= end);
    const html = propertiesHtml(file, text, { titleOf, supersededBy: supersededBy(index, file), interactive: true });
    if (!touching && html) b.add(0, end, Decoration.replace({ widget: new PropsWidget(html, file), block: true }));
  }
  if (!isTemplateFile(file)) {
    const md = backlinksMarkdown(file, index.get(file) ?? []);
    if (md) b.add(text.length, text.length, Decoration.widget({ widget: new BacklinksWidget(md, file), side: 1, block: true }));
  }
  return b.finish();
}

/** Properties bar and "Linked from" for a page in the live preview. */
export function pageProperties(file: string): Extension {
  const field = StateField.define<DecorationSet>({
    create: (s) => build(s, file),
    update: (deco, tr) => (tr.docChanged || tr.selection || engagedChanged(tr) || tr.effects.some((e) => e.is(refreshProps)) ? build(tr.state, file) : deco),
    provide: (f) => EditorView.decorations.from(f),
  });
  // Other pages change backlinks and "superseded by"
  const watch = ViewPlugin.fromClass(class {
    unsub: () => void;
    timer = 0;
    constructor(view: EditorView) {
      this.unsub = subscribeAny((changed) => {
        if (changed === file || !changed.endsWith('.md')) return;
        clearTimeout(this.timer);
        this.timer = window.setTimeout(() => view.dispatch({ effects: refreshProps.of(null) }), 200);
      });
    }
    destroy() { this.unsub(); clearTimeout(this.timer); }
  });
  const theme = EditorView.theme({
    '.cm-lp-props': { cursor: 'pointer', margin: '0 40px', whiteSpace: 'normal', fontFamily: 'var(--doc-font)' },
    '.cm-lp-backlinks': { margin: '24px 40px 0', whiteSpace: 'normal', fontFamily: 'var(--doc-font)' },
  });
  return [field, watch, theme];
}
