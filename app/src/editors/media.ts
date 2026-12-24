// Images and attachments in the page editor (section 3 in docs/20-wiki-luecken.md):
//   - Rendering in the live preview: image line → image (click: full screen), PDF embedded, other file as a card,
//     image in the middle of a sentence small. With the cursor on the line the raw text appears, the image stays visible below.
//   - Inserting: Ctrl+V (screenshot), drag & drop of files, command "Insert file …". Stored in the page folder,
//     name from the nearest heading, then selected for renaming (Enter/Tab or clicking elsewhere accepts).
//     Same bytes in the page folder → link the existing file. GPS data in JPEGs is removed.
//   - Orphaned attachments: if the last link to an attachment disappears, a notice asks "delete?".
//
// Undo: typing the name is not recorded step by step in the history; on accepting, one step
// "link text + renaming the file" is created, so Ctrl+Z renames the file back too (core/store.ts, recordStep).
// Another undo removes the inserted link; the file stays and then counts as orphaned
// (notice + dimmed in the tree). Deleting via the notice keeps the bytes in memory, "Undo" on the following
// notice writes them back. Binary files themselves are not in the history (store.ts only knows texts).
import { readOnly } from '../core/lock';
import { outsideSingle, single } from '../core/single';
import { EditorView, Decoration, ViewPlugin, WidgetType, keymap, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { StateField, StateEffect, Prec, RangeSetBuilder, type EditorState, type Extension, type Line } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { state as store, hasFile, loadFiles, renamePath, removePath, referencedSet, linksIn, pauseHistory, resumeHistory, recordStep, noticeNeedsFolder } from '../core/store';
import { resolveLink, basename, dirname, stem, suffix } from '../core/paths';
import {
  mediaKind, parseMediaLine, parseMediaTitle, isCardTarget, isGenericName, isAttachment, attachmentDir, suggestPath, attachmentMarkdown,
  findDuplicate, stripJpegGps, slugify, headingBefore,
} from '../core/media';
import { mediaFor, fileUrl } from '../core/mediaRender';
import { parseVideoUrl, embedHtml, bareUrlLine, startEmbed } from '../core/videoEmbed';
import { docSheet } from '../core/render';
import { cleanupEmpty } from '../core/ops';
import { runCommand } from '../core/commands';
import { getSetting } from '../core/settings';
import { backend } from '../core/backend';
import { showFullscreen } from '../ui/fullscreen';
import { engagedChanged, isEngaged } from './engaged';
import { isVisual } from './visual';
import { spaced } from './blockSpace';
import { t } from '../core/i18n';

// ---------------------------------------------------------------------------------------------
// Notices (with button)

function notice(text: string, action?: { label: string; run: () => void }) {
  store.noticeAction = action ? { text, ...action } : null;
  store.notice = text;
}

// ---------------------------------------------------------------------------------------------
// Server

/** Attachments are replaced without a version check (core/backend.ts, writeRaw). */
function writeRaw(path: string, bytes: Uint8Array): Promise<void> {
  if (readOnly.value !== null) return Promise.reject(new Error(t('content.storeReadOnly', { reason: readOnly.value })));
  if (outsideSingle(path)) return Promise.reject(new Error(noticeNeedsFolder()));
  return backend().writeRaw(path, bytes, hasFile(path));
}

async function readRaw(path: string): Promise<Uint8Array | null> {
  const r = await fetch(fileUrl(path));
  return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
}

// ---------------------------------------------------------------------------------------------
// Full screen and "Show in folder": one click handler for the live preview and rendered HTML (also in shadow roots)

function openFull(kind: string, url: string, title: string) {
  if (kind === 'pdf') {
    showFullscreen(title, (root) => {
      const f = document.createElement('iframe');
      f.src = url;
      f.title = title;
      f.style.cssText = 'display:block;border:0;width:calc(100vw - 96px);height:calc(100vh - 140px);background:#fff';
      root.appendChild(f);
    }, { fluid: true, exportable: false });
  } else {
    showFullscreen(title, (root) => {
      const img = document.createElement('img');
      img.src = url;
      img.alt = title;
      img.style.cssText = 'display:block;max-width:none';
      root.appendChild(img);
    }, { fluid: false, exportable: false });
  }
}

let clickInstalled = false;
function installClicks() {
  if (clickInstalled || typeof document === 'undefined') return;
  clickInstalled = true;
  document.addEventListener('click', (e) => {
    for (const t of e.composedPath()) {
      if (!(t instanceof HTMLElement)) continue;
      // Video card (core/videoEmbed.ts): a click inserts the player; Ctrl/⌘+click opens the video's page
      if (t.dataset.sdEmbed) {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        startEmbed(t);
        return;
      }
      if (t.dataset.sdFull) {
        e.preventDefault();
        openFull(t.dataset.sdKind ?? 'image', t.dataset.sdFull, t.dataset.sdTitle ?? '');
        return;
      }
      if (t.dataset.sdReveal) {
        e.preventDefault();
        runCommand('page.reveal', t.dataset.sdReveal);
        return;
      }
      if (t.classList.contains('cm-editor')) return;
    }
  });
}
installClicks();

// ---------------------------------------------------------------------------------------------
// Live preview: image line, PDF, card (block) and image in a sentence (small)

/** Block widget for a line with an image, PDF or attachment. */
/** Block widget for a line with an image, video, audio, PDF, attachment or a video on YouTube/Vimeo (`path` = URL). */
class MediaWidget extends WidgetType {
  constructor(readonly path: string, readonly alt: string, readonly title: string, readonly sig: string, readonly card = false, readonly external = false) { super(); }
  eq(o: MediaWidget) {
    return o.path === this.path && o.alt === this.alt && o.title === this.title && o.sig === this.sig && o.card === this.card && o.external === this.external;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement('div');
    wrap.className = `cm-lp-media cm-lp-media-${this.external ? 'embed' : this.card ? 'file' : mediaKind(this.path)}`;
    const host = document.createElement('div');
    const sr = host.attachShadow({ mode: 'open' });
    sr.adoptedStyleSheets = [docSheet];
    const video = this.external ? parseVideoUrl(this.path) : null;
    sr.innerHTML = video ? embedHtml(video, this.alt, parseMediaTitle(this.title).width) : mediaFor(this.path, this.alt, this.title, false, this.card);
    wrap.appendChild(host);
    // A click next to the rendering puts the cursor on the line (raw text); image, buttons, player and PDF handle themselves
    wrap.addEventListener('mousedown', (e) => {
      if (e.composedPath().some((x) => x instanceof HTMLElement && /^(IMG|A|BUTTON|IFRAME|VIDEO|AUDIO)$/.test(x.tagName))) return;
      e.preventDefault();
      try {
        const p = view.posAtDOM(wrap);
        view.focus();
        view.dispatch({ selection: { anchor: view.state.doc.lineAt(p).to } });
      } catch { /* no longer in the document */ }
    });
    return spaced(wrap, 8, 8);
  }
  ignoreEvent() { return true; }
}

/** Signature from the file list (present, size), so the widget renews itself when the file appears or disappears. */
function fileSig(path: string): string {
  const f = store.files.find((x) => x.path === path);
  return f ? `${f.size ?? '?'}` : store.files.length ? 'missing' : '';
}

/**
 * Block for a line that consists only of an image or an attachment link (called from livePreview.ts).
 * Without a cursor the block replaces the line; with the cursor on it the raw text stays and the rendering is below it.
 */
export function mediaLineDeco(state: EditorState, line: string, from: number, to: number, file: string, touching: boolean): { from: number; to: number; w: WidgetType; d?: Decoration } | null {
  const m = parseMediaLine(line);
  const bare = m ? null : bareUrlLine(line);
  if (!m && !bare) return null;
  // Video on YouTube or Vimeo: [Title](https://youtu.be/…), ![Title](…) or the bare URL
  const href = m?.href ?? bare!;
  if (parseVideoUrl(href)) {
    const w = new MediaWidget(href, m?.alt ?? '', m?.title ?? '', '', false, true);
    return touching ? { from: to, to, w, d: Decoration.widget({ widget: w, block: true, side: 1 }) } : { from, to, w };
  }
  if (!m) return null;
  let target = resolveLink(file, m.href);
  if (!target) return null;
  const kind = mediaKind(target);
  if (kind === 'viz' || (!m.image && !isCardTarget(target))) return null;
  // While the name is still being typed, show the inserted file instead of "missing"
  const n = state.field(naming, false);
  if (n && n.from >= from && n.to <= to) target = n.path;
  const w = new MediaWidget(target, m.alt, m.title, fileSig(target), !m.image);
  if (!touching) return { from, to, w };
  return { from: to, to, w, d: Decoration.widget({ widget: w, block: true, side: 1 }) };
}

class InlineImageWidget extends WidgetType {
  constructor(readonly path: string, readonly alt: string, readonly title: string, readonly sig: string) { super(); }
  eq(o: InlineImageWidget) { return o.path === this.path && o.alt === this.alt && o.title === this.title && o.sig === this.sig; }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-lp-inline-media';
    span.innerHTML = mediaFor(this.path, this.alt, this.title, true);
    return span;
  }
  ignoreEvent() { return true; }
}

