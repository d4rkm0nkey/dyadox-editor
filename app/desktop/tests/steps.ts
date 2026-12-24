// Shared by the tests of the built app (*.test.ts): starting it with files, and small steps in the editor.
import assert from 'node:assert/strict';
import { type TestContext } from 'node:test';
import { App, KEY, Place, until } from './driver';

export async function run(t: TestContext, files: Record<string, string | Uint8Array>, open: string[] | ((p: Place) => string[]), test: (app: App, place: Place) => Promise<void>, env: NodeJS.ProcessEnv = {}) {
  const place = new Place(files);
  t.after(() => place.remove());
  const args = typeof open === 'function' ? open(place) : open.map((name) => place.path(name));
  await use(t, place, args, (app) => test(app, place), env);
}

export async function use(t: TestContext, place: Place, args: string[], body: (app: App) => Promise<void>, env: NodeJS.ProcessEnv = {}) {
  const app = await App.start(place, args, env);
  try {
    await body(app);
  } catch (e) {
    await app.shot(`failed-${t.name.replace(/\W+/g, '-').slice(0, 60)}`);
    throw e;
  } finally {
    await app.stop();
  }
}

/** Places the cursor at the end of the line with this text. */
export async function cursorAfter(app: App, text: string) {
  await (await app.find('.cm-line', text)).click();
  await app.keys(KEY.end);
}
export const saved = (place: Place, name: string, text: string) => until(`${name} has "${text}"`, () => place.read(name).includes(text));
/** Every line of `b` that is not at its place in `a`. */
export const changed = (a: Buffer, b: Buffer) => {
  const [x, y] = [a, b].map((s) => s.toString('latin1').split('\n'));
  assert.equal(x.length, y.length);
  return y.filter((line, i) => line !== x[i]);
};
export const CTRL_K = [KEY.ctrl, 'k'] as const;
export async function command(app: App, name: string) {
  await app.keys(...CTRL_K);
  await app.find('[role="dialog"] input');
  await app.type(`>${name}`);
  await (await app.find('[role="option"]', name)).click();
}

/** What the addresses of images start with; with the key only the app has. */
export const fileBase = (app: App) => app.eval(() => (window as unknown as { __TAURI_INTERNALS__: { invoke(c: string): Promise<{ files: string }> } }).__TAURI_INTERNALS__.invoke('boot').then((b) => b.files));
