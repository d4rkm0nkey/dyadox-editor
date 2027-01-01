#!/usr/bin/env node
// PostToolUse hook: runs `dyadox check <file>` after every change to .md, .viz or components/*.plugin.yaml.
// Findings go straight back to Claude through stderr and exit code 2, clean files stay silent.
// `--if-doc` ignores files outside Dyadox docs (README.md in the code …).
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let input = '';
for await (const chunk of process.stdin) input += chunk;
let data;
try { data = JSON.parse(input); } catch { process.exit(0); }

const file = data?.tool_input?.file_path;
if (typeof file !== 'string' || !/\.(md|viz)$|\.plugin\.yaml$/.test(file) || !existsSync(file)) process.exit(0);
if (path.basename(file) === 'AGENTS.md' || path.basename(file) === 'CLAUDE.md') process.exit(0);

const run = (args) => spawnSync('dyadox', args, { encoding: 'utf8', cwd: path.dirname(file), timeout: 25000 });
const res = run(['check', file, '--json', '--if-doc']);

if (res.error?.code === 'ENOENT') {
  // Say so only once per session
  const mark = path.join(os.tmpdir(), `dyadox-hook-${data.session_id ?? 'x'}`);
  if (existsSync(mark)) process.exit(0);
  writeFileSync(mark, '');
  process.stderr.write('The command `dyadox` is not installed, so changes to the docs are not checked. To install it: npm install -g dyadox (or the package dyadox-x.y.z.tgz). Until then, check components and shorthand with extra care against AGENTS.md.\n');
  process.exit(2);
}

let issues;
try { issues = JSON.parse(res.stdout || '[]'); } catch {
  if (res.stderr) { process.stderr.write(`dyadox check failed: ${res.stderr}`); process.exit(2); }
  process.exit(0);
}

const lines = issues.map((i) => `${i.file}:${i.line}:${i.column}  ${i.severity === 'error' ? 'Error' : 'Warning'}  ${i.message}${i.suggestion ? ` – did you mean ${i.suggestion}?` : ''}`);

if (!lines.length) process.exit(0);
const errors = issues.filter((i) => i.severity === 'error').length;
process.stderr.write(`dyadox check found ${errors ? `${errors} error${errors === 1 ? '' : 's'}` : 'warnings'} in ${path.basename(file)}. Please fix this, the file is then checked again:\n${lines.join('\n')}\n`);
process.exit(2);
