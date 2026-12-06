// Output formats of `dyadox check` for pipelines (docs/22-ki-entwickler.md, section on what a pipeline can use):
//   gitlab  Code Quality report: findings appear in the MR diff at the line
//   sarif   SARIF 2.1.0: GitHub code scanning and many other tools
//   junit   JUnit XML: test overview in GitLab, Jenkins, Azure DevOps
// Paths in the report are relative to the Git root (`prefix`), because GitLab and GitHub expect them that way.
// The finding codes (`CheckIssue.code`, e.g. `broken-link`) are stable English IDs; the messages follow the UI language.
import { createHash } from 'node:crypto';
import { withSuggestion, type CheckIssue, type CheckResult } from './check';
import { t } from '../src/core/i18n/index';

export const FORMATS = ['text', 'json', 'gitlab', 'sarif', 'junit'] as const;
export type Format = (typeof FORMATS)[number];

const repoPath = (prefix: string, file: string) => (prefix ? `${prefix}/${file}` : file);
const fullMessage = withSuggestion;

/** GitLab Code Quality (https://docs.gitlab.com/ee/ci/testing/code_quality.html#code-quality-report-format). */
export function formatGitlab(r: CheckResult, prefix: string): string {
  const seen = new Map<string, number>();
  return JSON.stringify(r.issues.map((i) => {
    const path = repoPath(prefix, i.file);
    // Without the line number, so that a finding does not count as new when text moves; number identical findings
    const key = `${path}|${i.code}|${i.message}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return {
      description: fullMessage(i),
      check_name: `dyadox/${i.code}`,
      fingerprint: createHash('sha1').update(`${key}|${n}`).digest('hex'),
      severity: i.severity === 'error' ? 'major' : i.severity === 'info' ? 'info' : 'minor',
      location: { path, lines: { begin: i.line } },
    };
  }), null, 2) + '\n';
}

/** SARIF 2.1.0, one rule per kind of finding. */
export function formatSarif(r: CheckResult, prefix: string, version: string): string {
  const rules = [...new Set(r.issues.map((i) => i.code))].sort();
  return JSON.stringify({
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: { driver: { name: 'dyadox', version, rules: rules.map((id) => ({ id })) } },
      results: r.issues.map((i) => ({
        ruleId: i.code,
        level: i.severity === 'error' ? 'error' : i.severity === 'info' ? 'note' : 'warning',
        message: { text: fullMessage(i) },
        locations: [{ physicalLocation: { artifactLocation: { uri: repoPath(prefix, i.file) }, region: { startLine: i.line, startColumn: i.column } } }],
      })),
    }],
  }, null, 2) + '\n';
}

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);

/** JUnit: one test case per file with findings; errors are failures, warnings go to system-out. */
export function formatJunit(r: CheckResult, prefix: string): string {
  const byFile = new Map<string, CheckIssue[]>();
  for (const i of r.issues) byFile.set(i.file, [...(byFile.get(i.file) ?? []), i]);
  const failures = [...byFile.values()].filter((l) => l.some((i) => i.severity === 'error')).length;
  const cases = [...byFile].map(([file, list]) => {
    const errors = list.filter((i) => i.severity === 'error');
    const warnings = list.filter((i) => i.severity !== 'error');
    const line = (i: CheckIssue) => `${repoPath(prefix, i.file)}:${i.line}:${i.column} ${fullMessage(i)}`;
    return `    <testcase classname="dyadox.check" name="${xml(repoPath(prefix, file))}">`
      + (errors.length ? `\n      <failure message="${xml(t('cli.checkErrors', { n: errors.length }))}">${xml(errors.map(line).join('\n'))}</failure>` : '')
      + (warnings.length ? `\n      <system-out>${xml(warnings.map(line).join('\n'))}</system-out>` : '')
      + '\n    </testcase>';
  });
  // Without findings a green test case, so the overview shows that a check ran
  if (!cases.length) cases.push(`    <testcase classname="dyadox.check" name="${xml(t('cli.junitFiles', { n: r.files }))}"/>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>\n  <testsuite name="dyadox check" tests="${cases.length}" failures="${failures}">\n${cases.join('\n')}\n  </testsuite>\n</testsuites>\n`;
}
