#!/usr/bin/env node
// Survey of a Git repo as a starting point for technical docs: where the code is, what everything depends on,
// what changes often and together, where the reasons are written down. Reads only, prints Markdown.
//
//   node survey.mjs [repo] [--docs <folder>] [--top <n>]
//
// The numbers point to places worth reading. They are not facts for the docs: they age with every commit.
// Imports are found by pattern (JS/TS/Vue/Svelte, Python, Go, Java/Kotlin, C#, Rust), which is good enough for a map.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const TOP = Number(opt('--top', 20)) || 20;
const docsArg = opt('--docs', '');
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'ignore'] });
let root = path.resolve(args[0] ?? '.');
try { root = git('rev-parse', '--show-toplevel').trim(); } catch { console.error(`Not a Git repo: ${root}`); process.exit(2); }
const HISTORY = (() => { try { git('rev-parse', '-q', '--verify', 'HEAD'); return true; } catch { return false; } })();   // false: nothing committed yet
const docs = docsArg ? path.relative(root, path.resolve(docsArg)).split(path.sep).join('/') : '';

const CODE = /\.(m?[jt]sx?|c[jt]s|vue|svelte|py|go|rs|java|kt|kts|cs|fs|rb|php|swift|scala|c|cc|cpp|h|hpp|ex|exs|dart|lua|sql|sh|proto|graphql)$/i;
const TEST = /(^|\/)(tests?|__tests__|spec|specs|e2e|testdata)\/|[._-](test|spec)\.[^/]+$|_test\.go$|Tests?\.(cs|java|kt)$/i;
const NOISE = /(^|\/)(node_modules|vendor|dist|build|fixtures?|generated|__snapshots__)\/|(^|\/)migrations\/.*\.(cs|py|sql|json)$|\.min\.|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|go\.sum|poetry\.lock)$/i;

const tracked = git('ls-files', '-z', ...(HISTORY ? [] : ['--cached', '--others', '--exclude-standard'])).split('\0').filter(Boolean);
const inDocs = (f) => (docs && (f === docs || f.startsWith(`${docs}/`))) || /(^|\/)(\.devcontainer|docs?)\/([^/]+\/)*(conf\.py|[^/]+\.sh)$/.test(f);
const code = tracked.filter((f) => CODE.test(f) && !NOISE.test(f) && !inDocs(f));
const text = new Map();
for (const f of code) {
  try { if (statSync(path.join(root, f)).size < 1e6) text.set(f, readFileSync(path.join(root, f), 'utf8')); } catch { /* deleted in the working tree */ }
}
// Catalogs with texts for the interface change with every feature and say nothing about the structure
const CATALOG = /(^|\/)(i18n|locales?|translations?|lang)\/(.*\/)?(messages|[a-z]{2}([-_][A-Za-z]{2})?)(\/|\.)/;
const source = [...text.keys()].filter((f) => !TEST.test(f) && !CATALOG.test(f));
const lines = (f) => text.get(f)?.split('\n').length ?? 0;
const sum = (list) => list.reduce((a, b) => a + b, 0);
const count = (list) => { const m = new Map(); for (const x of list) m.set(x, (m.get(x) ?? 0) + 1); return m; };
const top = (m, n = TOP) => [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, n);
const out = [];
const h = (title, note) => out.push('', `## ${title}`, '', ...(note ? [note, ''] : []));
const table = (head, rows) => {
  if (!rows.length) { out.push('(nothing found)'); return; }
  out.push(`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`));
};

/** The folder a file counts for: deep enough to be a part of the system, not so deep that every file is alone. */
const sizes = new Map();
for (const f of source) for (let d = path.posix.dirname(f); ; d = path.posix.dirname(d)) { sizes.set(d, (sizes.get(d) ?? 0) + lines(f)); if (d === '.') break; }
const total = sizes.get('.') ?? 0;
const single = new Set(source.map((f) => path.posix.dirname(f))).size <= 2;   // one package: its files are the parts
function part(f) {
  if (single) return f;
  const dirs = path.posix.dirname(f).split('/');
  let d = dirs[0];
  for (let i = 1; i < dirs.length && (sizes.get(d) ?? 0) > total * 0.12; i++) d += `/${dirs[i]}`;
  return d;
}

