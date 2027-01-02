// Shared logic for plugin editors: read/write raw text, attributes, layout, moving out into a file.
import { ref, onBeforeUnmount, computed } from 'vue';
import { getCached, replaceRange, subscribe, readLayout, writeLayout, layoutPath, ensureLayoutLoaded, type Positions, state, transact, noticeNeedsFolder } from '../core/store';
import { single } from '../core/single';
import { readElement, type Attr } from '../core/scan';
import { pluginFor } from '../core/registry';
import { contentProblems } from '../core/problems';
import { docTypes, type Checks } from './problems';
import { layoutKeyFor } from '../core/render';
import { setOpenTagAttrs, ensureId, extractToViz } from '../core/ops';
import { replaceTopWithPlugin, nav, type Entry } from '../ui/nav';
import { ext, stem } from '../core/paths';
import { t } from '../core/i18n';

export function usePluginEntry(entry: Entry) {
  if (entry.kind !== 'plugin') throw new Error('not a plugin entry');
  const r = entry.ref;
  const version = ref(0);
  const ORIGIN = Symbol('plugin');

  const el = computed(() => { void version.value; return readElement(getCached(r.file) ?? '', r.start); });
  const def = computed(() => pluginFor(el.value?.name ?? entry.tag)!);
  const raw = computed(() => { const e = el.value; return e ? (getCached(r.file) ?? '').slice(e.innerStart, e.innerEnd) : ''; });
  const attrs = computed<Attr[]>(() => el.value?.attrs ?? []);
  const attrMap = computed(() => Object.fromEntries(attrs.value.map((a) => [a.name, a.value])));
  /** For the marks in the source (problems.ts): a new function when an attribute or the type changes, so that it is checked again */
  const checks = computed<Checks>(() => { const d = def.value, a = attrMap.value; return { now: (text) => (d ? contentProblems(text, a, d, docTypes) : []) }; });
  const isViz = computed(() => ext(r.file) === '.viz');
  const layoutKey = computed(() => layoutKeyFor(def.value, attrMap.value.id, getCached(r.file) ?? '', r.start));
  const positions = computed<Positions | undefined>(() => { void version.value; return readLayout(r.file)[layoutKey.value]; });

  const bump = () => version.value++;
  const unsubs = [subscribe(r.file, bump), subscribe(layoutPath(r.file), bump)];
  ensureLayoutLoaded(r.file).then(bump);
  onBeforeUnmount(() => unsubs.forEach((u) => u()));

  function setRaw(next: string) {
    const e = el.value;
    if (!e || next === raw.value) return;
    replaceRange(r.file, e.innerStart, e.innerEnd, next, ORIGIN);
  }

  function setAttr(name: string, value: string | null) {
    const list = attrs.value.filter((a) => a.name !== name);
    if (value !== null && value !== '') {
      const i = attrs.value.findIndex((a) => a.name === name);
      if (i >= 0) list.splice(i, 0, { name, value });
      else list.push({ name, value });
    }
    setOpenTagAttrs(r.file, r.start, list);
  }

  /** Can elements be placed by hand? With a single file (core/single.ts) not: the notice says so, the caller draws again. */
  function canPlace(): boolean {
    if (!single.value) return true;
    noticeNeedsFolder();
    return false;
  }

  /** Saves positions in the layout.json of the page or view; adds an id if needed. */
  function savePositions(p: Positions | null) {
    // Without the folder there is no layout.json: new elements are placed automatically (before an id is written into the page)
    if (single.value) return;
    const id = ensureId(r.file, r.start, def.value.alias);
    writeLayout(r.file, id, p);
  }

  /** Asks and moves the inline diagram into a viz file (needed for custom HTML in elements). */
  function requireViz(reason: string) {
    if (isViz.value) return true;
    if (single.value) { noticeNeedsFolder(); return false; }
    nav.dialog = {
      kind: 'confirm',
      title: t('diagramEditor.extractTitle'),
      text: t('diagramEditor.extractText', { reason, page: stem(r.file), folder: stem(r.file) }),
      actions: [{
        label: t('diagramEditor.extractAction'), primary: true,
        run: async () => {
          const viz = await transact(() => extractToViz(r.file, r.start));
          await replaceTopWithPlugin(viz, 0);
          state.notice = t('diagramEditor.extractDone', { file: viz });
        },
      }],
    };
    return false;
  }

  return { ref: r, version, el, def, raw, attrs, attrMap, checks, layoutKey, positions, setRaw, setAttr, savePositions, canPlace, requireViz, ORIGIN };
}
