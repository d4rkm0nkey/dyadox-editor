// ```mermaid blocks in `dyadox check`: can Mermaid read them? Asks Mermaid itself, the version that also draws them in
// the app. A warning, no error: GitHub and GitLab run versions of their own, which may read a block this one does not.
import { runCheck, sortIssues, type CheckIssue, type CheckResult } from './check';
import { mermaidType } from '../src/core/mermaidBlocks';
import { mermaidProblem } from '../src/core/problems';
import { lineCol } from '../src/core/linkCheck';
import { t } from '../src/core/i18n/index';

export interface MermaidSource { file: string; line: number; indent: number; code: string }

/** runCheck plus the Mermaid blocks (for which a library has to be loaded, hence async). */
export async function checkDocs(...args: Parameters<typeof runCheck>): Promise<CheckResult> {
  const result = runCheck(...args);
  if (!result.mermaid?.length) return result;
  return { ...result, issues: sortIssues([...result.issues, ...await mermaidIssues(result.mermaid)]) };
}

async function mermaidIssues(blocks: MermaidSource[]): Promise<CheckIssue[]> {
  const { parse } = await import('./mermaid.mjs');
  const out: CheckIssue[] = [];
  for (const b of blocks) {
    const issue = (line: number, column: number, message: string) => out.push({ file: b.file, line: b.line + line, column, severity: 'warning', code: 'mermaid', message });
    if (!mermaidType(b.code)) { issue(0, 1, t('content.mermaidEmpty')); continue; }
    try {
      await parse(b.code);
    } catch (e) {
      const p = mermaidProblem(e, b.code);
      const { line, column } = lineCol(b.code, p.at ?? p.from);
      issue(line, b.indent + column, p.message);
    }
  }
  return out;
}