function inlineImages(view: EditorView, file: string): DecorationSet {
  const { state } = view;
  const active = new Set<number>();
  if (view.hasFocus && state.facet(EditorView.editable) && isEngaged(state) && !isVisual(state)) for (const r of state.selection.ranges) {
    for (let l = state.doc.lineAt(r.from).number; l <= state.doc.lineAt(r.to).number; l++) active.add(l);
  }
  const b = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from, to,
      enter: (node) => {
        if (node.name !== 'Image') return undefined;
        const line: Line = state.doc.lineAt(node.from);
        if (active.has(line.number) || parseMediaLine(line.text)) return false;
        const url = node.node.getChild('URL');
        if (!url) return false;
        const target = resolveLink(file, state.doc.sliceString(url.from, url.to));
        if (!target || !['image', 'video', 'audio'].includes(mediaKind(target))) return false;
        const titleNode = node.node.getChild('LinkTitle');
        const title = titleNode ? state.doc.sliceString(titleNode.from + 1, titleNode.to - 1) : '';
        const alt = /^!\[([^\]]*)\]/.exec(state.doc.sliceString(node.from, node.to))?.[1] ?? '';
        b.add(node.from, node.to, Decoration.replace({ widget: new InlineImageWidget(target, alt, title, fileSig(target)) }));
        return false;
      },
    });
  }
  return b.finish();
}

