// Cursors and selections of other people in a live file (core/live.ts): a bar in their colour with their name above
// it, the selection tinted. The name always shows, so the colours need not be told apart (theme/app.css, --ui-peer-*).
// Positions come from the server as the other browser sent them; between two updates they move with the text.
import { Facet, StateEffect, StateField, type EditorState } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import type { LivePerson } from '../core/live';
import { t } from '../core/i18n';

/** Where a position of someone else is drawn (the visual mode moves it out of hidden characters, editors/visual.ts). */
export const peerPosition = Facet.define<(state: EditorState, pos: number) => number>();

/** The people with this file open (without the own tab). */
export const setPeers = StateEffect.define<LivePerson[]>();

class Caret extends WidgetType {
  constructor(readonly name: string, readonly color: number) { super(); }
  eq(other: Caret) { return other.name === this.name && other.color === this.color; }
  toDOM() {
    const el = document.createElement('span');
    el.className = `sd-peer-caret sd-peer-${this.color}`;
    el.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'sd-peer-name';
    name.textContent = this.name;
    el.append(name);
    return el;
  }
  ignoreEvent() { return true; }
}

function build(state: EditorState, people: LivePerson[]): DecorationSet {
  const adjust = state.facet(peerPosition);
  const clamp = (n: number) => adjust.reduce((p, f) => f(state, p), Math.max(0, Math.min(state.doc.length, n)));
  const marks = [];
  for (const p of people) {
    const color = ((p.color % 8) + 8) % 8;
    // The name with how the person writes, so one knows whether they see the Markdown characters
    const label = p.mode ? `${p.name || p.user} · ${t(p.mode === 'visual' ? 'settings.editorWritingOptVisual' : 'settings.editorWritingOptMarkdown')}` : p.name || p.user;
    for (const r of p.ranges) {
      const from = clamp(Math.min(r.anchor, r.head)), to = clamp(Math.max(r.anchor, r.head));
      if (from < to) marks.push(Decoration.mark({ class: `sd-peer-sel sd-peer-${color}` }).range(from, to));
      marks.push(Decoration.widget({ widget: new Caret(label, color), side: 1 }).range(clamp(r.head)));
    }
  }
  return Decoration.set(marks, true);
}

const peers = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setPeers)) return build(tr.state, e.value);
    return tr.docChanged ? value.map(tr.changes) : value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const colors = Object.fromEntries([...Array(8).keys()].map((i) => [`.sd-peer-${i}`, { '--sd-peer': `var(--ui-peer-${i})` }]));

const theme = EditorView.baseTheme({
  ...colors,
  '.sd-peer-sel': { backgroundColor: 'color-mix(in srgb, var(--sd-peer) 22%, transparent)' },
  '.sd-peer-caret': { position: 'relative', display: 'inline-block', width: '0', height: '1.2em', verticalAlign: 'text-bottom', borderLeft: '2px solid var(--sd-peer)', marginLeft: '-1px', marginRight: '-1px', pointerEvents: 'none' },
  // A pill: people are the one thing drawn round (docs/34-gestaltung.md)
  '.sd-peer-name': { position: 'absolute', left: '-2px', bottom: '100%', padding: '0 6px', borderRadius: '999px', background: 'var(--sd-peer)', color: 'var(--ui-peer-ink)', font: '600 11px/16px var(--ui-font)', whiteSpace: 'nowrap', userSelect: 'none' },
});

/** The extension for an editor of a live file; people come with setPeers. */
export const remoteCursors = () => [peers, theme];
