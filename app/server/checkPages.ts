// Checks around front matter, page templates and <page-list> for `dyadox check`.
//
//   supersedes-status     page is superseded, its status does not say so (warning, `--fix` sets it)
//   number-duplicate      two pages with the same number in a folder with a numbered template (error)
//   template-placeholder  a template placeholder like {{title}} outside templates/ (error)
//   template-without-key  page in templates/ without `template:` in the front matter (warning)
//   frontmatter-yaml      front matter is not readable YAML (warning)
//   page-width            `width:` is not readable, wide or full (warning)
//   page-list-from        <page-list from="…"> points to a folder that does not exist (error)
//   page-list-column      column that none of the pages has (warning, with suggestion)
import { readFrontmatter, asText, frontmatterRange, setFrontmatterValue } from '../src/core/frontmatter';
import { pageWidth } from '../src/core/properties';
import { readTemplates, isTemplateFile, leadingNumber, leftoverPlaceholders } from '../src/core/templates';
import { buildBacklinks, supersededBy } from '../src/core/backlinkIndex';
import { isClosedStatus, supersededWord } from '../src/core/status';
import { buildPageList, FIXED_COLUMNS } from '../src/plugins/pageList/model';
import { findElements, attr } from '../src/core/scan';
import { findFences } from '../src/core/codeInfo';
import { maskCode } from '../src/core/usages';
import { frontmatterProblems } from '../src/core/problems';
import { lineCol, editDistance } from '../src/core/linkCheck';
import { dirname, ext } from '../src/core/paths';
import type { CheckIssue } from './check';
import { t } from '../src/core/i18n/index';

const at = (text: string, pos: number) => lineCol(text, pos);

/** Line of `key:` in the front matter (1 if there is none). */
function keyLine(text: string, key: string): number {
  const r = frontmatterRange(text);
  if (!r) return 1;
  const i = text.slice(0, r.to).search(new RegExp(`^${key}\\s*:`, 'm'));
  return i < 0 ? 1 : at(text, i).line;
}

/** Pages whose status should be set to "superseded": path → new text. */
export function supersedesFixes(texts: Map<string, string>): Map<string, string> {
  const index = buildBacklinks(texts);
  const out = new Map<string, string>();
  for (const [file, text] of texts) {
    if (ext(file) !== '.md' || isTemplateFile(file)) continue;
    if (!supersededBy(index, file).length) continue;
    const st = asText(readFrontmatter(text).data.status);
    if (isClosedStatus(st)) continue;
    out.set(file, setFrontmatterValue(text, 'status', supersededWord(st)));
  }
  return out;
}

/** New file name with another number, same digits as before: 0003-x.md → 0007-x.md */
function renumbered(p: string, n: number): string {
  return p.replace(/(^|\/)(\d+)(?=[^/]*$)/, (_all, pre: string, old: string) => pre + String(n).padStart(old.length, '0'));
}