/** Show images in the middle of a sentence small (live preview). */
export function inlineMedia(file: string): Extension {
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    files = store.files;
    constructor(view: EditorView) { this.decorations = inlineImages(view, file); }
    update(u: ViewUpdate) {
      const filesChanged = this.files !== store.files;
      this.files = store.files;
      // syntaxTree: the parser progresses in the background after scrolling (as in livePreview.ts)
      if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || filesChanged || engagedChanged(u) || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = inlineImages(u.view, file);
    }
  }, { decorations: (v) => v.decorations });
}

export const mediaTheme = EditorView.theme({
  '.cm-lp-media': { whiteSpace: 'normal', margin: '0 var(--sd-gutter)', fontFamily: 'var(--doc-font)', lineHeight: '1.5' },
  '.cm-lp-media-image': { lineHeight: '0' },
  '.cm-lp-inline-media img': { maxHeight: '2.4em', maxWidth: '12em', verticalAlign: 'middle', cursor: 'zoom-in', borderRadius: '3px' },
  '.cm-lp-inline-media a': { color: 'var(--doc-primary)', textDecorationThickness: '1px', textUnderlineOffset: '2px' },
  '.cm-lp-inline-media .sd-media-missing:not(.sd-needs-folder)': { color: 'var(--doc-danger)', fontSize: '.85em' },
});

