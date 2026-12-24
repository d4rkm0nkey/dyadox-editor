// A window with one file or one folder: the editor on the desktop backend, and what connects it with the native side.
import { mountEditor, type EditorCommand, type MountedEditor } from '../src/lib';
import { bridge, failure, type Boot } from './bridge';
import { desktopBackend, lockText, pageName, type DesktopBackend } from './backend';
import { ask } from './question';
import { td } from './i18n';
import { followLinks, mendMedia, preventReload, refreshMedia } from './webview';

/** Longest wait for a save when closing, then the person decides (a network drive that is gone). */
const SLOW = 8000;

export async function openDocument(el: HTMLElement, boot: Boot): Promise<void> {
  const { files } = boot;
  let editor: MountedEditor | undefined;
  let backend: DesktopBackend;
  let current: string | null = null;
  let gone = false;
  // The store is one module with the editor: notices go through it, and closing asks it to save
  const store = () => import('../src/core/store');
  const notice = (text: string) => void store().then(({ state }) => { state.notice = text; });
  const problem = (e: unknown) => void store().then(({ state }) => { state.error = failure(e).message; });
  const act = (command: string, args?: Record<string, unknown>) => void bridge.invoke(command, args).catch(problem);

  /** A file that can only be read locks the editor while it is open; so does a folder that is gone. */
  function updateLock() {
    const lock = current !== null ? backend.lockOf(current) : null;
    editor?.setReadOnly(gone ? td('lockGone') : lock ? lockText(lock) : null);
  }

  async function mount(kind: 'file' | 'folder', page: string | null) {
    const single = kind === 'file' ? pageName(page!) : null;
    current = single;
    backend = desktopBackend({
      bridge,
      only: kind === 'file' ? page : null,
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
      onLinksLeft: (paths) => notice(td('linksLeft', { paths: paths.join(', ') })),
    });
    // After a reload (another language) the address still names the page
    if (page && location.hash.length < 3) history.replaceState(null, '', `#/${encodeURI(single ?? page)}`);

    const category = td('category');
    const reveal = (path: string) => act('reveal', { path: backend.onDisk(path) });
    const commands: EditorCommand[] = [
      { id: 'desktop.new', title: td('commandNew'), category, run: () => act('choose', { what: 'new' }) },
      { id: 'desktop.openFile', title: td('commandOpenFile'), category, run: () => act('choose', { what: 'open-file' }) },
      { id: 'desktop.openFolder', title: td('commandOpenFolder'), category, run: () => act('choose', { what: 'open-folder' }) },
      ...(single ? [{ id: 'desktop.parent', title: td('commandParent'), category, run: openParent }] : []),
      { id: 'desktop.reveal', title: td('commandReveal'), category, run: () => reveal(current ?? '') },
    ];
    const action = { id: 'desktop.reveal', title: td('commandReveal'), icon: 'folder' };
    editor = await mountEditor(el, {
      backend,
      commands,
      actions: {
        page: [
          { ...action, run: reveal },
          ...(single ? [{ id: 'desktop.parent', title: td('commandParent'), icon: 'panel-left', run: openParent }] : []),
        ],
        tree: [{ ...action, run: ([e]) => reveal(e.file ?? e.dir ?? '') }],
      },
      deleteHint: td('trashHint'),
      onOpen(path) {
        current = path;
        updateLock();
        if (kind === 'folder') act('opened', { path });
      },
      single: single ? { path: single, openFolder: openParent } : undefined,
      scripts: 'never',
      shippedTypes: true,
    });
    updateLock();
  }

  /** The folder of the file, in this window: Rust allows it for exactly this folder, no dialog asks for it again. */
  async function openParent() {
    const lost = await notSaved();
    if (lost && !(await ask({ title: 'closeTitle', lines: lost, text: 'parentText', go: 'parentAnyway', stay: 'parentStay' }))) return;
    const page = boot.page!;
    if (!(await bridge.invoke<boolean>('open_parent'))) return;
    await editor!.unmount();
    history.replaceState(null, '', `#/${encodeURI(page)}`);
    await mount('folder', page);
  }

  /** Saves what is open. What could not be saved, one line each, or null if everything is on the disk. */
  async function notSaved(): Promise<string[] | null> {
    const save = async () => { await (await store()).flushAll(); await backend.settled(); return true; };
    const inTime = await Promise.race([save(), new Promise<false>((done) => { setTimeout(() => done(false), SLOW); })]);
    const lines = [...backend.unsaved].map(([path, why]) => (why.includes(path) ? why : `${path}: ${why}`));
    if (!inTime) lines.unshift(td('closeSaving'));
    return lines.length ? lines : null;
  }

  followLinks(bridge, files, (name) => notice(td('exported', { name })), problem);
  let leaving = false;
  preventReload(() => !leaving && backend.unsaved.size > 0);
  if (boot.platform === 'linux') mendMedia(files);
  let asking = false;
  await bridge.listen('close-asked', async () => {
    // At once and every time: Rust waits only for a sign of life, however long saving or the person takes
    await bridge.invoke('close_answer', { answer: 'asking' });
    if (asking) return;
    asking = true;
    const lost = await notSaved();
    if (lost && !(await ask({ title: 'closeTitle', lines: lost, text: 'closeText', go: 'nativeCloseAnyway', stay: 'nativeKeepOpen' }))) {
      asking = false;
      return void bridge.invoke('close_answer', { answer: 'keep' });
    }
    leaving = true;
    // A save that hangs must not hold the window
    await Promise.race([editor?.unmount(), new Promise((done) => { setTimeout(done, lost ? 500 : SLOW); })]);
    await bridge.invoke('close_answer', { answer: 'close' });
  });
  await bridge.listen<string>('command', (id) => { editor?.run(id); });
  await mount(boot.kind as 'file' | 'folder', boot.page);
}
