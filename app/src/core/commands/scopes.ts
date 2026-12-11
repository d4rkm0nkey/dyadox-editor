// Where keys apply. An element marks its scope with `data-scope="…"`; active are all scopes from the focused element
// outwards plus `global`. If the focus is nowhere (body), the scope of the open editor applies. Overlays (fullscreen,
// palette) lock everything below them with pushModal().
import { reactive, computed } from 'vue';

/** Open overlays, the topmost last. */
const modal = reactive<string[]>([]);

/** The scope of the topmost open overlay, if any. */
export function topModal(): string | undefined {
  return modal[modal.length - 1];
}

/** Open an overlay: until it closes only shortcuts of this scope apply. */
export function pushModal(scope: string): () => void {
  modal.push(scope);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const i = modal.lastIndexOf(scope);
    if (i >= 0) modal.splice(i, 1);
  };
}

export const modalOpen = computed(() => modal.length > 0);

function scopesFrom(el: Element | null): string[] {
  const out: string[] = [];
  let cur: Element | null = el;
  while (cur) {
    const s = cur.closest('[data-scope]');
    if (!s) {
      // continue searching outwards from a shadow root
      const root = cur.getRootNode();
      cur = root instanceof ShadowRoot ? root.host : null;
      continue;
    }
    out.push(s.getAttribute('data-scope')!);
    cur = s.parentElement;
  }
  return out;
}

/** The focused element, also inside shadow roots (diagrams): document.activeElement is only their host. */
export function focusedElement(): Element | null {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

/** Active scopes, most specific first, `global` last. */
export function activeScopes(): string[] {
  if (modal.length) return [modal[modal.length - 1]];
  // Old dialogs (DialogHost, DiagramPicker) handle their keys themselves
  if (document.querySelector('.backdrop')) return ['dialog'];
  const focused = focusedElement();
  let s = scopesFrom(focused && focused !== document.body ? focused : null);
  if (!s.length) s = scopesFrom(document.querySelector('[data-editor-root] [data-scope]'));
  return [...s, 'global'];
}