// ---------------------------------------------------------------------------------------------
// Name of the inserted attachment: selected in the link, typing changes it, moving on renames the file

interface Naming { from: number; to: number; path: string; /** page in whose history the typing is not recorded step by step */ page: string }
const setNaming = StateEffect.define<Naming | null>();

const naming = StateField.define<Naming | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setNaming)) return e.value;
    if (!v || !tr.docChanged) return v;
    // Change outside the name (undo, external change): cancel naming
    let outside = false;
    tr.changes.iterChangedRanges((a, b) => { if (a < v.from || b > v.to) outside = true; });
    if (outside) return null;
    return { ...v, from: tr.changes.mapPos(v.from, -1), to: tr.changes.mapPos(v.to, 1) };
  },
});

/** Paths whose name is being typed: no "no longer used" for them. */
const namingPaths = new Set<string>();

function finishNaming(view: EditorView) {
  const n = view.state.field(naming, false);
  if (!n) return;
  view.dispatch({ effects: setNaming.of(null) });
  const doc = view.state.doc;
  const typed = doc.sliceString(n.from, n.to);
  const oldStem = stem(n.path);
  const original = encodeURIComponent(oldStem);
  let decoded = typed;
  try { decoded = decodeURIComponent(typed); } catch { /* % without encoding: leave as is */ }
  const clean = slugify(decoded) || oldStem;
  const done = () => setTimeout(() => namingPaths.delete(n.path), 2500);
  const next = `${dirname(n.path)}/${clean}${suffix(n.path)}`;
  const taken = clean !== oldStem && hasFile(next);
  // Name taken: link back to the inserted file
  const final = clean === oldStem || taken ? original : clean;
  if (final !== typed) view.dispatch({ changes: { from: n.from, to: n.to, insert: final } });
  // One step in the history: link text from the original to the new name plus renaming the file
  const after = view.state.doc.toString();
  const before = after.slice(0, n.from) + original + after.slice(n.from + final.length);
  resumeHistory(n.page);
  if (taken) notice(t('editor.mediaNameTaken', { name: basename(next), current: basename(n.path) }));
  if (final === original) { done(); return; }
  recordStep(n.page, before, after, [{ from: n.path, to: next }]);
  renamePath(n.path, next)
    .catch((e) => { store.error = t('editor.mediaRenameFailed', { error: (e as Error).message }); })
    .finally(done);
}

const namingKeys = Prec.highest(keymap.of(['Enter', 'Tab', 'Escape'].map((key) => ({
  key,
  run: (view: EditorView) => {
    const n = view.state.field(naming, false);
    if (!n) return false;
    finishNaming(view);
    const line = view.state.doc.lineAt(Math.min(n.from, view.state.doc.length));
    view.dispatch({ selection: { anchor: Math.min(line.to, view.state.doc.length) } });
    return true;
  },
}))));

const namingWatch = ViewPlugin.fromClass(class {
  update(u: ViewUpdate) {
    const n = u.state.field(naming, false);
    const was = u.startState.field(naming, false);
    if (was && !n && !u.transactions.some((tr) => tr.effects.some((e) => e.is(setNaming)))) {
      // cancelled (e.g. undo while naming): history on again, the file may count as orphaned
      resumeHistory(was.page);
      namingPaths.delete(was.path);
    }
    if (!n) return;
    const sel = u.state.selection.main;
    const left = sel.from < n.from || sel.to > n.to || (u.focusChanged && !u.view.hasFocus);
    if (left) queueMicrotask(() => finishNaming(u.view));
  }
});

// ---------------------------------------------------------------------------------------------
// Inserting

