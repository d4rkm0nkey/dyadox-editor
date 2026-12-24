// Starts the finished program without WebDriver, so any build of it can be checked: does a window with the page appear, how
// long does it take, how much memory, does a change from outside arrive on the screen?
//   npx tsx desktop/tests/smoke.ts <program>       (inside session.sh)
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Place, shots, sleep, until, windowsTitled, xdo } from './driver';

const program = process.argv[2];
const place = new Place({ 'a.md': '# Smoke test\n\nold text\n\n<flow>\n  One -> Two\n</flow>\n' });
const picture = (name: string) => { fs.mkdirSync(shots, { recursive: true }); execFileSync('import', ['-window', 'root', path.join(shots, `${name}.png`)]); };
/** Memory of the program and all its web processes: PSS counts shared pages in parts. */
function memory(pid: number): number {
  const children = (p: number): number[] => [p, ...execFileSync('sh', ['-c', `pgrep -P ${p} || true`], { encoding: 'utf8' }).split('\n').filter(Boolean).flatMap((c) => children(Number(c)))];
  return children(pid).reduce((sum, p) => { try { return sum + Number(/^Pss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${p}/smaps_rollup`, 'utf8'))?.[1] ?? 0); } catch { return sum; } }, 0) / 1024;
}

for (const run of [1, 2, 3]) {
  let out = '', err = '';
  const start = Date.now();
  const app = spawn(program, [place.path('a.md')], { env: { ...place.env(), DYADOX_TIMING: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.on('data', (d) => { out += d; });
  app.stderr.on('data', (d) => { err += d; });
  try {
    await until('ready', () => /ready doc-/.test(out), 20_000);
    console.log(`run ${run}: ready after ${Date.now() - start} ms (its own clock: ${/ready \S+ (\d+)/.exec(out)?.[1]} ms)`);
    await sleep(2500);
    console.log(`  memory ${memory(app.pid!).toFixed(0)} MB (PSS, all processes)`);
    if (run === 1) {
      picture('smoke-1');
      place.write('a.md', '# Smoke test\n\nnew text from outside\n\n<flow>\n  One -> Two\n  Two -> Three\n</flow>\n');
      await sleep(1500);
      picture('smoke-2');
      xdo('windowactivate', '--sync', windowsTitled('a.md')[0]);
      xdo('key', 'ctrl+End');
      xdo('type', '--delay', '40', 'typed');
      await until('saved', () => place.read('a.md').includes('typed'));
      console.log('  typing is saved');
    }
    xdo('key', 'ctrl+w');
    await until('ended', () => app.exitCode !== null, 5000);
    console.log(`  ended with ${app.exitCode}`);
  } catch (e) {
    picture('smoke-failed');
    console.log((e as Error).message, out, err.slice(-1500));
    process.exitCode = 1;
  } finally {
    app.kill('SIGKILL');
    await sleep(500);
  }
}
place.remove();
