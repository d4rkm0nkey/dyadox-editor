// Format 1 fixed (FORMAT.md): every later version must read the sample docs fixtures/format-1 without errors and
// in the same way. Checked are
//   1. superdoc check: no findings, not even warnings
//   2. the "reading": which components with which attributes are where, what the shorthand yields (elements,
//      connections, groups, parts), code blocks, images, front matter. Expected state: tests/format-1.lesart.json.
//      If it differs, the meaning of existing files has changed – that is a format break.
//      Only if the change is intended and backwards compatible (e.g. a new field): UPDATE=1 npx tsx tests/format.test.ts
//   3. Format version: check reports newer or invalid values as errors
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { runCheck, readTypes, walk } from '../server/check';
import { maskCode } from '../server/checkComponents';
import { findElements, findParts } from '../src/core/scan';
import { findFences, parseInfo } from '../src/core/codeInfo';
import { parseMediaLine, parseMediaTitle } from '../src/core/media';
import { readOrder } from '../src/core/order';
import { declaredFormat, FORMAT_VERSION } from '../src/core/format';
import { isStart, pageDir } from '../src/core/start';
import { parseTemplate, instantiate, leftoverPlaceholders } from '../src/core/templates';
import { specKind } from '../src/plugins/block/block';
import { statusLook } from '../src/core/status';

const ROOT = 'fixtures/format-1';
const EXPECTED = 'tests/format-1.lesart.json';

// 1. check
{
  const r = runCheck(ROOT);
  assert.deepEqual(r.issues.map((i) => `${i.file}:${i.line} ${i.code} ${i.message}`), [], 'sample docs without findings');
}

// 2. Reading
function lesart() {
  const table = readTypes(ROOT);
  assert.deepEqual(table.issues, [], 'spec files without errors');
  const files = walk(ROOT).filter((p) => /\.(md|viz)$/.test(p)).sort();
  const out: Record<string, unknown> = {
    format: FORMAT_VERSION,
    types: [...table.types.values()].map((t) => ({ name: t.alias, file: t.file ?? null, attributes: Object.keys(t.attributes ?? {}).sort() }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    layout: Object.fromEntries(walk(ROOT).filter((p) => p.endsWith('/layout.json')).sort()
      .map((p) => [p, JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'))])),
  };
  const pages: Record<string, unknown> = {};
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const masked = maskCode(text);
    const lineOf = (pos: number) => text.slice(0, pos).split('\n').length;
    const typeOf = (name: string) => table.types.get(name.toLowerCase().replace(/^sd-/, ''));
    const elements: unknown[] = [];
    const visit = (from: number, to: number, depth: number) => {
      for (const el of findElements(masked, (n) => !!typeOf(n), from, to)) {
        const def = typeOf(el.name)!;
        const raw = text.slice(el.innerStart, el.innerEnd);
        const entry: Record<string, unknown> = { line: lineOf(el.outerStart), depth, tag: el.name, attrs: el.attrs.map((a) => `${a.name}=${a.value}`) };
        if (def.graph) {
          const g = def.graph(raw);
          entry.graph = {
            nodes: [...g.nodes.values()].map((n) => [n.id, n.label, n.tags.join(','), n.desc, n.group ?? '', n.members.join('|')].join(' · ')),
            edges: g.edges.map((e) => `${e.from} ${e.arrow} ${e.to}${e.label ? `: ${e.label}` : ''}${e.tags.length ? ` [${e.tags.join(',')}]` : ''}`),
            groups: [...g.groups.values()].map((x) => `${x.id}${x.parent ? ` in ${x.parent}` : ''}${x.tags.length ? ` [${x.tags.join(',')}]` : ''}`),
            parts: findParts(raw).map((p) => p.key),
            errors: g.errors,
          };
        } else {
          visit(el.innerStart, el.innerEnd, depth + 1);
        }
        elements.push(entry);
      }
    };
    visit(0, masked.length, 0);
    const fm = declaredFormat(text, 'md');
    pages[file] = {
      start: isStart(file),
      dir: file.endsWith('.md') ? pageDir(file) : null,
      format: fm?.version ?? null,
      order: readOrder(text),
      head: YAML.parse(/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '') ?? null,
      elements: elements.sort((a, b) => (a as { line: number }).line - (b as { line: number }).line),
      fences: findFences(text).map((f) => ({ line: lineOf(f.from), info: parseInfo(f.info) })),
      media: text.split('\n').map((l, i) => {
        const m = parseMediaLine(l);
        return m && { line: i + 1, ...m, ...parseMediaTitle(m.title) };
      }).filter(Boolean),
    };
  }
  out.pages = pages;
  return out;
}

{
  const actual = lesart();
  if (process.env.UPDATE) {
    fs.writeFileSync(EXPECTED, JSON.stringify(actual, null, 2) + '\n');
    console.log(`format: ${EXPECTED} rewritten`);
  } else {
    const expected = JSON.parse(fs.readFileSync(EXPECTED, 'utf8'));
    assert.deepEqual(actual, expected, 'The sample docs are read differently than fixed in format 1 (format break?)');
  }
}

// 3. Format version
{
  assert.deepEqual(declaredFormat('---\nformat: 1\n---\n# A\n', 'md'), { value: '1', version: 1, line: 2 });
  assert.equal(declaredFormat('# A\n\nformat: 2\n', 'md'), null, 'only in the front matter');
  assert.deepEqual(declaredFormat('name: x\nformat: "2"\n', 'yaml'), { value: '2', version: 2, line: 2 });

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-format-'));
  const put = (p: string, t: string) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), t); };
  put('A.md', '---\nformat: 2\n---\n# A\n');
  put('B.md', '---\ntitel: B\nformat: zwei\n---\n# B\n');
  put('C.md', '---\nformat: 1\n---\n# C\n');
  put('components/x.plugin.yaml', 'format: 2\nname: x\ntitle: X\n');
  put('components/y.plugin.yaml', 'format: 1\nextends: board\nname: y\n');
  const codes = runCheck(root).issues.map((i) => `${i.file}:${i.line} ${i.code}`);
  assert.deepEqual(codes, ['A.md:2 format-newer', 'B.md:3 format-invalid', 'components/x.plugin.yaml:1 format-newer']);
}

// 4. German keywords of format 1 stay aliases of the English canonical forms (kind: baustein, {{nummer}}, |zahl …)
{
  const tpl = parseTemplate('templates/entscheidung.md', fs.readFileSync(`${ROOT}/templates/entscheidung.md`, 'utf8'))!;
  assert.equal(tpl.numbered, true);
  const page = instantiate(tpl, { title: 'Pulsar', files: [], date: '2026-12-03', author: 'Ada' });
  assert.equal(page.path, 'Entscheidungen/0001-pulsar.md');
  assert.deepEqual(leftoverPlaceholders(page.text), [], page.text);
  assert.ok(page.text.includes('# 1. Pulsar') && page.text.includes('deciders: ["Ada"]'), page.text);
  for (const f of ['components/zahlen/kpi.plugin.yaml', 'components/layout/card.plugin.yaml']) {
    assert.equal(specKind(fs.readFileSync(`${ROOT}/${f}`, 'utf8')), 'block', f);
  }
  assert.equal(statusLook('vorgeschlagen'), 'open'); // i18n-ok: German alias
}

console.log('format: ok');