/** Inserts files into the page (at `pos`, otherwise at the cursor). */
export async function insertAttachments(view: EditorView, page: string, files: File[], pos?: number) {
  if (!files.length) return;
  if (!view.state.facet(EditorView.editable)) { notice(t('editor.mediaSwitchToEdit')); return; }
  if (single.value) { noticeNeedsFolder(); return; }
  finishNaming(view);
  const at = Math.min(pos ?? view.state.selection.main.head, view.state.doc.length);
  const text = view.state.doc.toString();
  const dir = attachmentDir(page);
  const removeGps = getSetting('media.removeLocation');
  const lines: { md: string; path: string; fresh: boolean }[] = [];
  const messages: string[] = [];
  const taken = new Set<string>();
  for (const f of files) {
    let bytes: Uint8Array = new Uint8Array(await f.arrayBuffer());
    if (removeGps) {
      const r = stripJpegGps(bytes);
      if (r.removed) { bytes = r.bytes; messages.push(t('editor.mediaGpsRemoved', { name: f.name || t('editor.mediaPhoto') })); }
    }
    const dup = await findDuplicate(bytes, dir, store.files, readRaw);
    let path = dup ?? '';
    if (dup) messages.push(t('editor.mediaDuplicate', { name: basename(dup) }));
    else {
      path = suggestPath({ page, text, pos: at, name: f.name, mime: f.type, taken: (p) => taken.has(p) || hasFile(p) || store.files.some((x) => x.path === p) });
      try {
        await writeRaw(path, bytes);
      } catch (e) {
        store.error = t('editor.mediaSaveFailed', { name: f.name || basename(path), error: (e as Error).message });
        continue;
      }
    }
    taken.add(path);
    // Description: for images the heading, for files the original name
    const alt = (mediaKind(path) === 'image' || isGenericName(f.name) ? headingBefore(text, at) : stem(f.name)) || stem(path);
    lines.push({ md: attachmentMarkdown(page, path, alt), path, fresh: !dup });
  }
  if (!lines.length) return;
  await loadFiles();
  // As a separate paragraph: into an empty line, otherwise after the line with a blank line in between
  const doc = view.state.doc;
  const line = doc.lineAt(Math.min(at, doc.length));
  const empty = !line.text.trim();
  const prevFull = line.number > 1 && !!doc.line(line.number - 1).text.trim();
  const nextFull = line.number < doc.lines && !!doc.line(line.number + 1).text.trim();
  const prefix = empty ? (prevFull ? '\n' : '') : '\n\n';
  const body = lines.map((l) => l.md).join('\n\n');
  const insertAt = empty ? line.from : line.to;
  const insert = prefix + body + (nextFull ? '\n' : '');
  const effects: StateEffect<unknown>[] = [];
  let selection: { anchor: number; head?: number } = { anchor: insertAt + prefix.length + body.length };
  // A new attachment: select the file name in the link so one can type another right away
  const last = lines[lines.length - 1];
  if (lines.length === 1 && last.fresh) {
    const name = encodeURIComponent(stem(last.path));
    const urlStart = last.md.lastIndexOf('](') + 2;
    const off = last.md.indexOf(name, Math.max(urlStart, last.md.lastIndexOf('/') + 1));
    if (off >= urlStart) {
      const from = insertAt + prefix.length + off;
      selection = { anchor: from, head: from + name.length };
      effects.push(setNaming.of({ from, to: from + name.length, path: last.path, page }));
      namingPaths.add(last.path);
    }
  }
  view.dispatch({ changes: { from: insertAt, insert }, selection, effects, scrollIntoView: true, userEvent: 'input.paste' });
  // Do not record typing the name step by step (finishNaming creates one step with renaming)
  if (effects.length) pauseHistory(page);
  view.focus();
  if (messages.length) notice(messages.join(' '));
}

