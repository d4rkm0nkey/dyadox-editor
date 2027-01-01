// Test runner: runs the test files in tests/ in parallel, each in its own process.
//
//   node scripts/test.mjs                 all tests except a11y (that one is `npm run test:a11y`)
//   node scripts/test.mjs --all           all tests including a11y
//   node scripts/test.mjs graph layout    only tests/graph.test.ts and tests/layout.test.ts
//
// DYADOX_TEST_JOBS   test processes at the same time (default: half the cores, at most 6)
// DYADOX_TEST_RUNS   full runs at the same time on this machine, across all working copies (default: 2)
// DYADOX_TEST_RETRY  1: run failed tests once more at the end, one at a time (default: 0, set in the pipeline)
// DYADOX_TEST_NO_SKIP 1: a test that could not run (no browser, no build) is a failure (default: 0, set in the pipeline)
// DYADOX_TEST_PORT   first of the local ports that stand for these runs (default: 27610)
//
// A full run (no test names given) first takes one of DYADOX_TEST_RUNS slots and waits if all are taken. Several
// working copies testing at once would otherwise start more browsers than the machine has cores.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const testsDir = path.join(appDir, 'tests');
const args = process.argv.slice(2);
const all = args.includes('--all');
const names = args.filter((a) => !a.startsWith('--')).map((a) => path.basename(a).replace(/(\.test)?\.ts$/, ''));

const positive = (v, fallback) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : fallback);
const jobs = positive(process.env.DYADOX_TEST_JOBS, Math.max(1, Math.min(6, Math.floor(os.availableParallelism() / 2))));
const runs = positive(process.env.DYADOX_TEST_RUNS, 2);
const retry = process.env.DYADOX_TEST_RETRY === '1';
const noSkip = process.env.DYADOX_TEST_NO_SKIP === '1';

const found = fs.readdirSync(testsDir).filter((f) => f.endsWith('.test.ts')).map((f) => f.slice(0, -'.test.ts'.length)).sort();
const unknown = names.filter((n) => !found.includes(n));
if (unknown.length) {
  console.error(`test: no such test: ${unknown.join(', ')}`);
  process.exit(2);
}
const selected = names.length ? [...new Set(names)] : found.filter((n) => all || n !== 'a11y');
// Tests with a browser take the longest: start them first, so the short ones fill the gaps at the end.
const slow = (n) => /startHarness|openRenderer|chromium/.test(fs.readFileSync(path.join(testsDir, `${n}.test.ts`), 'utf8'));
const queue = [...selected.filter(slow), ...selected.filter((n) => !slow(n))];

// --- One slot per full run, shared by all working copies on this machine ---

// A slot is a local port this process listens on: taking it is atomic and the system frees it when the process
// ends, however it ends. (A file with the process id needs a cleanup for killed runs, and that cleanup races.)
// The ports lie below the range the system hands out by itself (from 32768), or a connection of a test could sit on one.
const firstPort = positive(process.env.DYADOX_TEST_PORT, 27610);
let slot = null;

function listen(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', (e) => (e.code === 'EADDRINUSE' ? resolve(null) : reject(e)));
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () => resolve(server));
  });
}

async function tryTake() {
  for (let i = 0; i < runs; i++) {
    const server = await listen(firstPort + i);
    if (server) return server.unref();
  }
  return null;
}

function release() {
  slot?.close();
  slot = null;
}

async function takeSlot() {
  const start = Date.now();
  let told = false;
  while (!(slot = await tryTake())) {
    if (!told) console.log(`test: ${runs} full test run(s) already running on this machine, waiting ...`);
    told = true;
    await new Promise((r) => setTimeout(r, 500));
  }
  if (told) console.log(`test: waited ${((Date.now() - start) / 1000).toFixed(0)} s`);
}

// --- Run ---

const children = new Set();
function stop(code) {
  for (const c of children) c.kill();
  release();
  process.exit(code);
}
process.on('exit', release);
process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));

