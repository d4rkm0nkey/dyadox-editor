#!/usr/bin/env node
// PostToolUse-Hook: nach jeder Änderung an .md, .viz oder components/*.plugin.yaml `superdoc check <datei>` ausführen.
// Befunde gehen über stderr und Rückgabewert 2 direkt an Claude zurück, saubere Dateien bleiben still.
// Dateien außerhalb einer SuperDoc-Doku (README.md im Code …) ignoriert `--if-doc`.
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

const run = (args) => spawnSync('superdoc', args, { encoding: 'utf8', cwd: path.dirname(file), timeout: 25000 });
const res = run(['check', file, '--json', '--if-doc']);

if (res.error?.code === 'ENOENT') {
  // Nur einmal je Sitzung darauf hinweisen
  const mark = path.join(os.tmpdir(), `superdoc-hook-${data.session_id ?? 'x'}`);
  if (existsSync(mark)) process.exit(0);
  writeFileSync(mark, '');
  process.stderr.write('Der Befehl `superdoc` ist nicht installiert, Doku-Änderungen werden deshalb nicht geprüft. Installieren: npm install -g superdoc (oder das Paket superdoc-x.y.z.tgz). Prüfe Komponenten und Kurzschreibweise bis dahin besonders sorgfältig anhand von AGENTS.md.\n');
  process.exit(2);
}

let issues;
try { issues = JSON.parse(res.stdout || '[]'); } catch {
  if (res.stderr) { process.stderr.write(`superdoc check ist fehlgeschlagen: ${res.stderr}`); process.exit(2); }
  process.exit(0);
}

const lines = issues.map((i) => `${i.file}:${i.line}:${i.column}  ${i.severity === 'error' ? 'Fehler' : 'Warnung'}  ${i.message}${i.suggestion ? ` – meintest du ${i.suggestion}?` : ''}`);

if (!lines.length) process.exit(0);
const errors = issues.filter((i) => i.severity === 'error').length;
process.stderr.write(`superdoc check hat ${errors ? `${errors} Fehler` : 'Hinweise'} in ${path.basename(file)} gefunden. Bitte beheben, die Datei wird danach erneut geprüft:\n${lines.join('\n')}\n`);
process.exit(2);
