// Page header and backlinks in the live preview (docs/23-entscheidungen.md, sections 3 and 4):
//   - The YAML header appears as a properties bar (core/properties.ts), collapsed by default so it does not
//     compete with the heading; the status stays visible and a superseded or rejected page gets a band above it.
//     Expanded, a click on it shows the YAML text, a click on the status opens a menu and a click on another value an
//     input field (date field for dates, lists comma separated); both change only the line of that key.
//   - At the end of the page "Linked from (n)" is shown collapsed.
// Both are redrawn when another page changes (e.g. a new decision that supersedes this one).
import { isPage } from '../core/paths';
import { EditorView, Decoration, ViewPlugin, WidgetType, type DecorationSet } from '@codemirror/view';
import { StateField, StateEffect, RangeSetBuilder, type EditorState, type Extension } from '@codemirror/state';
import { frontmatterRange, frontmatterEdit, frontmatterRemoveEdit, readFrontmatter, asText } from '../core/frontmatter';
import { propertiesHtml, propertyItems, statusBandHtml, backlinksMarkdown, keyLabel, DATE_RE } from '../core/properties';
import { statusChoices, supersededWord } from '../core/status';
import { supersededBy } from '../core/backlinkIndex';
import { backlinkIndex } from '../core/backlinks';
import { getCached, subscribeAny } from '../core/store';
import { pageTitle } from '../core/printDoc';
import { mount, docSheet } from '../core/render';
import { openPicker } from '../core/commands';
import { isEngaged, engagedChanged } from './engaged';
import { isVisual, shownAsText } from './visual';
import { spaced } from './blockSpace';
import { isTemplateFile } from '../core/templates';
import { t } from '../core/i18n';
import { iconEl } from '../ui/iconDom';

const refreshProps = StateEffect.define<null>();

/** Files whose properties bar the user expanded (kept for the session, across redraws and tab switches) */
const expandedFiles = new Set<string>();

const titleOf = (p: string) => {
  const text = getCached(p);
  return text === undefined ? undefined : pageTitle(p, text);
};

