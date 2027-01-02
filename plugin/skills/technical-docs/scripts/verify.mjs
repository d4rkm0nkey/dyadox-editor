#!/usr/bin/env node
// Checks Dyadox docs against the code they describe. `dyadox check` knows whether the docs are well-formed and the
// links work; this script looks for what a model writes from imagination: files, names, flags and scripts that do not
// exist, pasted code that is not in the repo, and source files no page is responsible for.
//
//   node verify.mjs <docs-folder> [--json] [--coverage] [--claims] [--strict]
//
//   --coverage  list every source file no page covers, not only the largest
//   --claims    list the sentences that speak about all cases (always, never, only …): check these first, by hand
//   --strict    exit code 1 for warnings too (default: only for errors)
//
// A name that is deliberately not in the code (removed, planned, from another system) goes into a comment in the page:
//   <!-- verify: ignore oldName, other-system/path.ts -->
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const dir = argv.find((a) => !a.startsWith('--'));
if (!dir || !existsSync(dir)) { console.error('Usage: node verify.mjs <docs-folder> [--json] [--coverage] [--claims] [--strict]'); process.exit(2); }
const docsAbs = path.resolve(dir);
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'ignore'] });
let root;
try { root = git(docsAbs, 'rev-parse', '--show-toplevel').trim(); } catch { console.error('The docs are not in a Git repo'); process.exit(2); }
const posix = (p) => p.split(path.sep).join('/');
const docs = posix(path.relative(root, docsAbs));

