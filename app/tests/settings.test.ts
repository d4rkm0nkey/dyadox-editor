// Registry of the user settings (src/core/settings.ts): reading with checks and old values, defaults, writing
// only what differs from the default, listeners. The server side of the files is tested in prefs.test.ts.
import assert from 'node:assert/strict';

// Settings file as the server would deliver it; what the app writes back is collected
const file: Record<string, unknown> = {
  'ui.theme': 'dark',
  'editor.pageWidth': 'breit', // stored by older versions in German
  'keyboard.layout': 'qwertz', // unknown value
  'tips.enabled': 'yes', // wrong type
  'keyboard.preset': 'vim',
};
const posted: Record<string, unknown>[] = [];
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  if (init?.method === 'POST') {
    posted.push(JSON.parse(String(init.body)));
    return new Response('{}', { status: 200 });
  }
  assert.match(String(url), /\/api\/prefs$/);
  return new Response(JSON.stringify({ settings: file, state: {}, project: {}, paths: {}, errors: {} }), { status: 200 });
}) as typeof fetch;

const { loadPrefs, flushPrefs } = await import('../src/core/prefs');
const { SETTINGS, SECTIONS, getSetting, getViewMode, initSettings, isDefault, onSetting, resetSetting, setSetting, setViewMode, settingKeys } = await import('../src/core/settings');
const { catalogs } = await import('../src/core/i18n/catalog');

await loadPrefs();
initSettings();

// Reading: valid values, old German values, everything else counts as the default
assert.equal(getSetting('ui.theme'), 'dark');
assert.equal(getSetting('editor.pageWidth'), 'wide');
assert.equal(getSetting('keyboard.layout'), 'auto');
assert.equal(getSetting('tips.enabled'), true);
assert.equal(getSetting('editor.mode'), 'edit');
// Vim mode: without its own value it follows the preset
assert.equal(getSetting('vim.enabled'), true);
assert.equal(isDefault('ui.theme'), false);
assert.equal(isDefault('editor.mode'), true);

// Writing: the default removes the key from the file (null in the patch), other values are written
const seen: string[] = [];
onSetting('ui.theme', (v) => seen.push(v));
setSetting('ui.theme', 'light');
setSetting('ui.theme', 'light'); // unchanged: no second call
resetSetting('ui.theme');
assert.deepEqual(seen, ['light', 'auto']);
assert.equal(getSetting('ui.theme'), 'auto');
setSetting('editor.toolbar', true);
// A setting whose default depends on another one is always written
setSetting('vim.enabled', false);
await flushPrefs();
assert.deepEqual(posted.at(-1), { 'ui.theme': null, 'editor.toolbar': true, 'vim.enabled': false });

// The view belongs to the window: switching it does not write the setting; changing the default applies here too
assert.equal(getViewMode(), 'edit');
setViewMode('read');
await flushPrefs();
assert.equal(getViewMode(), 'read');
assert.equal(getSetting('editor.mode'), 'edit');
assert.equal(posted.length, 1);
setSetting('editor.mode', 'raw');
assert.equal(getViewMode(), 'raw');
resetSetting('editor.mode');

// Page width: readable by default; a stored choice stays, resetting it removes it from the file
assert.equal(SETTINGS['editor.pageWidth'].default, 'readable');
resetSetting('editor.pageWidth');
assert.equal(getSetting('editor.pageWidth'), 'readable');
assert.ok(isDefault('editor.pageWidth'));

// Wrong values are refused
assert.throws(() => setSetting('ui.theme', 'blue' as never), /Unknown value "blue" for setting ui.theme/);
assert.throws(() => setSetting('editor.toolbar', 'yes' as never), /expects true or false/);

// Every setting belongs to a known section and has its texts in both languages (the dialog is built from them)
const id = (key: string) => key.split('.').map((p, i) => (i ? p.charAt(0).toUpperCase() + p.slice(1) : p)).join('');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
for (const key of settingKeys()) {
  const def = SETTINGS[key];
  assert.ok(SECTIONS.includes(def.section), key);
  for (const lang of ['en', 'de'] as const) {
    assert.ok(catalogs[lang][`settings.${id(key)}Label`], `${lang}: label of ${key}`);
    if (def.kind === 'choice') for (const o of def.options) assert.ok(catalogs[lang][`settings.${id(key)}Opt${cap(o)}`], `${lang}: option ${o} of ${key}`);
  }
}
for (const s of SECTIONS) assert.ok(catalogs.de[`settings.section${cap(s)}`], `section ${s}`);

console.log('settings: ok');
