// Checks for collapsible sections (<details>, core/scan.ts readDetails), for `dyadox check` and the marks while writing.
// Dyadox always reads the content as Markdown. GitLab and GitHub only do so if a blank line follows the header
// (otherwise, according to CommonMark, the text still belongs to the HTML block). So that the file looks the same
// everywhere, this is reported, as is a missing </details> and a section without <summary>.
import type { Problem } from './problems';
import { segment } from './scan';
import { t } from './i18n';

export function detailsProblems(text: string): Problem[] {
  const out: Problem[] = [];
  for (const s of segment(text, () => false)) {
    if (s.kind !== 'html' || s.details?.role !== 'open') continue;
    const d = s.details.block;
    const tag = d.start + text.slice(d.start).search(/\S/), head = { from: tag, to: tag + '<details'.length };
    if (d.closeStart < 0) {
      out.push({ ...head, severity: 'error', code: 'details-unclosed', message: t('core.detailsUnclosed') });
      continue;
    }
    if (d.summary === null) {
      out.push({ ...head, severity: 'warning', code: 'details-summary', message: t('core.detailsNoSummary') });
    } else if (!d.summary) {
      out.push({ ...head, severity: 'warning', code: 'details-summary', message: t('core.detailsEmptySummary') });
    }
    const body = text.slice(d.headEnd, d.closeStart);
    if (body.trim() && !/^[ \t]*\n/.test(body)) {
      const nl = text.indexOf('\n', d.headEnd);
      out.push({ from: d.headEnd, to: nl < 0 ? text.length : nl, severity: 'warning', code: 'details-blank-line', message: t('core.detailsBlankLine') });
    }
    if (!body.trim()) out.push({ ...head, severity: 'warning', code: 'details-empty', message: t('core.detailsEmpty') });
  }
  return out;
}