out.push(`# Survey of ${path.basename(root)}`, '', `${tracked.length} tracked files, ${source.length} source files with ${total} lines, ${text.size - source.length} test files. ${HISTORY ? `HEAD ${git('log', '-1', '--format=%h %ad', '--date=short').trim()}, ${git('rev-list', '--count', 'HEAD').trim()} commits since ${git('log', '--reverse', '--format=%ad', '--date=short').split('\n')[0]}.` : 'No commits yet: nothing below can come from the history.'}`);
if (existsSync(path.join(root, '.git')) && git('rev-parse', '--is-shallow-repository').trim() === 'true') out.push('', '**Shallow clone:** the history is cut off, so churn and decisions below are incomplete. `git fetch --unshallow` gets the rest.');

h('Parts', 'Source without tests, generated and vendored files.');
const parts = new Map();
for (const f of source) { const p = part(f); const e = parts.get(p) ?? { n: 0, l: 0 }; e.n++; e.l += lines(f); parts.set(p, e); }
table(['Folder', 'Files', 'Lines'], [...parts].sort((a, b) => b[1].l - a[1].l).slice(0, TOP * 2).map(([p, e]) => [`\`${p}\``, e.n, e.l]));

h('Ways in', 'Commands, services, pipelines: each one is the start of a path worth following.');
for (const f of tracked.filter((x) => path.posix.basename(x) === 'package.json' && !NOISE.test(x) && !inDocs(x)).slice(0, 12)) {
  try {
    const p = JSON.parse(readFileSync(path.join(root, f), 'utf8'));
    const bits = [p.bin && `bin: ${JSON.stringify(p.bin)}`, (p.main || p.module) && `main: ${p.main ?? p.module}`, p.exports && 'has exports', p.scripts && `scripts: ${Object.keys(p.scripts).join(', ')}`].filter(Boolean);
    if (bits.length) out.push(`- \`${f}\`: ${bits.join(' · ')}`);
  } catch { /* not JSON */ }
}
const WAYS = /(^|\/)(Dockerfile[^/]*|(docker-)?compose[^/]*\.ya?ml|Makefile|justfile|Taskfile\.ya?ml|Procfile|pyproject\.toml|go\.mod|Cargo\.toml|Chart\.yaml|\.gitlab-ci\.yml|openapi[^/]*\.(ya?ml|json))$|^\.github\/workflows\/|\.(csproj|tf)$/i;
for (const f of tracked.filter((x) => WAYS.test(x) && !NOISE.test(x) && !inDocs(x)).slice(0, TOP * 2)) out.push(`- \`${f}\``);
for (const f of source.filter((x) => /(^|\/)(__init__\.py|lib\.rs|index\.[mc]?[jt]s)$/.test(x) && lines(x) > 3 && path.posix.dirname(x).split('/').length <= 4).slice(0, 8)) out.push(`- \`${f}\` (public names of a package)`);
const MAIN = /^(func main\(|fn main\(|if __name__ == ['"]__main__|#!\/)|static (async )?\S+ Main\(|public static void main\(/m;
for (const f of source.filter((x) => MAIN.test(text.get(x))).slice(0, TOP)) out.push(`- \`${f}\` (main)`);

// --- Imports ---------------------------------------------------------------------------------------------------
const known = new Set(source);
const EXT = ['', '.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '/index.ts', '/index.tsx', '/index.js', '/index.mjs'];
const byNamespace = new Map();   // C#, Java, Kotlin: namespace → files
for (const f of source) {
  const ns = /\.(cs|java|kts?)$/.test(f) && text.get(f).match(/^\s*(?:namespace|package)\s+([\w.]+)/m)?.[1];
  if (ns) byNamespace.set(ns, [...byNamespace.get(ns) ?? [], f]);
}
const goModule = tracked.includes('go.mod') ? readFileSync(path.join(root, 'go.mod'), 'utf8').match(/^module\s+(\S+)/m)?.[1] : undefined;
const inFolder = (dir, e) => source.filter((f) => path.posix.dirname(f) === dir && f.endsWith(e));
function targets(f) {
  const t = text.get(f), found = [];
  const add = (x) => { if (x && x !== f && known.has(x)) found.push(x); };
  if (/\.(m?[jt]sx?|c[jt]s|vue|svelte)$/.test(f)) {
    for (const m of t.matchAll(/(?:from|import|require\(|import\()\s*['"](\.{1,2}\/[^'"?]+|@\/[^'"?]+|~\/[^'"?]+)/g)) {
      const bases = m[1].startsWith('.') ? [path.posix.join(path.posix.dirname(f), m[1])] : source.filter((x) => /(^|\/)src\/[^/]+$/.test(x)).map((x) => path.posix.join(path.posix.dirname(x), m[1].slice(2)));
      for (const b of new Set(bases)) { const hit = [...EXT, ...EXT.map((e) => `#${e}`)].map((e) => e.startsWith('#') ? b.replace(/\.[cm]?js$/, '') + e.slice(1) : b + e).find((x) => known.has(x)); if (hit) { add(hit); break; } }
    }
  } else if (f.endsWith('.py')) {
    for (const m of t.matchAll(/^\s*(?:from\s+(\.*[\w.]*)\s+import\s+([\w, ]+)|import\s+([\w.]+))/gm)) {
      const name = m[1] ?? m[3], dots = name.match(/^\.*/)[0].length;
      let base = name.slice(dots).replace(/\./g, '/');
      if (dots) { let d = path.posix.dirname(f); for (let i = 1; i < dots; i++) d = path.posix.dirname(d); base = path.posix.join(d, base); }
      const tries = [`${base}.py`, `${base}/__init__.py`, ...(m[2] ?? '').split(',').map((x) => `${base}/${x.trim().split(' ')[0]}.py`)];
      for (const x of tries) add(known.has(x) ? x : source.find((s) => s.endsWith(`/${x}`)));
    }
  } else if (f.endsWith('.go') && goModule) {
    for (const m of t.matchAll(/"([^"\s]+)"/g)) if (m[1].startsWith(`${goModule}/`)) inFolder(m[1].slice(goModule.length + 1), '.go').slice(0, 1).forEach(add);
  } else if (f.endsWith('.rs')) {
    for (const m of t.matchAll(/^\s*(?:pub\s+)?(?:use\s+crate::(\w+)|mod\s+(\w+);)/gm)) add(source.find((s) => new RegExp(`(^|/)${m[1] ?? m[2]}(/mod)?\\.rs$`).test(s)));
  } else if (byNamespace.size) {
    for (const m of t.matchAll(/^\s*(?:using|import)\s+(?:static\s+)?([\w.]+)/gm)) add((byNamespace.get(m[1]) ?? byNamespace.get(m[1].replace(/\.\w+$/, '')))?.[0]);
  }
  return new Set(found);
}
const fanIn = new Map(), between = new Map(), fanOut = new Map();
for (const f of source) {
  const to = targets(f);
  fanOut.set(f, to.size);
  for (const x of to) {
    fanIn.set(x, (fanIn.get(x) ?? 0) + 1);
    const a = part(f), b = part(x);
    if (a !== b) between.set(`${a} → ${b}`, (between.get(`${a} → ${b}`) ?? 0) + 1);
  }
}
h('Most imported files', 'What everything rests on. These usually hold the central ideas and types.');
table(['File', 'Imported by', 'Lines'], top(fanIn).map(([f, n]) => [`\`${f}\``, n, lines(f)]));
h('Dependencies between parts', 'Imports from one part into another. An arrow that is missing can be a rule worth explaining; a pair in both directions is a cycle.');
table(['From → to', 'Imports', ''], top(between, TOP * 2).map(([k, n]) => { const [a, b] = k.split(' → '); return [`\`${a}\` → \`${b}\``, n, between.has(`${b} → ${a}`) ? 'both directions' : '']; }));

// --- History ---------------------------------------------------------------------------------------------------
const commits = (HISTORY ? git('log', '--no-merges', '-n', '4000', '-M', '--name-status', '--format=%x01%h%x02%ad%x02%s%x02%b%x03', '--date=short') : '').split('\x01').slice(1).map((c) => {
  const [head, files = ''] = c.split('\x03');
  const [hash, date, subject, body = ''] = head.split('\x02');
  return { hash, date, subject, body: body.replace(/^(Co-Authored-By|Signed-off-by|Claude-Session|Change-Id|Reviewed-by):.*$/gim, '').trim(), files: files.split('\n').filter(Boolean).map((l) => l.split('\t')) };
});
// From new to old: a file counts under the name it has today
const today = new Map();
const now = (f) => today.get(f) ?? f;
for (const c of commits) {
  c.files = c.files.map(([kind, a, b]) => {
    if (b && kind[0] === 'R') today.set(a, now(b));
    return now(b ?? a);
  });
}
const churn = count(commits.flatMap((c) => c.files.filter((f) => known.has(f))));
h('Changed most often', 'Where the work happens. Together with the size a hint at what is hard.');
table(['File', 'Commits', 'Lines', 'Imports'], top(churn).map(([f, n]) => [`\`${f}\``, n, lines(f), fanOut.get(f)]));
const pairs = new Map();
for (const c of commits) {
  const fs = c.files.filter((f) => known.has(f)).sort();
  if (fs.length < 2 || fs.length > 25) continue;   // a commit that touches everything says nothing about pairs
  for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) if (part(fs[i]) !== part(fs[j])) { const k = `${fs[i]}\0${fs[j]}`; pairs.set(k, (pairs.get(k) ?? 0) + 1); }
}
h('Changed together across parts', 'Files of different parts that change in the same commits: coupling that the imports may not show. Share of the commits of the rarer file.');
table(['File', 'File', 'Together', 'Share'], [...pairs].map(([k, n]) => { const [a, b] = k.split('\0'); return { a, b, n, share: n / Math.min(churn.get(a), churn.get(b)) }; })
  .filter((p) => p.n >= 3 && p.share >= 0.4).sort((a, b) => b.n * b.share - a.n * a.share).slice(0, TOP).map((p) => [`\`${p.a}\``, `\`${p.b}\``, p.n, `${Math.round(p.share * 100)} %`]));

// --- Reasons ---------------------------------------------------------------------------------------------------
const WHY = /\b(because|instead of|on purpose|deliberately|intentionally|otherwise|so that|must not|never|workaround|trade-?off|rather than|no longer|weil|sonst|absichtlich|bewusst|statt|damit)\b/i;
const why = new Map();
for (const f of source) {
  const hits = [];
  let doc = false;   // inside a Python docstring
  text.get(f).split('\n').forEach((l, i) => {
    if (f.endsWith('.py')) { const q = l.match(/"""|'''/g)?.length ?? 0, was = doc; if (q % 2) doc = !doc; if ((was || q) && WHY.test(l)) { hits.push(i + 1); return; } }
    if (/^\s*(\/\/|\/?\*|#|--|<!--)|\s\/\/\s/.test(l) && WHY.test(l)) hits.push(i + 1);
  });
  if (hits.length) why.set(f, hits);
}
h('Comments that give a reason', 'The best source for the “why”. Read these files with the comments first.');
table(['File', 'Comments', 'Lines'], [...why].sort((a, b) => b[1].length - a[1].length).slice(0, TOP * 1.5).map(([f, l]) => [`\`${f}\``, l.length, l.slice(0, 12).join(', ') + (l.length > 12 ? ' …' : '')]));
const SWITCH = /\b(instead of|replace[sd]?|switch(ed)? to|move[sd]? to|drop(ped|s)?|no longer|remove[sd]?|rewrite|introduce|migrate|split|because|revert(ed|s)?|switch(ed)? back|default|deprecate[sd]?|undo|back to|temporar(y|ily)|statt|ersetzt|umgestellt|zurück)\b/i;
const BUMP = /^(build\(deps|chore\(deps|bump |update dependency|\[pre-commit)/i;
const reasoned = commits.filter((c) => !BUMP.test(c.subject)).map((c) => ({ ...c, score: Math.min(c.body.length, 1200) / 200 + (SWITCH.test(c.subject) ? 3 : 0) + (SWITCH.test(c.body) ? 2 : 0) })).filter((c) => c.score >= 2.5).sort((a, b) => b.score - a.score).slice(0, TOP * 2);
h('Commits that may hold a decision', '`git show <hash>` for the full reason.');
table(['Commit', 'Date', 'Subject'], reasoned.map((c) => [c.hash, c.date, c.subject.replace(/\|/g, '\\|')]));

const logs = tracked.filter((f) => /(^|\/)(change(s|log)|history|news|releases?)(\.(md|rst|txt))?$/i.test(f) && !inDocs(f));
const turns = logs.flatMap((f) => readFileSync(path.join(root, f), 'utf8').split('\n').map((l, i) => [f, i + 1, l.trim()]).filter(([, , l]) => /\b(yanked|withdrawn|revert(ed|s)?|deprecate[sd]?|removed?|no longer|default|breaking|incompatible|security)\b/i.test(l)));
if (turns.length) {
  h('Turning points in the changelog', 'What was withdrawn, reverted, deprecated or changed for everyone. Reverted solutions are the best options of a decision.');
  for (const [f, n, l] of turns.slice(0, TOP * 1.5)) out.push(`- \`${f}:${n}\` ${l.slice(0, 160)}`);
}
const host = (() => { try { return git('remote', 'get-url', 'origin').trim(); } catch { return ''; } })();
const refs = commits.filter((c) => /(^|\s|\()(#|!)\d+\b|\/(issues|pull|merge_requests)\/\d+/.test(`${c.subject}\n${c.body}`)).length;
if (host && refs) out.push('', `${refs} commits point to issues or pull requests of ${host.replace(/\/\/[^/@]*@/, '//')}. The discussion there often holds the reason that the commit leaves out.`);

// --- Words already written -------------------------------------------------------------------------------------
h('Existing text', 'Start from what people have written, and check it against the code: old notes describe plans.');
const written = new Map();   // folder → texts; README and the like first, a folder with many pages in one line
for (const f of tracked.filter((x) => /\.(md|mdx|rst|adoc)$/i.test(x) && !NOISE.test(x))) { const d = path.posix.dirname(f).split('/').slice(0, 2).join('/'); written.set(d, [...written.get(d) ?? [], f]); }
for (const [d, list] of [...written].sort((a, b) => a[0].split('/').length - b[0].split('/').length || a[0].localeCompare(b[0])).slice(0, TOP * 2)) {
  if (d !== '.' && list.length > 6) out.push(`- \`${d}/\`: ${list.length} files, such as \`${list.sort((a, b) => a.length - b.length)[0]}\``);
  else for (const f of list) out.push(`- \`${f}\``);
}
const ignored = git('ls-files', '-o', '-i', '--exclude-standard', '--directory').split('\n').filter((x) => x && !/node_modules|(^|\/)\.?(dist|build|cache|venv)/i.test(x));
const priv = ignored.filter((x) => /\.(md|mdx|rst|adoc|txt)$/i.test(x) || (x.endsWith('/') && readdirSync(path.join(root, x)).some((e) => /\.(md|mdx|rst|adoc)$/i.test(e))));
if (priv.length) out.push('', `**Not in the repo** (ignored by Git, so other readers do not have it: never link to it, and ask before you publish what it says): ${priv.slice(0, 12).map((x) => `\`${x}\``).join(', ')}`);

console.log(out.join('\n'));
