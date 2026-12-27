// A window with one file or one folder: the editor on the desktop backend, and what connects it with the native side.
import { mountEditor, type EditorCommand, type MountedEditor } from '../src/lib';
import { bridge, failure, type Boot } from './bridge';
import { desktopBackend, lockText, type DesktopBackend } from './backend';
import { ask, decide, isAsking, type Question } from './question';
import { td } from './i18n';
import { followLinks, mendMedia, preventReload, refreshMedia } from './webview';

/** Longest wait for a save when closing, then the person decides (a network drive that is gone). */
const SLOW = 8000;
const inTime = <T>(work: Promise<T>, ms = SLOW): Promise<T | 'late'> => Promise.race([work, new Promise<'late'>((done) => { setTimeout(() => done('late'), ms); })]);

export async function openDocument(el: HTMLElement, boot: Boot): Promise<void> {
  const { files } = boot;
  let editor: MountedEditor | undefined;
  let backend: DesktopBackend;
  let current: string | null = null;
  let gone = false;
  /** Changing to the folder and closing run one after the other: each takes away the editor the one before works with. */
  let turn: Promise<unknown> = Promise.resolve();
  // The store is one module with the editor: notices go through it, and closing asks it to save
  const store = () => import('../src/core/store');
  const notice = (text: string) => void store().then(({ state }) => { state.notice = text; });
  const problem = (e: unknown) => void store().then(({ state }) => { state.error = failure(e).message; });
  const act = (command: string, args?: Record<string, unknown>) => void bridge.invoke(command, args).catch(problem);

  /** A file that can only be read locks the editor while it is open; so does a folder that is gone. */
  function updateLock() {
    const lock = current !== null ? backend.lockOf(current) : null;
    editor?.setReadOnly(gone ? td('lockGone') : lock ? lockText(lock) : null, null, !gone);
  }

  async function mount(kind: 'file' | 'folder', page: string | null) {
    const single = kind === 'file' ? page! : null;
    // A folder does not show hidden files: the way there would end at a page that does not exist
    const hasFolder = single !== null && !single.startsWith('.');
    current = single;
    backend = desktopBackend({
      bridge,
      only: single,
      files,
      onLock: updateLock,
      onTruncated: (n) => notice(td('truncated', { n })),
      onGone(now) {
        gone = now;
        updateLock();
        if (!now) notice(td('back'));
      },
      onMedia: (path) => refreshMedia(backend.fileUrl(path)),
      askLockedLinks: (pages) => ask({ title: 'linksTitle', lines: pages.map((p) => td('errorLocked', p)), text: 'linksText', go: 'linksAnyway', stay: 'linksStay' }),
      onLinksLeft: (left, unread) => notice([left.length && td('linksLeft', { paths: left.join(', ') }), unread.length && td('linksUnread', { paths: unread.join(', ') })].filter(Boolean).join(' ')),
      onLarge: (path) => notice(td('large', { path })),
    });
    // After a reload (another language) the address still names the page
    if (page && location.hash.length < 3) history.replaceState(null, '', `#/${encodeURI(page)}`);

    const category = td('category');
    const reveal = (path: string) => act('reveal', { path });
    const commands: EditorCommand[] = [
      { id: 'desktop.new', title: td('commandNew'), category, run: () => act('choose', { what: 'new' }) },
      { id: 'desktop.openFile', title: td('commandOpenFile'), category, run: () => act('choose', { what: 'open-file' }) },
      { id: 'desktop.openFolder', title: td('commandOpenFolder'), category, run: () => act('choose', { what: 'open-folder' }) },
      ...(hasFolder ? [{ id: 'desktop.parent', title: td('commandParent'), category, run: openParent }] : []),
      { id: 'desktop.reveal', title: td('commandReveal'), category, run: () => reveal(current ?? '') },
    ];
    const action = { id: 'desktop.reveal', title: td('commandReveal'), icon: 'folder' };
    editor = await mountEditor(el, {
      backend,
      commands,
      actions: {
        page: [
          { ...action, run: reveal },
          ...(hasFolder ? [{ id: 'desktop.parent', title: td('commandParent'), icon: 'panel-left', run: openParent }] : []),
        ],
        tree: [{ ...action, run: ([e]) => reveal(e.file ?? e.dir ?? '') }],
      },
      deleteHint: td('trashHint'),
      onOpen(path) {
        current = path;
        updateLock();
        if (kind === 'folder') act('opened', { path });
      },
      single: single ? { path: single, openFolder: hasFolder ? openParent : undefined } : undefined,
      scripts: 'never',
      external: 'ask',
      shippedTypes: true,
    });
    updateLock();
  }

  /**
   * Saves what waits, and asks if something is not on the disk after that. `saved`: everything is; `drop`: the person gives
   * up the rest; `stay`: they do not.
   */
  async function mayLeave(q: Pick<Question, 'text' | 'go' | 'stay'>): Promise<'saved' | 'drop' | 'stay'> {
    if (!editor) return 'saved';
    const { pending } = editor;
    const saving = editor.save();
    let left = await inTime(saving);
    // The editor saves nothing while the person is asked about a rename: that answer comes first
    while (left === 'late' && isAsking()) left = await inTime(saving);
    if (left !== 'late' && !left.length) return 'saved';
    const answer = await decide(
      { ...q, title: 'closeTitle', lines: left === 'late' ? [td('closeSaving')] : left, settled: () => !pending() },
      // The save came to an end after all, but not a good one
      (show) => { if (left === 'late') void saving.then((files) => { if (files.length) show(files); }); },
    );
    return answer === 'go' ? 'drop' : answer === 'settled' ? 'saved' : 'stay';
  }

  /**
   * The folder of the file, in this window: Rust allows it for exactly this folder, no dialog asks for it again. If another
   * window shows it already, that one comes to the front with the page and this one closes.
   */
  function openParent() {
    turn = turn.then(async () => {
      // Chosen twice: it is open already
      if (!backend.only) return;
      const page = backend.only;
      const how = await mayLeave({ text: 'parentText', go: 'parentAnyway', stay: 'parentStay' });
      if (how === 'stay') return;
      // Nothing is typed any more that nobody would save
      el.inert = true;
      try {
        const where = await bridge.invoke<'here' | 'elsewhere' | null>('open_parent', { discard: how === 'drop' });
        if (!where) return;
        if (where === 'elsewhere') { await leave(how); return; }
        const old = editor!;
        editor = undefined;
        await old.unmount({ discard: how === 'drop' });
        history.replaceState(null, '', `#/${encodeURI(page)}`);
        await mount('folder', page);
      } finally { el.inert = false; }
    }).catch(problem);
  }

  /** The window may go. A save or a change to the folder that hangs must not hold it. */
  async function close(before: Promise<unknown>) {
    while (await inTime(before) === 'late' && isAsking());
    const how = await mayLeave({ text: 'closeText', go: 'nativeCloseAnyway', stay: 'nativeKeepOpen' });
    if (how === 'stay') return void bridge.invoke('close_answer', { answer: 'keep' });
    await leave(how);
  }

  async function leave(how: 'saved' | 'drop') {
    leaving = true;
    const gone = editor?.unmount({ discard: how === 'drop' }) ?? Promise.resolve();
    // Also a save that is under way: Rust stops it before it changes the file
    if (how === 'drop') await bridge.invoke('drop_changes');
    await inTime(gone, how === 'drop' ? 500 : SLOW);
    await bridge.invoke('close_answer', { answer: 'close' });
  }

  followLinks(bridge, files, (name) => notice(td('exported', { name })), problem);
  let leaving = false;
  preventReload(() => !leaving && !!editor?.pending(), () => void editor?.save());
  if (boot.platform === 'linux') mendMedia(files);
  let closing = false;
  await bridge.listen('close-asked', async () => {
    // At once and every time: Rust waits only for a sign of life, however long saving or the person takes
    await bridge.invoke('close_answer', { answer: 'asking' });
    if (closing) return;
    closing = true;
    const work = close(turn).catch(problem).finally(() => { closing = false; });
    turn = work;
  });
  // Another window had this page open and the folder is here already
  await bridge.listen<string>('show', (page) => { location.hash = `#/${encodeURI(page)}`; });
  await bridge.listen<string>('command', (id) => { editor?.run(id); });
  await mount(boot.kind as 'file' | 'folder', boot.page);
}
