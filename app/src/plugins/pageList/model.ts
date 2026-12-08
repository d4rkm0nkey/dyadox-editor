// <page-list>: pages of a folder as a table, list, cards or board (Kanban), columns from the front matter
// (docs/23-entscheidungen.md, section 2). Pure functions without DOM and store: the view
// (pageList.ts) and `dyadox check` pass the pages in.
// Fixed column names are keywords (`number`, German alias `nummer` …, see core/i18n/keywords.ts);
// headings, dates and the empty text follow the document language.
import { readFrontmatter, asList, asText, isPageValue } from '../../core/frontmatter';
import { pageTitle } from '../../core/printDoc';
import { leadingNumber, isTemplateFile } from '../../core/templates';
import { statusBadge, statusWord } from '../../core/status';
import { dirname, ext, normalize, relativeFrom, encodeLinkPath, resolveLink, companionDir, stem } from '../../core/paths';
import { START_FILE } from '../../core/start';
import { keyLabel, pageLabel } from '../../core/properties';
import { t, translate, type MessageKey } from '../../core/i18n';
import { docLang, intlLocale, compareText, formatDate as formatDocDate } from '../../core/i18n/docLang';
import { canonicalKeyword, spellKeyword, allKeywordForms } from '../../core/i18n/keywords';

export interface PageSource { path: string; text: string }

export interface PageListInput {
  /** page the list is in (paths in `from` and links are relative to it) */
  file: string;
  attrs: Record<string, string>;
  /** all pages of the documentation (.md) with text */
  pages: PageSource[];
  /** Does the folder exist? */
  dirExists: (dir: string) => boolean;
  /** order in the tree (`order:` of the page the folder belongs to) */
  orderOf?: (dir: string) => string[] | null;
  /** number of backlinks of a page (column `links`) */
  backlinks?: (path: string) => number;
}

/** All accepted names of the fixed columns (canonical and aliases), e.g. for `dyadox check`. */
export const FIXED_COLUMNS: string[] = allKeywordForms('pageListColumn');
/** keys that are never suggested as a column */
const HIDDEN_KEYS = new Set(['format', 'order', 'template', 'covers', 'properties', 'title']);

const FIXED_LABELS: Record<string, MessageKey> = { number: 'views.pageListColNumber', title: 'views.pageListColTitle', path: 'views.pageListColPath', links: 'views.pageListColLinks' };
const labelOf = (key: string) => { const c = columnKey(key); return FIXED_LABELS[c] ? translate(docLang(), FIXED_LABELS[c]) : keyLabel(key); };
/** Canonical name of a fixed column (`nummer` → `number`), other keys unchanged. */
export const columnKey = (key: string) => canonicalKeyword('pageListColumn', key) ?? key;

/** `key` as written in `columns` (or, for automatic columns, in the document language); cells are stored under it. */
export interface Column { key: string; label: string }

export type Cell =
  | { kind: 'text'; text: string; sort: string | number }
  | { kind: 'status'; text: string; sort: string }
  | { kind: 'date'; text: string; sort: string }
  | { kind: 'links'; items: { href: string; label: string }[]; sort: string };

export interface Row { path: string; href: string; title: string; cells: Record<string, Cell> }
export interface Group { label: string; rows: Row[] }

export interface PageList {
  dirs: string[];
  columns: Column[];
  groups: Group[];
  view: (typeof VIEWS)[number];
  empty: string;
  problems: string[];
  /** all keys from the front matter of the pages found (for suggestions in `dyadox check`) */
  keys: string[];
  count: number;
}

/** Views of the list; `board` shows the groups as columns side by side (Kanban, display only). */
export const VIEWS = ['table', 'list', 'cards', 'board'] as const;

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const splitList = (v: string | undefined) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** Folders from `from` (relative to the page, "/" at the start: from the documentation folder); without it the page's own folder. */
export function fromDirs(file: string, from: string | undefined): string[] {
  const list = splitList(from);
  if (!list.length) return [file === START_FILE ? '' : companionDir(file)];
  return list.map((f) => (f.startsWith('/') ? normalize(f) : normalize(`${dirname(file)}/${f}`)));
}

