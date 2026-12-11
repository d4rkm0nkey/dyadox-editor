// ESLint over the whole app (rules: eslint.config.js), so npm test reports its findings too. Alone: npm run lint.
import assert from 'node:assert/strict';
import { ESLint } from 'eslint';

const eslint = new ESLint();
const results = await eslint.lintFiles(['.']);
const problems = results.flatMap((r) => r.messages.map((m) => `${r.filePath.replace(process.cwd() + '/', '')}:${m.line}:${m.column}  ${m.message}  (${m.ruleId ?? 'eslint'})`));
assert.deepEqual(problems, [], `ESLint found problems:\n  ${problems.join('\n  ')}`);
console.log('lint: ok');
