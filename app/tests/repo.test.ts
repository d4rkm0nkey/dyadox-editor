// What someone finds who looks around in the repo: the docs in it pass their own check, links in the documents about
// the project lead somewhere, and no comment points to a document that is not part of the repo.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const repo = path.resolve('..');
const read = (file: string) => fs.readFileSync(path.join(repo, file), 'utf8');

// --- The docs in the repo have no findings, also no outdated AGENTS.md (notes about newer diagram types are fine) ---

const docs = ['examples/en/example-docs', 'examples/de/beispiel-doku', 'app/fixtures/handbook-en', 'app/fixtures/handbuch'];
const findings = await Promise.all(docs.map(async (dir) => {
  const args = ['--import', 'tsx', 'server/cli.ts', 'check', path.join(repo, dir), '--json'];
  // With errors the command ends with an exit code, the JSON is there all the same
  const { stdout } = await promisify(execFile)(process.execPath, args).catch((e: { stdout: string }) => e);
  const issues = JSON.parse(stdout) as { file: string; line: number; severity: string; message: string }[];
  return issues.filter((i) => i.severity !== 'info').map((i) => `${dir}/${i.file}:${i.line} ${i.message}`);
}));
assert.deepEqual(findings.flat(), [], 'dyadox check has findings in the docs of this repo');

// --- Links in the documents about the project ---

const markdown = (dir: string) => fs.readdirSync(path.join(repo, dir)).filter((f) => f.endsWith('.md')).map((f) => path.posix.join(dir, f));
const about = ['.', 'app', 'app/desktop', 'plugin'].flatMap(markdown);
const dead = about.flatMap((file) => {
  // What stands in code is no link
  const text = read(file).replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '');
  const targets = [...text.matchAll(/\]\(([^)\s]+)|(?:src|srcset|href)="([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  return targets
    .filter((t) => !/^([a-z]+:|#)/i.test(t) && !fs.existsSync(path.join(repo, path.dirname(file), decodeURI(t.split('#')[0]))))
    .map((t) => `${file}: ${t}`);
});
assert.deepEqual(dead, [], 'links to files that are not in the repo');

// --- Numbered concept documents (docs/ and two digits) are not part of the repo: a comment says itself what it means ---

const BUILT = /^(node_modules|dist.*|bundle|target|gen)$/;
const sources = (dir: string): string[] => fs.readdirSync(path.join(repo, dir), { withFileTypes: true }).flatMap((e) => {
  const p = `${dir}/${e.name}`;
  if (e.isDirectory()) return BUILT.test(e.name) ? [] : sources(p);
  return /\.(ts|mjs|js|vue|css|rs|md|yml|yaml|sh)$/.test(e.name) ? [p] : [];
});
const internal = [...new Set([...['app', 'plugin', '.github'].flatMap(sources), ...about])].filter((f) => /\bdocs\/\d\d-[a-z]/.test(read(f)));
assert.deepEqual(internal, [], 'references to documents that are not in the repo');

console.log('repo: ok');
