// Update links when targets change without the app having done it itself:
//   - renames from outside (git mv, file manager): a file disappears, shortly after one with the same
//     content or the same name appears elsewhere → offer "Update links".
//   - heading renamed: links to the old anchor → offer "Update links" for them.
// Inside the app, ops.ts (relocate) already updates the links itself when renaming.
import {
  state, getCached, getText, setText, transact, loadFiles, onFsEvent, subscribeAny, allLinks, hasFile, TEXT_EXT,
} from '../core/store';
import { nav, openFile, popTo, entryFile } from './nav';
import { pairRenames, planRelinks, isLinkSource, headingsOf, renamedHeading, rewriteLinks, linksIn, type FsEvent, type Heading, type Move } from '../core/linkCheck';
import { ext } from '../core/paths';
import { showOffer } from './linkFix';
import { t } from '../core/i18n';

const WINDOW = 4000;

// ---------------------------------------------------------------------------------------------
// Renames from outside

let events: FsEvent[] = [];
let timer = 0;

function onEvent(event: string, path: string, own: boolean) {
  if (own || (event !== 'unlink' && event !== 'add')) return;
  const now = Date.now();
  events = events.filter((e) => now - e.time < WINDOW * 2);
  // On disappearing, the old text is still in the store (for the "same content" comparison)
  events.push({ kind: event, path, time: now, text: event === 'unlink' ? getCached(path) : undefined });
  clearTimeout(timer);
  timer = window.setTimeout(() => void settle(), 700);
}

async function settle() {
  const batch = events;
  await loadFiles();
  for (const e of batch) {
    if (e.kind === 'add' && e.text === undefined && TEXT_EXT.has(ext(e.path))) e.text = await getText(e.path).catch(() => undefined);
  }
  const moves = pairRenames(batch, WINDOW);
  // The open file disappeared: follow it only if the same text appeared under a new name, otherwise say so (no guessing).
  // Only if its last event is the unlink: the batch keeps older events, and the file list may be ahead of the events.
  const open = nav.stack[0] && entryFile(nav.stack[0]);
  if (open && !hasFile(open) && batch.filter((e) => e.path === open).pop()?.kind === 'unlink') {
    const to = moves.find((m) => m.from === open && getCached(m.to) === getCached(open))?.to;
    if (to) await openFile(to);
    else { popTo(-1); nav.missing = { file: open, deleted: true }; }
  }
  if (!moves.length) return;
  const used = new Set(moves.flatMap((m) => [m.from, m.to]));
  events = events.filter((e) => !used.has(e.path));
  await offerRelink(moves);
}

/** Draft: which files change if the links follow the moves? */
async function relinkPlan(moves: Move[]) {
  const back = new Map(moves.map((m) => [m.to, m.from]));
  const files = state.files.filter((f) => f.type === 'file' && isLinkSource(f.path)).map((f) => f.path);
  await Promise.all(files.map((f) => getText(f)));
  // The moved file itself: its links were written at the old location
  const entries = files.map((f) => ({ at: back.get(f) ?? f, now: f, text: getCached(f) ?? '' }));
  return planRelinks(entries, moves);
}

async function offerRelink(moves: Move[]) {
  const plan = await relinkPlan(moves);
  if (!plan.size) return;
  const what = moves.length === 1 ? t('tools.relinkRenamedOne', { from: moves[0].from, to: moves[0].to }) : t('tools.relinkRenamedMany', { n: moves.length });
  showOffer(`${what} ${t('tools.relinkStillLinked', { n: plan.size })}`, t('tools.relinkAction'), async () => {
    const fresh = await relinkPlan(moves);
    await transact(() => { for (const [file, text] of fresh) setText(file, text, 'relink'); });
    state.notice = t('tools.relinkDone', { n: fresh.size });
  });
}

// ---------------------------------------------------------------------------------------------
// Heading renamed

/** State of the headings the links refer to (per page). */
const baseline = new Map<string, Heading[]>();
const headingTimers = new Map<string, number>();

function incoming(file: string, slug: string): number {
  const own = linksIn(file, getCached(file) ?? '', { selfAnchors: true }).filter((l) => l.target === file);
  return [...allLinks().filter((l) => l.from !== file), ...own].filter((l) => l.target === file && l.anchor?.toLowerCase() === slug).length;
}

function onTextChange(file: string) {
  if (ext(file) !== '.md') return;
  if (!baseline.has(file)) return;   // only from the first known state on
  clearTimeout(headingTimers.get(file));
  headingTimers.set(file, window.setTimeout(() => checkHeadings(file), 1200));
}

function checkHeadings(file: string) {
  const before = baseline.get(file);
  const now = headingsOf(getCached(file) ?? '');
  const r = before && renamedHeading(before, now);
  const n = r ? incoming(file, r.from) : 0;
  // While the offer is open, the old state stays the basis (the heading is probably still being typed)
  if (!r || !n) { baseline.set(file, now); return; }
  showOffer(t('tools.headingRenamedOffer', { n, from: r.from }), t('tools.headingRenamedAction'), async () => {
    const cur = headingsOf(getCached(file) ?? '');
    const rr = renamedHeading(before!, cur) ?? r;
    let count = 0;
    await transact(() => {
      for (const f of state.files) {
        if (f.type !== 'file' || !isLinkSource(f.path)) continue;
        const text = getCached(f.path);
        if (text === undefined) continue;
        const out = rewriteLinks(f.path, text, (l) => {
          if (l.target !== file || l.anchor?.toLowerCase() !== rr.from) return null;
          count++;
          return l.raw.slice(0, l.raw.indexOf('#') + 1) + rr.to;
        }, { selfAnchors: true });
        if (out !== text) setText(f.path, out, 'relink');
      }
    });
    baseline.set(file, cur);
    state.notice = t('tools.headingLinksChanged', { n: count, to: rr.to });
  }, () => baseline.set(file, headingsOf(getCached(file) ?? '')));
}

let installed = false;

/** Call after all texts have been loaded; again after the files were replaced (another space, src/lib.ts). */
export function installLinkWatch() {
  baseline.clear();
  for (const f of state.files) {
    if (f.type === 'file' && ext(f.path) === '.md') baseline.set(f.path, headingsOf(getCached(f.path) ?? ''));
  }
  if (installed) return;
  installed = true;
  onFsEvent(onEvent);
  subscribeAny((file) => {
    if (!baseline.has(file) && ext(file) === '.md' && getCached(file) !== undefined) { baseline.set(file, headingsOf(getCached(file)!)); return; }
    onTextChange(file);
  });
}