const CODE = /\.(m?[jt]sx?|c[jt]s|vue|svelte|py|go|rs|java|kt|kts|cs|fs|rb|php|swift|scala|c|cc|cpp|h|hpp|ex|exs|dart|lua|sql|sh|proto|graphql)$/i;
const NOT_SOURCE = /(^|\/)(\.devcontainer|node_modules|vendor|dist|build|fixtures?|generated|examples?|tests?|__tests__|spec|e2e|testdata|__snapshots__)\/|[._-](test|spec|config)\.[^/]+$|_test\.go$|Tests?\.(cs|java|kt)$|\.d\.ts$|\.min\.|(^|\/)docs?\/conf\.py$/i;
// New files that are not committed yet count as well: docs and code come in the same change
const all = [...new Set(git(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0'))].filter((f) => f && existsSync(path.join(root, f)));
const inDocs = (f) => docs !== '' && f.startsWith(`${docs}/`);
const repo = all.filter((f) => !inDocs(f));
const files = new Set(repo), folders = new Set(['.']);
for (const f of repo) for (let d = path.posix.dirname(f); d !== '.'; d = path.posix.dirname(d)) folders.add(d);

// Names that stand only in prose (README, changelog) are not in the code: often they were removed
const PROSE = /\.(md|mdx|rst|adoc|txt)$|(^|\/)(change(s|log)|history|news)[^/]*$/i;
const words = new Set(), told = new Set(), texts = new Map();
for (const f of repo) {
  const abs = path.join(root, f);
  for (const w of f.split(/[^\p{L}\p{N}_$]+/u)) words.add(w);
  if (statSync(abs).size > 2e6) continue;
  const t = readFileSync(abs, 'utf8');
  if (t.includes('\0')) continue;
  texts.set(f, t);
  const to = PROSE.test(f) ? told : words;
  for (const m of t.matchAll(/[\p{L}_$][\p{L}\p{N}_$]*/gu)) to.add(m[0]);
}
const isCommit = (h) => { try { git(root, 'cat-file', '-e', `${h}^{commit}`); return true; } catch { return false; } };
// Catalogs with texts for the interface, and skills or prompts for agents, need no page
const NO_PAGE = /(^|\/)(i18n|locales?|translations?|lang)\/(.*\/)?(messages|[a-z]{2}([-_][A-Za-z]{2})?)(\/|\.)|(^|\/)skills\/[^/]+\/scripts\//;
const source = repo.filter((f) => CODE.test(f) && !NOT_SOURCE.test(f) && !NO_PAGE.test(f) && texts.has(f));
const anywhere = (s) => [...texts.values()].some((t) => t.includes(s));
const scripts = new Set();
for (const [f, t] of texts) if (path.posix.basename(f) === 'package.json') { try { Object.keys(JSON.parse(t).scripts ?? {}).forEach((s) => scripts.add(s)); } catch { /* not JSON */ } }

/** The commit that took a name or file out of the repo: removed is something else than invented. Few lookups, each limited. */
const gone = new Map();
function removedIn(what, isFile) {
  if (!gone.has(what)) {
    let hash = '';
    if (gone.size < 60) try { hash = execFileSync('git', ['log', '-1', '--format=%h', ...(isFile ? ['--diff-filter=DR', '--', `:(glob)**/${what}`, what] : [`-S${what}`, '--', '.', ...(docs ? [`:!${docs}`] : [])])], { cwd: root, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* too slow or no history */ }
    gone.set(what, hash);
  }
  return gone.get(what);
}

const issues = [];
const isDecision = (f) => /(^|\/)\d{3,4}-[^/]+\.md$/.test(f);
const report = (file, line, severity, code, message) => {
  if (code === 'removed' && isDecision(file)) return;   // decisions are about what was there before
  issues.push({ file, line, severity, code, message });
};
const lineAt = (t, i) => t.slice(0, i).split('\n').length;
const bySuffix = (p) => repo.filter((f) => f === p || f.endsWith(`/${p}`));
const isIgnored = (p) => { try { git(root, 'check-ignore', '-q', p); return true; } catch { return false; } };

const FILLER = {
  en: /\b(robust(ly)?|seamless(ly)?|leverag(e|es|ing)|powerful|cutting[- ]edge|state[- ]of[- ]the[- ]art|blazing(ly)?|effortless(ly)?|elegant(ly)?|sophisticated|comprehensive|world[- ]class|best[- ]in[- ]class|it is (important|worth) (to note|noting)|as (mentioned|described) (above|earlier)|plays? an? (crucial|key|vital|central) role|in order to|under the hood, it|delve|dive deep|ensures? that everything|simply|just works|of course|obviously|easy to (use|extend|maintain))\b/gi,
  de: /\b(robust(e[rnsm]?)?|nahtlos(e[rnsm]?)?|leistungsstark(e[rnsm]?)?|mächtig(e[rnsm]?)?|elegant(e[rnsm]?)?|umfassend(e[rnsm]?)?|es ist wichtig zu beachten|wie (oben|bereits) (erwähnt|beschrieben)|spielt eine (zentrale|wichtige|entscheidende) rolle|selbstverständlich|natürlich|einfach nur|mühelos(e[rnsm]?)?|modernste[rnsm]?)\b/gi,
};
// Claims about all cases: most wrong statements stand in such a sentence
const CLAIM = {
  en: /\b(always|never|only|nobody|nothing|no one|cannot|impossible|guarantee[sd]?|in every|every time)\b/i,
  de: /\b(immer|nie|niemals|nur|niemand|nichts|unmöglich|garantiert|in jedem|jedes Mal)\b/i,
};
const claims = [];
const GRAPH = 'flow|states|swimlane|c4-context|c4-container|c4-component|deployment|system-design|messaging|context-map|classes|erd|mindmap|domain-story|eventstorming|sequence';
const DIAGRAM = new RegExp(`<(${GRAPH}|file-tree|tree|timeline|bars|pipeline|decisions|matrix|risk-matrix|journey|kpi)(\\s[^>]*)?>([\\s\\S]*?)</\\1>`, 'g');
const config = existsSync(path.join(docsAbs, 'dyadox.yaml')) ? readFileSync(path.join(docsAbs, 'dyadox.yaml'), 'utf8') : '';
const docLang = config.match(/^lang:\s*["']?(\w+)/m)?.[1] ?? 'en';

const PATHLIKE = /^(?:\.{1,2}\/)*((?:[\p{L}\p{N}_@.$-]+\/)*[\p{L}\p{N}_@.$-]*\.[\p{L}][\p{L}\p{N}]{0,9})(?::(\d+)(?:-(\d+))?|#L(\d+)(?:-L?(\d+))?)?$/u;
const KNOWN_EXT = new Set(repo.map((f) => path.posix.extname(f).slice(1)).filter(Boolean));

const EXAMPLE = /simplified|shortened|sketch|pseudo|vereinfacht|gekürzt|skizze|example|beispiel|hypothe/i;
const STATUS = new Set(['proposed', 'accepted', 'superseded', 'rejected', 'deprecated', 'vorgeschlagen', 'angenommen', 'abgelöst', 'abgelehnt']);

/** One piece of inline code or a name in a diagram: what it claims to be, and whether that exists. */
function checkName(file, line, raw, ignore) {
  const s = raw.trim();
  if (!s || s.length > 120 || ignore.has(s) || [...s].length < 3 || STATUS.has(s)) return;
  if (/[*{}…<>]|\.\.\./.test(s)) return;   // patterns, placeholders, tags
  if (/^[0-9a-f]{7,64}$/.test(s) && /\d/.test(s)) { if (!isCommit(s)) report(file, line, 'error', 'missing-commit', `No commit ${s} in this repo`); return; }
  const script = s.match(/^(?:npm|pnpm|yarn|bun) run ([\w:.-]+)/);
  if (script) { if (!scripts.has(script[1])) report(file, line, 'error', 'missing-script', `No package.json has the script "${script[1]}"`); return; }
  const p = s.match(PATHLIKE);
  if (p && (s.includes('/') || KNOWN_EXT.has(path.posix.extname(p[1]).slice(1)))) {
    const hits = bySuffix(p[1]);
    if (!hits.length) {
      if (/(^|\/)(dist|build|out|target|bin)[\w-]*\//.test(p[1]) && anywhere(p[1].split('/').find((x) => /^(dist|build|out|target|bin)/.test(x)))) return;   // made by the build, not in Git
      if (all.some((f) => inDocs(f) && f.endsWith(`/${p[1]}`))) return;
      if (words.has(p[1].split('.').pop()) && /^[\p{L}_$][\p{L}\p{N}_$]*(\.[\p{L}_$][\p{L}\p{N}_$]*)+$/u.test(p[1]) && p[1].split('.').every((w) => words.has(w))) return;   // state.docs: a property
      if (anywhere(p[1])) return;   // a path at run time (settings.json, /api/files) that the code mentions
      if (existsSync(path.join(root, p[1])) && isIgnored(p[1])) { report(file, line, 'error', 'private-file', `${p[1]} is ignored by Git: readers of the repo do not have it`); return; }
      const hash = removedIn(p[1], true);
      if (hash) report(file, line, 'warning', 'removed', `The file ${p[1]} is no longer in the repo (commit ${hash}). Say that it was removed, or correct it`);
      else report(file, line, 'error', 'missing-file', `No file ${p[1]} in the repo`);
    } else if (p[2] || p[4]) {
      const last = Number(p[3] ?? p[5] ?? p[2] ?? p[4]), n = Math.max(...hits.map((f) => texts.get(f)?.split('\n').length ?? Infinity));
      if (last > n) report(file, line, 'error', 'line-range', `${p[1]} has only ${n} lines`);
    }
    return;
  }
  if (/^[\p{L}\p{N}_@.$-]+(\/[\p{L}\p{N}_@.$-]+)*\/$/u.test(s)) {   // folder/
    const d = s.slice(0, -1).replace(/^(\.{1,2}\/)+/, '');
    if (![...folders].some((f) => f === d || f.endsWith(`/${d}`)) && !anywhere(d) && !existsSync(path.join(docsAbs, d))) report(file, line, 'error', 'missing-file', `No folder ${s} in the repo`);
    return;
  }
  const flag = s.match(/(?:^|\s)(--[a-z][\w-]+)/);
  if (flag) { if (!anywhere(flag[1]) && !anywhere(flag[1].slice(2))) report(file, line, 'error', 'missing-name', `The option ${flag[1]} is nowhere in the code`); return; }
  // f(x, key=1): the names of the arguments as well
  for (const m of (s.match(/^[\w.$]+\((.*)\)$/s)?.[1] ?? '').matchAll(/(?<![\w"'.])([A-Za-z_]\w+)\s*=(?!=)/g)) if (!words.has(m[1]) && !ignore.has(m[1])) report(file, line, 'error', 'missing-name', `The argument ${m[1]} (in ${s}) is nowhere in the code`);
  const name = s.replace(/\(.*\)$/s, '').replace(/\?|!$/g, '');
  if (!/^[\p{L}_$][\p{L}\p{N}_$]*((\.|::|->|#)[\p{L}_$][\p{L}\p{N}_$]*)*$/u.test(name)) return;
  for (const w of name.split(/\.|::|->|#/)) if (!words.has(w) && !ignore.has(w)) {
    const where = w === name ? '' : ` (in ${s})`, hash = removedIn(w, false);
    if (hash || told.has(w)) report(file, line, 'warning', 'removed', `The name ${w}${where} is not in the code${hash ? ` any more (last seen in commit ${hash})` : ', only in README or changelog'}. Say that it was removed, or correct it`);
    else report(file, line, 'error', 'missing-name', `The name ${w}${where} is nowhere in the code`);
    return;
  }
}

/** Glob of `covers:` as a regular expression, relative to the Git root. */
const glob = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?|\*|\?/g, (m) => m.startsWith('**') ? '.*' : m === '*' ? '[^/]*' : '[^/]')}$`);
const covered = new Map();   // source file → pages
const cover = (f, page) => covered.set(f, new Set([...covered.get(f) ?? [], page]));

// `*.viz` belong to the docs as pages do
const pages = all.filter((f) => inDocs(f) || docs === '').filter((f) => /\.(md|viz)$/.test(f) && !/(^|\/)(AGENTS|CLAUDE)\.md$/.test(f) && !f.startsWith(docs ? `${docs}/templates/` : 'templates/'));
const stats = { pages: 0, diagrams: 0, decisions: 0, embeds: 0 };
for (const f of pages) {
  const raw = readFileSync(path.join(root, f), 'utf8');
  const ignore = new Set([...raw.matchAll(/<!--\s*verify:\s*ignore\s+([\s\S]*?)-->/g)].flatMap((m) => m[1].split(/[,\n]/).map((x) => x.trim())).filter(Boolean));
  const head = raw.match(/^---\n([\s\S]*?)\n---\n/);
  const front = head?.[1] ?? '';
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  let body = head ? blank(head[0]) + raw.slice(head[0].length) : raw;
  body = body.replace(/<!--[\s\S]*?-->/g, blank);
  if (f.endsWith('.md')) stats.pages++;
  if (/^supersedes:|^deciders:/m.test(front) || isDecision(f)) stats.decisions++;

  // covers: what the page is responsible for
  const cov = front.match(/^covers:[ \t]*(.*(?:\n[ \t]+-.*)*)/m)?.[1] ?? '';
  for (const g of cov.split(/\n\s*-\s*|[[\],\n]/).map((x) => x.trim().replace(/^-\s*|^["']|["']$/g, '')).filter(Boolean)) {
    const re = glob(g), hits = repo.filter((x) => re.test(x));
    if (!hits.length) report(f, 1, 'error', 'covers-nothing', `covers: ${g} matches no file (patterns are relative to the Git root)`);
    hits.forEach((x) => cover(x, f));
    const src = hits.filter((x) => source.includes(x));
    if (src.length > 40 && src.length > source.length * 0.25) report(f, 1, 'warning', 'covers-too-much', `covers: ${g} matches ${src.length} of ${source.length} source files: every change would call for this page, so nobody will look. Name what the page describes`);
  }
  const rel = (p) => posix(path.posix.normalize(path.posix.join(path.posix.dirname(f), decodeURI(p))));
  for (const m of body.matchAll(/<code-file\b[^>]*\bsrc="([^"]+)"/g)) { stats.embeds++; cover(rel(m[1]), f); }

  /** Does a sentence next to the diagram say what to see? */
  const bare = (from, to) => {
    const before = body.slice(0, from).trimEnd().split('\n').pop() ?? '', after = body.slice(to).trimStart().split('\n')[0] ?? '';
    const prose = (l) => /\p{L}{2,}.*\s.*\p{L}{2,}/u.test(l) && !/^(#|<(?!strong|em|b|i|a|code)|\||---)/.test(l.trim());
    return !prose(before) && !prose(after) && !/^<\/?(column|card)/.test(before.trim());
  };
  const tooLarge = (line, what, count) => report(f, line, 'warning', 'large-diagram', `${what} has about ${count} elements: split it, or leave out what this page does not explain`);

  // Code blocks: copied from the repo, or not from the repo at all
  body = body.replace(/^( *)(```+|~~~+)([^\n]*)\n([\s\S]*?)^\1\2[ \t]*$/gm, (whole, _in, _fence, info, code, at) => {
    const lang = info.trim().split(/[\s{]/)[0].toLowerCase(), line = lineAt(body, at);
    // What an example or an output on this page introduces may be named in its text
    if (!CODE.test(`x.${lang}`) || EXAMPLE.test(body.slice(Math.max(0, at - 500), at) + info + code.split('\n')[0])) for (const w of code.matchAll(/[\p{L}_$][\p{L}\p{N}_$-]*/gu)) { ignore.add(w[0]); }
    if (lang === 'mermaid') {   // a diagram and no code
      stats.diagrams++;
      if (bare(at, at + whole.length)) report(f, line, 'warning', 'bare-diagram', 'The Mermaid diagram stands without a sentence that says what the reader should see in it');
      const own = code.match(/^\s*(style|classDef|linkStyle)\b|"?theme(Variables)?"?\s*:/m);
      if (own) report(f, line, 'warning', 'mermaid-colors', `"${own[0].trim()}" sets colors: they stay the same in dark mode and next to other diagrams. Leave them to the theme`);
      if (/^\s*(flowchart|graph)\b/m.test(code)) {
        const names = new Set();
        for (const l of code.split('\n').map((x) => x.trim()).filter((x) => x && !/^(%%|---|flowchart|graph|subgraph|end\b|direction|click|style|classDef|class|linkStyle)/.test(x))) {
          for (const e of l.split(/\s*<?(?:--+|==+|-\.+-?)[->xo=]*(?:\|[^|]*\|)?\s*|\s+&\s+/)) { const id = e.match(/^[\p{L}\p{N}_]+/u)?.[0]; if (id) names.add(id); }
        }
        if (names.size > 16) tooLarge(line, 'The Mermaid diagram', names.size);
      }
      return blank(whole);
    }
    const real = code.split('\n').map((l) => l.trim()).filter((l) => l.length > 3);
    if (!/^(text|txt|bash|sh|shell|console|diff|markdown|md|html|json|yaml|yml|http|)$/.test(lang) && real.length >= 4) {
      const home = [...texts].filter(([x]) => CODE.test(x)).find(([, t]) => real.every((l) => t.includes(l)));
      if (home) report(f, line, 'warning', 'copied-code', `This code is in ${home[0]}: embed it with <code-file>, a copy ages`);
      else if (!EXAMPLE.test(body.slice(Math.max(0, at - 500), at) + info + code.split('\n')[0])) report(f, line, 'warning', 'unknown-code', 'This code is not in the repo. If it is simplified or an example, say so in the sentence before it');
    }
    return blank(whole);
  });

  // Diagrams: size, and whether a sentence says what to see
  for (const m of body.matchAll(DIAGRAM)) {
    stats.diagrams++;
    const line = lineAt(body, m.index), inner = m[3];
    if (new RegExp(`^(${GRAPH})$`).test(m[1]) && m[1] !== 'sequence') {
      const names = new Set();
      for (const l of inner.split('\n').map((x) => x.trim()).filter((x) => x && !/^(#|variant:|variante:|- |\+|~|<)/i.test(x))) {
        const ends = l.split(/\s(?:[-.<>|*o"\d ]*(?:--|\.\.|->)[-.<>|*o]*)\s/);
        for (const e of ends.length > 1 ? ends : [l]) names.add(e.replace(/^\[([^\]]+)\]\([^)]*\)/, '$1').replace(/\s*[[:"].*$/, '').replace(/^.*\s=\s/, '').trim());
      }
      names.delete('');
      if (names.size > 16 && !/^(erd|classes)$/.test(m[1])) tooLarge(line, `<${m[1]}>`, names.size);
    }
    if (f.endsWith('.md') && m[1] !== 'kpi' && bare(m.index, m.index + m[0].length)) report(f, line, 'warning', 'bare-diagram', `<${m[1]}> stands without a sentence that says what the reader should see in it`);
    if (m[1] !== 'file-tree') for (const n of inner.matchAll(/(?<![\p{L}\p{N}_/.-])([\p{L}\p{N}_-]+(?:\/[\p{L}\p{N}_.-]+)*\.[a-z]{1,6})(?![\p{L}\p{N}_/-])/gu)) if (CODE.test(n[1])) checkName(f, line + lineAt(inner, n.index) - 1, n[1], ignore);
  }

  // Links that leave the docs
  for (const m of body.matchAll(/\]\((?!https?:|mailto:|#)([^)\s]+)/g)) {
    const [target] = m[1].split('#');
    if (!target) continue;
    const t = rel(target);
    if (inDocs(t) || t.startsWith('..')) continue;
    if (files.has(t)) cover(t, f);
    else if (existsSync(path.join(root, t)) && isIgnored(t)) report(f, lineAt(body, m.index), 'error', 'private-file', `${t} is ignored by Git: readers of the repo do not have it`);
  }

  // Inline code
  const prose = body.replace(new RegExp(`<(${GRAPH}|file-tree|tree|style|script|svg)\\b[\\s\\S]*?</\\1>`, 'g'), blank);
  for (const m of prose.matchAll(/(?<!`)`([^`\n]+)`(?!`)/g)) checkName(f, lineAt(prose, m.index), m[1], ignore);

  const lang = front.match(/^lang:\s*(\w+)/m)?.[1] ?? docLang;
  const plain = prose.replace(/`[^`\n]+`/g, blank).replace(/<[^>]+>/g, blank);
  if (has('--claims') && f.endsWith('.md')) prose.split('\n').forEach((l, i) => {
    for (const s of l.split(/(?<=[.!?:])\s+(?=[\p{Lu}“„`*])/u)) if (!/^\s*(#|<|\|?\s*-{3})/.test(s) && (CLAIM[lang] ?? CLAIM.en).test(s.replace(/`[^`\n]+`/g, ''))) claims.push({ file: f, line: i + 1, text: s.replace(/^[\s|>*-]+/, '').trim() });
  });
  for (const m of plain.matchAll(FILLER[lang] ?? FILLER.en)) report(f, lineAt(plain, m.index), 'warning', 'filler', `“${m[0]}” says nothing a reader can check: state the fact behind it or drop it`);
}

const size = (f) => texts.get(f).split('\n').length;
const open = source.filter((f) => !covered.has(f)).sort((a, b) => size(b) - size(a));
const total = source.reduce((n, f) => n + size(f), 0), done = total - open.reduce((n, f) => n + size(f), 0);
const errors = issues.filter((i) => i.severity === 'error').length;
if (has('--json')) console.log(JSON.stringify({ issues, stats, ...(has('--claims') ? { claims } : {}), coverage: { lines: total, covered: done, open: open.map((f) => ({ file: f, lines: size(f) })) } }, null, 2));
else {
  for (const i of issues.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) console.log(`${i.file}:${i.line}  ${i.severity}  ${i.code}  ${i.message}`);
  if (claims.length) console.log(`\nClaims about all cases (${claims.length}). Look for the case in which each one does not hold:\n${claims.map((c) => `  ${c.file}:${c.line}  ${c.text.slice(0, 220)}`).join('\n')}`);
  console.log(`\n${errors} errors, ${issues.length - errors} warnings in ${stats.pages} pages (${stats.diagrams} diagrams, ${stats.embeds} embedded code files, ${stats.decisions} decisions)`);
  console.log(`Code with a page that is responsible for it: ${total ? Math.round(done / total * 100) : 100} % of ${total} lines${open.length ? `. Without one${has('--coverage') ? '' : ', largest first'}:` : ''}`);
  for (const f of has('--coverage') ? open : open.slice(0, 15)) console.log(`  ${String(size(f)).padStart(5)}  ${f}`);
}
process.exit(errors || (has('--strict') && issues.length) ? 1 : 0);