function run(name) {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(process.execPath, ['--import', 'tsx', path.join('tests', `${name}.test.ts`)], { cwd: appDir, stdio: ['ignore', 'pipe', 'pipe'] });
    children.add(child);
    const out = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => out.push(d));
    const done = (code, error) => {
      children.delete(child);
      resolve({ name, code, seconds: (Date.now() - start) / 1000, output: Buffer.concat(out).toString() + (error ? `${error}\n` : '') });
    };
    child.on('error', (e) => done(1, e.message));
    child.on('close', (code, signal) => done(code ?? 1, signal ? `killed by ${signal}` : ''));
  });
}

if (!names.length) await takeSlot();

// A test that could not run prints "<name>: skipped (<reason>)" and ends with 0. It checked nothing, so it does not count
// as passed. Any other line with "skipped" means that only a part of the test was left out.
const skipReason = (r) => r.output.split('\n').map((l) => l.startsWith(`${r.name}: skipped`) && (/\((.*)\)/.exec(l)?.[1] ?? 'no reason given')).find(Boolean);

const started = Date.now();
const skipped = new Map(); // name → reason
const partly = new Set();
let failed = [];
let next = 0;
async function worker() {
  while (next < queue.length) {
    const r = await run(queue[next++]);
    const time = `${r.seconds.toFixed(1)} s`.padStart(7);
    if (r.code === 0) {
      const reason = skipReason(r);
      if (reason) {
        skipped.set(r.name, reason);
        console.log(`skip ${time}  ${r.name}  (${reason})`);
        continue;
      }
      // A passing test only shows what is not its own "passed" line, e.g. which part was skipped.
      const notes = r.output.split('\n').filter((l) => /skip/i.test(l));
      if (notes.length) partly.add(r.name);
      console.log(`ok   ${time}  ${r.name}${notes.length ? `  (${notes.join('; ').trim()})` : ''}`);
    } else {
      failed.push(r.name);
      console.log(`FAIL ${time}  ${r.name}\n${r.output.trimEnd().split('\n').map((l) => `     | ${l}`).join('\n')}`);
    }
  }
}
await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, worker));

// Browser tests can miss a moment when the machine is busy. Alone they have it for themselves; a real mistake fails again.
if (retry && failed.length) {
  const again = failed;
  failed = [];
  console.log(`\nRunning ${again.length} failed test file(s) once more, one at a time`);
  next = 0;
  queue.splice(0, queue.length, ...again);
  await worker();
  const unsteady = again.filter((n) => !failed.includes(n));
  if (unsteady.length) console.log(`${process.env.GITHUB_ACTIONS ? '::warning::' : ''}Failed first, passed alone: ${unsteady.join(', ')}`);
}

const total = ((Date.now() - started) / 1000).toFixed(1);
if (failed.length) {
  console.log(`\n${failed.length} of ${selected.length} test files failed in ${total} s: ${failed.join(', ')}`);
  console.log(`Run again alone: npm test -- ${failed.join(' ')}`);
  process.exitCode = 1;
} else {
  console.log(`\n${selected.length - skipped.size} test files passed${skipped.size ? `, ${skipped.size} skipped` : ''} in ${total} s (${jobs} at a time)`);
}
if (skipped.size || partly.size) {
  const reasons = [...new Set(skipped.values())].map((why) => `${why}: ${[...skipped.values()].filter((w) => w === why).length}`);
  if (skipped.size) console.log(`Not tested at all: ${skipped.size} (${reasons.join('; ')})`);
  if (partly.size) console.log(`Tested only in part: ${[...partly].join(', ')}`);
  console.log('For a complete run: npm run build, and a browser (npx playwright install chromium-headless-shell, or DYADOX_RENDER_BROWSER=/path/to/browser)');
  if (noSkip) {
    console.log('DYADOX_TEST_NO_SKIP is set, so this counts as a failure');
    process.exitCode = 1;
  }
}