class PropsWidget extends WidgetType {
  constructor(readonly html: string, readonly band: string, readonly status: string, readonly file: string, readonly open: boolean, readonly count: number) { super(); }
  eq(o: PropsWidget) { return o.html === this.html && o.band === this.band && o.status === this.status && o.file === this.file && o.open === this.open && o.count === this.count; }
  toDOM(view: EditorView) {
    const open = this.open && !!this.html;
    const wrap = document.createElement('div');
    wrap.className = `cm-lp-props${open ? ' open' : ''}`;
    const shadow = (html: string, className: string) => {
      const host = document.createElement('div');
      host.className = className;
      const sr = host.attachShadow({ mode: 'open' });
      sr.adoptedStyleSheets = [docSheet];
      mount(sr, html, { file: this.file, base: -1, depth: 0, editable: false });
      return host;
    };
    // Superseded or rejected: a band above everything, visible collapsed too
    if (this.band) wrap.appendChild(shadow(this.band, 'cm-lp-props-band'));
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cm-lp-props-toggle';
    btn.setAttribute('aria-expanded', String(open));
    btn.title = open ? t('editor.collapse') : t('editor.expand');
    const label = document.createElement('span');
    label.textContent = t('editor.propsToggle');
    btn.append(iconEl(open ? 'chevron-down' : 'chevron-right', 14), label);
    if (!this.html) btn.title = t('editor.propsClickToEdit');
    if (!open) {
      const meta = document.createElement('span');
      meta.className = 'cm-lp-props-meta';
      meta.textContent = t('editor.propsCount', { n: this.count });
      btn.append(meta);
    }
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); });
    const editYaml = () => {
      view.focus();
      view.dispatch({ selection: { anchor: Math.min(4, view.state.doc.length) }, scrollIntoView: true });
    };
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      // Broken YAML: nothing to expand, show the YAML text instead
      if (!this.html) { editYaml(); return; }
      if (this.open) expandedFiles.delete(this.file); else expandedFiles.add(this.file);
      view.dispatch({ effects: refreshProps.of(null) });
    });
    // Another value: edited in place; Enter or leaving the field writes its line (empty removes it), Escape keeps it
    const editValue = (prop: HTMLElement, key: string, raw: unknown) => {
      const value = asText(raw);
      const input = document.createElement('input');
      input.className = 'sd-prop-input';
      input.type = DATE_RE.test(value) ? 'date' : 'text';
      input.value = value;
      input.setAttribute('aria-label', keyLabel(key));
      const shown = [...prop.childNodes];
      prop.replaceChildren(prop.querySelector('.sd-prop-k')!, ' ', input);
      let done = false;
      const finish = (save: boolean) => {
        if (done) return;
        done = true;
        prop.replaceChildren(...shown);
        const v = input.value.trim();
        if (!save || v === value) return;
        const doc = view.state.doc.toString();
        const next = Array.isArray(raw) ? v.split(',').map((s) => s.trim()).filter(Boolean) : v;
        view.dispatch({ changes: v ? frontmatterEdit(doc, key, next) : frontmatterRemoveEdit(doc, key)!, userEvent: 'input' });
      };
      // Field keys like in the search panel (editors/find.ts), not app commands
      input.onkeydown = (e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        finish(e.key === 'Enter');
        view.focus();
      };
      input.addEventListener('blur', () => finish(true));
      input.focus();
    };
    // Click on the status: menu that changes only `status:`; on another value: input field; elsewhere: show the YAML text
    const onMouseDown = (e: MouseEvent) => {
      const path = e.composedPath();
      if (path.some((x) => x instanceof HTMLAnchorElement || x instanceof HTMLInputElement)) return;
      e.preventDefault();
      const el = path.find((x): x is HTMLElement => x instanceof HTMLElement && (x.classList.contains('sd-status') || x.classList.contains('sd-prop-fix')));
      const data = readFrontmatter(view.state.doc.toString()).data;
      const status = asText(data.status);
      const set = (value: string) => view.dispatch({ changes: frontmatterEdit(view.state.doc.toString(), 'status', value), userEvent: 'input' });
      if (el?.classList.contains('sd-prop-fix')) { set(supersededWord(status)); return; }
      if (el?.classList.contains('sd-status')) {
        const choices = [...new Set([...statusChoices(status), status].filter(Boolean))];
        // The current status gets the check, the others the dot in their color
        openPicker(t('editor.propsSetStatus'), choices.map((c) => (c === status
          ? { key: c, label: c, detail: t('editor.propsCurrent'), icon: 'check', run: () => set(c) }
          : { key: c, label: c, status: c, run: () => set(c) })));
        return;
      }
      const prop = path.find((x): x is HTMLElement => x instanceof HTMLElement && x.classList.contains('sd-prop'));
      const key = prop?.dataset.key;
      // (not "superseded by", which comes from the other pages)
      if (prop && key && key !== 'status' && key in data) { editValue(prop, key, data[key]); return; }
      editYaml();
    };
    const row = document.createElement('div');
    row.className = 'cm-lp-props-row';
    row.appendChild(btn);
    wrap.appendChild(row);
    if (!open) {
      // Collapsed, the status stays visible (and clickable)
      if (this.status) row.appendChild(shadow(`<div class="sd-prop-status">${this.status}</div>`, 'cm-lp-props-status')).addEventListener('mousedown', onMouseDown);
      return spaced(wrap, 0, 4);
    }
    const host = shadow(this.html, 'cm-lp-props-body');
    host.title = t('editor.propsClickToEdit');
    host.addEventListener('mousedown', onMouseDown);
    wrap.appendChild(host);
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
    const opts = { titleOf, supersededBy: supersededBy(index, file), interactive: true };
    const html = propertiesHtml(file, text, opts);
    // Only hidden keys (`width`, `order` …) or `properties: false`: no bar, and the blank lines after the header are
    // hidden too, so the first line stands where it would without a header. Broken YAML keeps the bar to show it is there.
    const bar = !!html || !!readFrontmatter(text).error;
    const to = bar ? r.to : r.to + /^(?:[ \t]*\n)*/.exec(text.slice(r.to))![0].length;
    const end = text[to - 1] === '\n' ? to - 1 : to;
    // The visual mode never shows the YAML, the bar is the way to edit it (editors/visual.ts)
    const touching = isVisual(state) ? shownAsText(state, 0, end) : isEngaged(state) && (sel.empty ? sel.head > 0 && sel.head <= end : sel.from <= end);
    if (!touching) {
      const items = html ? propertyItems(file, text, opts) : [];
      const status = items.find((i) => i.key === 'status')?.html ?? '';
      const widget = bar ? new PropsWidget(html, statusBandHtml(file, text, opts), status, file, expandedFiles.has(file), items.length) : undefined;
      b.add(0, end, Decoration.replace({ widget, block: true }));
    }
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
        if (changed === file || !isPage(changed)) return;
        clearTimeout(this.timer);
        this.timer = window.setTimeout(() => view.dispatch({ effects: refreshProps.of(null) }), 200);
      });
    }
    destroy() { this.unsub(); clearTimeout(this.timer); }
  });
  const theme = EditorView.theme({
    // The arrow hangs into the left margin like a <details> head, the label starts on the text edge (23px: padding, arrow, gap)
    '.cm-lp-props': { margin: '0 var(--sd-gutter) 0 calc(var(--sd-gutter) - 23px)', whiteSpace: 'normal', fontFamily: 'var(--doc-font)' },
    '.cm-lp-props-toggle': { display: 'inline-flex', alignItems: 'center', gap: '5px', border: '0', background: 'transparent', color: 'var(--doc-muted)',
      font: '600 .82em var(--doc-font)', padding: '2px 8px 2px 4px', borderRadius: 'var(--doc-radius-s)', cursor: 'pointer' },
    '.cm-lp-props-toggle:hover': { background: 'var(--ui-hover)' },
    '.cm-lp-props-toggle svg': { flex: 'none' },
    '.cm-lp-props-meta': { fontWeight: '400', marginLeft: '2px' },
    '.cm-lp-props-row': { display: 'flex', alignItems: 'center', gap: '6px' },
    '.cm-lp-props-status': { cursor: 'pointer' },
    '.cm-lp-props-band': { margin: '0 0 2px 23px' },
    '.cm-lp-props-body': { cursor: 'pointer', margin: '4px 0 0 23px' },
    '.cm-lp-backlinks': { margin: '24px var(--sd-gutter) 0', whiteSpace: 'normal', fontFamily: 'var(--doc-font)' },
  });
  return [field, watch, theme];
}
