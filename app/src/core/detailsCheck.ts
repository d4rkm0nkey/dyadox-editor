// Checks for collapsible sections (<details>, core/scan.ts readDetails) in `superdoc check`.
// SuperDoc always reads the content as Markdown. GitLab and GitHub only do so if a blank line follows the header
// (otherwise, according to CommonMark, the text still belongs to the HTML block). So that the file looks the same
// everywhere, this is reported, as is a missing </details> and a section without <summary>.
import { segment } from './scan';
import { t } from './i18n';

export interface DetailsIssue { line: number; column: number; severity: 'error' | 'warning'; code: string; message: string }

const lineOf = (text: string, pos: number) => text.slice(0, pos).split('\n').length;

export function detailsIssues(text: string): DetailsIssue[] {
  const out: DetailsIssue[] = [];
  for (const s of segment(text, () => false)) {
    if (s.kind !== 'html' || s.details?.role !== 'open') continue;
    const d = s.details.block;
    const line = lineOf(text, d.start);
    const column = text.slice(d.start).search(/\S/) + 1;
    if (d.closeStart < 0) {
      out.push({ line, column, severity: 'error', code: 'details-unclosed', message: t('core.detailsUnclosed') });
      continue;
    }
    if (d.summary === null) {
      out.push({ line, column, severity: 'warning', code: 'details-summary', message: t('core.detailsNoSummary') });
    } else if (!d.summary) {
      out.push({ line, column, severity: 'warning', code: 'details-summary', message: t('core.detailsEmptySummary') });
    }
    const body = text.slice(d.headEnd, d.closeStart);
    if (body.trim() && !/^[ \t]*\n/.test(body)) {
      out.push({ line: lineOf(text, d.headEnd), column: 1, severity: 'warning', code: 'details-blank-line',
        message: t('core.detailsBlankLine') });
    }
    if (!body.trim()) out.push({ line, column, severity: 'warning', code: 'details-empty', message: t('core.detailsEmpty') });
  }
  return out;
}