/** Open the browser's file picker and insert the chosen files ("Insert file …"). */
export function pickAttachments(view: EditorView, page: string) {
  if (single.value) { noticeNeedsFolder(); return; }
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.style.display = 'none';
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.remove();
    void insertAttachments(view, page, files);
  });
  document.body.appendChild(input);
  input.click();
}

/** Files from the clipboard: only if no text comes along (Word/Excel additionally put an image there). */
function clipboardFiles(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files = [...dt.files];
  if (!files.length) for (const it of dt.items) if (it.kind === 'file') { const f = it.getAsFile(); if (f) files.push(f); }
  if (!files.length) return [];
  if (dt.getData('text/plain').trim()) return [];
  return files;
}

// ---------------------------------------------------------------------------------------------
// Orphaned attachments: if the last link disappears, ask

function attachmentTargets(file: string, text: string): Set<string> {
  return new Set(linksIn(file, text).map((l) => l.target).filter((t) => isAttachment(t, hasFile)));
}

async function deleteAttachment(path: string) {
  const bytes = await readRaw(path);
  if (!bytes) { notice(t('editor.mediaGone', { name: basename(path) })); return; }
  await removePath(path);
  await cleanupEmpty(dirname(path));
  notice(t('editor.mediaDeleted', { name: basename(path) }), {
    label: t('editor.undo'),
    run: () => {
      writeRaw(path, bytes)
        .then(loadFiles)
        .then(() => notice(t('editor.mediaRestored', { name: basename(path) })))
        .catch((e) => { store.error = t('editor.mediaRestoreFailed', { error: (e as Error).message }); });
    },
  });
}

function orphanWatch(file: string) {
  return ViewPlugin.fromClass(class {
    prev: Set<string>;
    timer = 0;
    constructor(view: EditorView) { this.prev = attachmentTargets(file, view.state.doc.toString()); }
    update(u: ViewUpdate) {
      if (!u.docChanged) return;
      // Undo/redo and external changes: remember the targets of this intermediate state, otherwise an
      // attachment would get lost that was linked only briefly (between two quick Ctrl+Z)
      if (u.transactions.some((tr) => tr.docChanged && !tr.isUserEvent('input') && !tr.isUserEvent('delete'))) {
        for (const t of attachmentTargets(file, u.state.doc.toString())) this.prev.add(t);
      }
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.check(u.view), 1200);
    }
    check(view: EditorView) {
      const now = attachmentTargets(file, view.state.doc.toString());
      const gone = [...this.prev].filter((p) => !now.has(p) && !namingPaths.has(p));
      // Remember new targets, drop vanished ones only if they are really gone
      this.prev = now;
      if (!gone.length) return;
      const used = referencedSet();
      const orphans = gone.filter((p) => hasFile(p) && !used.has(p));
      if (!orphans.length) return;
      const p = orphans[0];
      notice(t('editor.mediaOrphan', { name: basename(p) }), { label: t('common.delete'), run: () => void deleteAttachment(p) });
    }
    destroy() { clearTimeout(this.timer); }
  });
}

// ---------------------------------------------------------------------------------------------

/** Inserting via Ctrl+V and drag & drop, renaming after inserting, notice for orphaned attachments. */
export function attachments(file: string): Extension {
  return [
    naming,
    namingKeys,
    namingWatch,
    orphanWatch(file),
    Prec.high(EditorView.domEventHandlers({
      paste(e, view) {
        const files = clipboardFiles(e.clipboardData);
        if (!files.length) return false;
        e.preventDefault();
        void insertAttachments(view, file, files);
        return true;
      },
      // Only files from outside (explorer, desktop). Entries from our own tree carry their own type
      // (application/x-sd-node) and are passed on to the link handler.
      drop(e, view) {
        const dt = e.dataTransfer;
        if (!dt || !dt.files.length || [...dt.types].some((t) => t.startsWith('application/x-sd'))) return false;
        e.preventDefault();
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? undefined;
        void insertAttachments(view, file, [...dt.files], pos);
        return true;
      },
    })),
  ];
}