export function checkPages(paths: string[], texts: Map<string, string>, only?: string[]): CheckIssue[] {
  const issues: CheckIssue[] = [];
  const report = (f: string) => !only || only.includes(f);
  const pages = [...texts].filter(([p]) => ext(p) === '.md');
  // Folders: all ancestors of paths and entries without an extension (also empty folders)
  const dirs = new Set<string>(paths.filter((p) => ext(p) === ''));
  for (const p of paths) for (let d = dirname(p); d; d = dirname(d)) dirs.add(d);
  const index = buildBacklinks(texts);

  for (const [file, text] of pages) {
    if (!report(file)) continue;
    const fm = readFrontmatter(text);
    for (const p of frontmatterProblems(text)) issues.push({ file, ...at(text, p.from), severity: p.severity, code: p.code, message: p.message });
    if (fm.data.width !== undefined && !pageWidth(fm.data)) {
      issues.push({ file, line: keyLine(text, 'width'), column: 1, severity: 'warning', code: 'page-width', message: t('cli.pageWidthUnknown', { value: asText(fm.data.width) }) });
    }

    if (isTemplateFile(file)) {
      if (fm.data.template === undefined) {
        issues.push({ file, line: 1, column: 1, severity: 'warning', code: 'template-without-key', message: t('cli.templateWithoutKey') });
      }
      continue;
    }

    // Superseded, but the status does not say so
    const by = supersededBy(index, file);
    const status = asText(fm.data.status);
    if (by.length && !isClosedStatus(status)) {
      const word = supersededWord(status);
      issues.push({ file, line: keyLine(text, 'status'), column: 1, severity: 'warning', code: 'supersedes-status',
        message: status
          ? t('cli.supersedesStatus', { pages: by.map((b) => b.from).join(', '), status })
          : t('cli.supersedesNoStatus', { pages: by.map((b) => b.from).join(', ') }),
        suggestion: `status: ${word}` });
    }

    // Leftover placeholders from a template
    const fences = findFences(text);
    for (const p of leftoverPlaceholders(text)) {
      if (fences.some((f) => p.index >= f.from && p.index <= f.to)) continue;
      const lineStart = text.lastIndexOf('\n', p.index - 1) + 1;
      if (((text.slice(lineStart, p.index).match(/`/g) ?? []).length % 2) === 1) continue;
      const { line, column } = at(text, p.index);
      issues.push({ file, line, column, severity: 'error', code: 'template-placeholder', message: t('cli.templatePlaceholder', { placeholder: p.text }) });
    }

    // <page-list>: folders and columns
    // Mask code blocks and inline code: `<page-list>` in text is not a list
    for (const el of findElements(maskCode(text), (n) => n === 'page-list' || n === 'sd-page-list')) {
      const attrs: Record<string, string> = {};
      for (const a of el.attrs) attrs[a.name] = a.value;
      const list = buildPageList({ file, attrs, pages: pages.map(([path, t]) => ({ path, text: t })), dirExists: (d) => dirs.has(d) });
      const { line, column } = at(text, el.outerStart);
      for (const p of list.problems) issues.push({ file, line, column, severity: 'error', code: 'page-list-from', message: p });
      const cols = (attr(el.attrs, 'columns') ?? '').split(',').map((c) => c.split(':')[0].trim()).filter(Boolean);
      const known = new Set<string>([...FIXED_COLUMNS, ...list.keys, 'status', 'date']);
      for (const c of cols) {
        if (known.has(c) || !list.count) continue;
        const near = [...known].map((k) => ({ k, d: editDistance(c, k) })).filter((x) => x.d <= 2).sort((a, b) => a.d - b.d)[0];
        issues.push({ file, line, column, severity: 'warning', code: 'page-list-column', message: t('cli.pageListColumn', { column: c, n: list.count }), suggestion: near?.k });
      }
    }
  }

  // Duplicate numbers in folders with a numbered template
  const templates = readTemplates(texts);
  const numberedDirs = new Set(templates.filter((t) => t.numbered).map((t) => t.folder));
  for (const dir of numberedDirs) {
    const byNumber = new Map<number, string[]>();
    for (const [p] of pages) {
      if (dirname(p) !== dir) continue;
      const n = leadingNumber(p);
      if (n === null) continue;
      byNumber.set(n, [...(byNumber.get(n) ?? []), p]);
    }
    const max = Math.max(0, ...byNumber.keys());
    let next = max + 1;
    for (const [n, list] of byNumber) {
      if (list.length < 2) continue;
      for (const p of list.sort().slice(1)) {
        if (!report(p)) continue;
        issues.push({ file: p, line: 1, column: 1, severity: 'error', code: 'number-duplicate',
          message: dir
            ? t('cli.numberDuplicate', { number: n, folder: dir, pages: list.join(', ') })
            : t('cli.numberDuplicateRoot', { number: n, pages: list.join(', ') }),
          suggestion: renumbered(p, next++) });
      }
    }
  }

  // A template whose target folder is missing is no error: it is created with the first page.
  return issues;
}
