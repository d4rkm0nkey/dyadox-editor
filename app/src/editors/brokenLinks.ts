// Broken links in the page editor: red wavy underline and struck through, tooltip "Target missing: …" with
// repair by click ("Did you mean …?", redirect all, create page, remove link).
// Plus: command "Fix link" at the cursor (md.fixLink) and dragging an entry from the tree → relative link.
import { watch } from 'vue';
import { StateEffect, type Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, hoverTooltip, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { state, getCached } from '../core/store';
import { bindCommand } from '../core/commands';
import { brokenIn, brokenAt, fixesFor, openFixPicker, problemText } from '../ui/linkFix';
import { iconEl } from '../ui/iconDom';
import { rawFor } from '../core/linkCheck';
import { ext, stem, basename } from '../core/paths';
import { t } from '../core/i18n';

const refresh = StateEffect.define<null>();

function decorations(view: EditorView, file: string): DecorationSet {
  const doc = view.state.doc;
  // Positions are only right if the store has the same state
  if ((getCached(file) ?? '') !== doc.toString()) return Decoration.none;
  const ranges = brokenIn(file).map((l) => {
    const from = l.fullStart ?? l.start, to = l.fullEnd ?? l.end;
    return Decoration.mark({ class: 'cm-broken-link', attributes: { title: `${problemText(l)} · ${t('editor.brokenLinkHint')}` } }).range(from, Math.min(to, doc.length));
  }).filter((r) => r.from < r.to);
  return Decoration.set(ranges, true);
}

function marks(file: string) {
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    private stop: () => void;
    private off: () => void;
    private frame = 0;
    constructor(readonly view: EditorView) {
      this.decorations = decorations(view, file);
      // File list or texts changed (other pages too: target created, heading renamed)
      this.stop = watch(() => [state.version, state.files], () => {
        cancelAnimationFrame(this.frame);
        this.frame = requestAnimationFrame(() => view.dispatch({ effects: refresh.of(null) }));
      });
      this.off = bindCommand('md.fixLink', () => {
        const l = brokenAt(file, view.state.selection.main.head);
        if (l) openFixPicker(l);
      }, () => view.hasFocus && !!brokenAt(file, view.state.selection.main.head));
    }
    update(u: ViewUpdate) {
      if (u.transactions.some((t) => t.effects.some((e) => e.is(refresh)))) this.decorations = decorations(u.view, file);
      else if (u.docChanged) this.decorations = this.decorations.map(u.changes);
    }
    destroy() {
      this.stop();
      this.off();
      cancelAnimationFrame(this.frame);
    }
  }, { decorations: (v) => v.decorations });
}

/** Tooltip over a broken link: problem and repairs as buttons. */
function fixTooltip(file: string) {
  return hoverTooltip((_view, pos) => {
    const l = brokenAt(file, pos);
    if (!l) return null;
    return {
      pos: l.fullStart ?? l.start,
      end: l.fullEnd ?? l.end,
      above: true,
      create: () => {
        const dom = document.createElement('div');
        dom.className = 'cm-broken-tip';
        const head = document.createElement('div');
        head.className = 'cm-broken-head';
        head.append(iconEl('warn', 14), problemText(l));
        dom.append(head);
        for (const f of fixesFor(l)) {
          const b = document.createElement('button');
          b.append(iconEl(f.icon, 14), f.label);
          if (f.detail) b.title = f.detail;
          b.onmousedown = (e) => e.preventDefault();
          b.onclick = () => { void f.run(); };
          dom.append(b);
        }
        return { dom };
      },
    };
  }, { hoverTime: 250 });
}

/** Drag an entry from the file tree into the text → relative link (images and views embedded). */
function treeDrop(file: string): Extension {
  const NODE = 'application/x-sd-node';
  return EditorView.domEventHandlers({
    dragover(e) {
      if (!e.dataTransfer?.types.includes(NODE)) return false;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'link';
      return true;
    },
    drop(e, view) {
      const data = e.dataTransfer?.getData(NODE);
      if (!data) return false;
      let node: { file?: string; dir?: string; name?: string };
      try { node = JSON.parse(data); } catch { return false; }
      const target = node.file ?? node.dir;
      if (!target || target === file) return false;
      e.preventDefault();
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
      const embed = ext(target) === '.viz' || /^\.(png|jpe?g|gif|svg|webp|avif)$/.test(ext(target));
      const title = node.name || stem(target) || basename(target);
      const insert = `${embed ? '!' : ''}[${title}](${rawFor(file, target)})`;
      view.dispatch({ changes: { from: pos, insert }, selection: { anchor: pos + insert.length }, userEvent: 'input.drop' });
      view.focus();
      return true;
    },
  });
}

const theme = EditorView.theme({
  // The mark may lie inside or outside .cm-lp-link: make both cases look the same
  '.cm-broken-link, .cm-broken-link .cm-lp-link, .cm-lp-link:has(.cm-broken-link)': {
    color: 'var(--doc-danger, #c0392b)', textDecoration: 'underline line-through wavy', textDecorationColor: 'var(--doc-danger, #c0392b)',
    textDecorationThickness: '1px', textUnderlineOffset: '3px',
  },
  '.cm-tooltip.cm-tooltip-hover:has(.cm-broken-tip)': { border: '0', background: 'transparent' },
  '.cm-broken-tip': { display: 'flex', flexDirection: 'column', gap: '2px', padding: '6px', minWidth: '220px', maxWidth: '420px',
    background: 'var(--ui-raised)', color: 'var(--ui-text)', borderRadius: 'var(--ui-r-l)', boxShadow: 'var(--ui-shadow-2)', font: '13px var(--ui-font)' },
  '.cm-broken-head': { display: 'flex', alignItems: 'center', gap: '6px', padding: '3px 6px 5px', color: 'var(--ui-danger)', fontWeight: '500' },
  '.cm-broken-tip button': { display: 'flex', alignItems: 'center', gap: '8px', border: '0', background: 'none', color: 'inherit', textAlign: 'left',
    padding: '5px 8px', borderRadius: 'var(--ui-r-s)', cursor: 'pointer', font: 'inherit' },
  '.cm-broken-tip button:hover': { background: 'var(--ui-hover)' },
  '.cm-broken-tip button:first-of-type': { color: 'var(--ui-accent)' },
});

/** Everything about links in the page editor (in all modes: edit, read, text). */
export function linkTools(file: string): Extension {
  return [marks(file), fixTooltip(file), treeDrop(file), theme];
}