/** Is `path` in `dir` (at most `depth` levels deep)? */
function within(path: string, dir: string, depth: number): boolean {
  const prefix = dir ? dir + '/' : '';
  if (!path.startsWith(prefix)) return false;
  const levels = path.slice(prefix.length).split('/').length;
  return levels <= depth;
}

/** Status and date from the text if the front matter does not have them (ADRs in the style of adr-tools). */
export function bodyFallback(text: string): { status?: string; date?: string } {
  const out: { status?: string; date?: string } = {};
  const st = /^#{2,3}[ \t]+Status[ \t]*\r?\n+[ \t]*([^\n#][^\n]*)/im.exec(text);
  if (st) out.status = st[1].trim().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  const dm = /^(?:Date|Datum)[ \t]*:[ \t]*(\d{4}-\d{2}-\d{2})/im.exec(text); // i18n-ok: "Datum" is the German heading in ADRs
  if (dm) out.date = dm[1];
  return out;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** ISO date (YYYY-MM-DD) in the document language, e.g. 05.03.2026 or 03/05/2026; other values unchanged. */
export function formatDate(v: string): string {
  const m = DATE_RE.exec(v);
  if (!m) return v;
  return formatDocDate(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
}

interface Condition { key: string; not: boolean; values: string[] | null }

/** `where="status=accepted|proposed, !supersedes, owner"` */
export function parseWhere(where: string | undefined): Condition[] {
  return splitList(where).map((c) => {
    const m = /^(!?)([\w-]+)\s*(!?=)\s*(.*)$/.exec(c);
    if (m) return { key: m[2], not: m[3] === '!=', values: m[4].split('|').map((v) => v.trim().toLowerCase()) };
    const neg = c.startsWith('!');
    return { key: c.replace(/^!/, '').trim(), not: neg, values: null };
  });
}

/** Computes the page list. */
export function buildPageList(input: PageListInput): PageList {
  const { file, attrs } = input;
  const dirs = fromDirs(file, attrs.from);
  const depth = Math.max(1, Math.min(9, Number(attrs.depth) || 1));
  const view = VIEWS.find((v) => v === attrs.view) ?? 'table';
  // a board needs groups: by status unless given
  const group = attrs.group || (view === 'board' ? 'status' : '');
  const problems: string[] = [];
  for (const d of dirs) if (d && !input.dirExists(d)) problems.push(t('views.pageListNoFolder', { dir: d, from: attrs.from ?? '' }));

  const pages = input.pages
    .filter((p) => ext(p.path) === '.md' && p.path !== file && !isTemplateFile(p.path) && dirs.some((d) => within(p.path, d, depth)));

  // read the front matter, keys in order of first appearance
  const keyCount = new Map<string, number>();
  const metas = pages.map((p) => {
    const fm = readFrontmatter(p.text);
    const data: Record<string, unknown> = { ...fm.data };
    const fb = bodyFallback(p.text);
    if (data.status === undefined && fb.status) data.status = fb.status;
    if (data.date === undefined && fb.date) data.date = fb.date;
    for (const k of Object.keys(data)) if (!HIDDEN_KEYS.has(k)) keyCount.set(k, (keyCount.get(k) ?? 0) + 1);
    return { page: p, data, num: leadingNumber(p.path) };
  });
  const keys = [...keyCount.keys()];
  const titles = new Map(input.pages.map((p) => [p.path, pageTitle(p.path, p.text)]));

  // columns: given, or title + keys that at least half of the pages have
  let columns: Column[];
  const given = splitList(attrs.columns);
  if (given.length) {
    columns = given.map((c) => {
      const i = c.indexOf(':');
      const key = (i < 0 ? c : c.slice(0, i)).trim();
      return { key, label: i < 0 ? labelOf(key) : c.slice(i + 1).trim() };
    });
  } else {
    const half = Math.max(1, Math.ceil(metas.length / 2));
    const auto = keys.filter((k) => (keyCount.get(k) ?? 0) >= half);
    const numbered = metas.length > 0 && metas.some((m) => m.num !== null);
    // fixed columns spelled in the document language (`nummer` in German documents), like a user would write them
    const fixed = (c: string) => spellKeyword('pageListColumn', c, docLang());
    columns = [...(numbered ? [fixed('number')] : []), fixed('title'), ...auto].map((key) => ({ key, label: labelOf(key) }));
  }
  const showsNumber = columns.some((c) => columnKey(c.key) === 'number');

  const label = (path: string) => pageLabel(path, titles.get(path));
  const href = (target: string) => encodeLinkPath(relativeFrom(file, target));

  const cellFor = (key: string, m: (typeof metas)[number]): Cell => {
    const path = m.page.path;
    const f = columnKey(key);
    if (f === 'number') return { kind: 'text', text: m.num === null ? '' : String(m.num), sort: m.num ?? Number.MAX_SAFE_INTEGER };
    if (f === 'title') {
      let title = titles.get(path) ?? stem(path);
      if (showsNumber && m.num !== null) title = title.replace(new RegExp(`^0*${m.num}[.:]\\s+`), '');
      return { kind: 'links', items: [{ href: href(path), label: title }], sort: title.toLowerCase() };
    }
    if (f === 'path') return { kind: 'text', text: path, sort: path };
    if (f === 'links') { const n = input.backlinks?.(path) ?? 0; return { kind: 'text', text: String(n), sort: n }; }
    const v = m.data[key];
    const list = asList(v);
    if (key === 'status' && list.length) return { kind: 'status', text: list.join(', '), sort: statusWord(list[0]) };
    if (list.length && list.every(isPageValue)) {
      const items = list.map((raw) => {
        const target = resolveLink(path, raw) ?? raw;
        return { href: href(target), label: titles.has(target) ? label(target) : raw };
      });
      return { kind: 'links', items, sort: items.map((i) => i.label).join(', ').toLowerCase() };
    }
    const text = asText(v);
    if (DATE_RE.test(text)) return { kind: 'date', text: formatDate(text), sort: text };
    const num = Number(text);
    return { kind: 'text', text, sort: text !== '' && Number.isFinite(num) ? num : text.toLowerCase() };
  };

  // filter
  const where = parseWhere(attrs.where);
  const passes = (m: (typeof metas)[number]) => where.every((w) => {
    const vals = columnKey(w.key) === 'number' ? (m.num === null ? [] : [String(m.num)]) : asList(m.data[w.key]);
    if (w.values === null) return w.not ? vals.length === 0 : vals.length > 0;
    const norm = vals.map((v) => (w.key === 'status' ? statusWord(v) : v.trim().toLowerCase()));
    const hit = norm.some((v) => w.values!.includes(v));
    return w.not ? !hit : hit;
  });

  const order = (d: string) => input.orderOf?.(d) ?? null;
  let rows = metas.filter(passes).map((m) => {
    const cells: Record<string, Cell> = {};
    for (const c of columns) cells[c.key] = cellFor(c.key, m);
    for (const s of [...splitList(attrs.sort), group].map((x) => x.replace(/^-/, '')).filter(Boolean)) if (!cells[s]) cells[s] = cellFor(s, m);
    return { row: { path: m.page.path, href: href(m.page.path), title: label(m.page.path), cells } as Row, m };
  });

  // sorting: given, else as in the tree (order:, then alphabetical)
  const sorts = splitList(attrs.sort).map((s) => ({ key: s.replace(/^-/, ''), desc: s.startsWith('-') }));
  const cmp = (a: string | number, b: string | number) => (typeof a === 'number' && typeof b === 'number' ? a - b
    : String(a).localeCompare(String(b), intlLocale(), { numeric: true }));
  rows.sort((x, y) => {
    for (const s of sorts) {
      const a = x.row.cells[s.key]?.sort ?? '', b = y.row.cells[s.key]?.sort ?? '';
      // empty values always at the end
      if ((a === '') !== (b === '')) return a === '' ? 1 : -1;
      const c = cmp(a, b);
      if (c) return s.desc ? -c : c;
    }
    const dx = dirname(x.row.path), dy = dirname(y.row.path);
    if (dx === dy) {
      const o = order(dx);
      if (o) {
        const ia = o.indexOf(stem(x.row.path)), ib = o.indexOf(stem(y.row.path));
        if (ia >= 0 || ib >= 0) return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      }
    }
    return compareText(x.row.path, y.row.path);
  });

  // groups in order of first appearance
  const groups: Group[] = [];
  if (group) {
    const by = new Map<string, Row[]>();
    for (const { row } of rows) {
      const c = row.cells[group];
      const g = !c ? '' : c.kind === 'links' ? c.items.map((i) => i.label).join(', ') : c.text;
      if (!by.has(g)) by.set(g, []);
      by.get(g)!.push(row);
    }
    for (const [labelText, list] of by) groups.push({ label: labelText || translate(docLang(), 'views.pageListNoValue'), rows: list });
  } else groups.push({ label: '', rows: rows.map((r) => r.row) });
  rows = [];

  return {
    dirs, columns, groups, view, problems, keys,
    empty: attrs.empty || translate(docLang(), 'views.pageListEmpty'),
    count: groups.reduce((n, g) => n + g.rows.length, 0),
  };
}

// ---------------------------------------------------------------------------------------------
// HTML

function cellHtml(c: Cell | undefined): string {
  if (!c) return '';
  if (c.kind === 'status') return c.text.split(/,\s*/).map(statusBadge).join(' ');
  if (c.kind === 'links') return c.items.map((i) => `<a href="${esc(i.href)}">${esc(i.label)}</a>`).join(', ');
  return esc(c.text);
}

/**
 * HTML of the list. Without blank lines, so that it passes the Markdown rendering as one HTML block
 * (where the links become page links, core/render.ts).
 */
export function pageListHtml(l: PageList): string {
  const problems = l.problems.map((p) => `<div class="pl-problem">${esc(p)}</div>`).join('');
  if (!l.count) return `<div class="pl">${problems}<p class="pl-empty">${esc(l.empty)}</p></div>`;
  const grouped = l.groups.length > 1 || !!l.groups[0]?.label;
  if (l.view === 'table') {
    // class of the name as written (documented for own CSS: .c-<column>) and of the canonical fixed column (built-in CSS)
    const cls = (c: Column) => { const f = columnKey(c.key); return `c-${esc(c.key)}${f !== c.key ? ` c-${esc(f)}` : ''}`; };
    const head = `<thead><tr>${l.columns.map((c) => `<th class="${cls(c)}">${esc(c.label)}</th>`).join('')}</tr></thead>`;
    const body = l.groups.map((g) => (grouped ? `<tr class="pl-group"><th colspan="${l.columns.length}">${esc(g.label)} <span class="pl-n">${g.rows.length}</span></th></tr>` : '')
      + g.rows.map((r) => `<tr>${l.columns.map((c) => `<td class="${cls(c)}">${cellHtml(r.cells[c.key])}</td>`).join('')}</tr>`).join('')).join('');
    return `<div class="pl">${problems}<table class="pl-table">${head}<tbody>${body}</tbody></table></div>`;
  }
  const extra = l.columns.filter((c) => { const f = columnKey(c.key); return f !== 'title' && f !== 'number' && f !== 'status'; });
  const status = l.columns.some((c) => c.key === 'status');
  const meta = (r: Row) => extra.map((c) => cellHtml(r.cells[c.key])).filter(Boolean).join(' · ');
  const item = (r: Row) => {
    const badge = status ? cellHtml(r.cells.status) : '';
    const m = meta(r);
    if (l.view === 'list') return `<li><a href="${esc(r.href)}">${esc(r.title)}</a>${badge ? ' ' + badge : ''}${m ? ` <span class="pl-meta">${m}</span>` : ''}</li>`;
    return `<div class="pl-card"><div class="pl-card-head"><a href="${esc(r.href)}">${esc(r.title)}</a>${badge}</div>${m ? `<div class="pl-meta">${m}</div>` : ''}</div>`;
  };
  const block = (rows: Row[]) => (l.view === 'list' ? `<ul class="pl-list">${rows.map(item).join('')}</ul>` : `<div class="pl-cards">${rows.map(item).join('')}</div>`);
  const heading = (g: Group) => `<div class="pl-group">${esc(g.label)} <span class="pl-n">${g.rows.length}</span></div>`;
  if (l.view === 'board') return `<div class="pl">${problems}<div class="pl-board">${l.groups.map((g) => `<div class="pl-column">${heading(g)}${block(g.rows)}</div>`).join('')}</div></div>`;
  return `<div class="pl">${problems}${l.groups.map((g) => (grouped ? heading(g) : '') + block(g.rows)).join('')}</div>`;
}

/** The page's own folder as a suggestion for `from` (editor). */
export function defaultFrom(file: string): string {
  return file === START_FILE ? '' : stem(file);
}

