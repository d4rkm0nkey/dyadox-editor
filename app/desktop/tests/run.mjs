// `npm run test:desktop`: tests of the built app in its real web view. Needs tauri-driver, WebKitWebDriver, xvfb, openbox,
// xdotool and ImageMagick; desktop/docker/run.sh has them all. Arguments go to the test runner, e.g. --test-name-pattern=conflict.
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const dir = import.meta.dirname;
const { status } = spawnSync(path.join(dir, 'session.sh'), [process.execPath, '--import', 'tsx', '--test', '--test-concurrency=1', ...process.argv.slice(2), ...['ui', 'loss', 'unsaved', 'windows'].map((name) => path.join(dir, `${name}.test.ts`))], { stdio: 'inherit', cwd: path.join(dir, '../..') });
process.exit(status ?? 1);
