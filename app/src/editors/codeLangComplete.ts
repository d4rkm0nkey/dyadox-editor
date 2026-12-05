// Completion in the info string of a code block (page editor, hooked in like slashMenu.ts):
//   ```cs|        → languages from @codemirror/language-data (C#, SQL, Bash, YAML, Dockerfile …)
//   ```ts |       → options: title="…", {3-5}, lines, collapse, collapse=false
import { snippet, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { allLanguages } from '../core/codeHighlight';
import { findFences } from '../core/codeInfo';
import { t } from '../core/i18n';

/** Common languages first, with the short name GitLab understands too. */
const POPULAR = ['ts', 'js', 'csharp', 'sql', 'bash', 'yaml', 'json', 'python', 'java', 'go', 'dockerfile', 'html', 'css', 'diff', 'xml', 'powershell', 'kotlin', 'rust', 'php', 'markdown'];

let cache: Completion[] | null = null;
function languageOptions(): Completion[] {
  if (cache) return cache;
  const out: Completion[] = [];
  for (const d of allLanguages()) {
    const names = [...d.alias];
    const own = d.name.toLowerCase();
    if (!names.includes(own) && !/\s/.test(own)) names.push(own);
    const label = names.find((n) => POPULAR.includes(n)) ?? names.find((n) => /^[\w+#.-]+$/.test(n)) ?? own.replace(/\s+/g, '-');
    const rank = POPULAR.indexOf(label);
    out.push({
      label,
      detail: d.name,
      info: names.length > 1 ? t('editor.codeLangAlso', { names: names.filter((n) => n !== label).join(', ') }) : undefined,
      type: 'keyword',
      boost: rank >= 0 ? 50 - rank : 0,
    });
  }
  out.push({ label: 'diff ts', detail: t('editor.codeLangDiffTs'), type: 'keyword', boost: 1 });
  return (cache = out);
}

const OPTIONS: Completion[] = [
  { label: 'title', detail: t('editor.codeOptTitle'), type: 'property', apply: snippet('title="${Program.cs}"') },
  { label: '{…}', detail: t('editor.codeOptMarks'), type: 'property', apply: snippet('{${1-3}}') },
  { label: 'lines', detail: t('editor.codeOptLines'), type: 'property' },
  { label: 'lines=false', detail: t('editor.codeOptNoLines'), type: 'property' },
  { label: 'collapse', detail: t('editor.codeOptCollapse'), type: 'property' },
  { label: 'collapse=false', detail: t('editor.codeOptNoCollapse'), type: 'property' },
];

export function codeLangSource(ctx: CompletionContext): CompletionResult | null {
  const line = ctx.state.doc.lineAt(ctx.pos);
  const before = line.text.slice(0, ctx.pos - line.from);
  const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(before);
  if (!m) return null;
  // Only at the opening fence: if an open block precedes it, this line closes it
  const fences = findFences(ctx.state.sliceDoc(0, line.from));
  if (fences.length && fences[fences.length - 1].closeFrom < 0) return null;
  const info = m[2];
  const lang = /^([\w+#.-]*)$/.exec(info);
  if (lang) {
    if (!lang[1] && !ctx.explicit && !/[`~]$/.test(before)) return null;
    return { from: ctx.pos - lang[1].length, options: languageOptions(), validFor: /^[\w+#.-]*$/ };
  }
  const opt = /\s([\w=-]*)$/.exec(info);
  if (opt && !/"[^"]*$/.test(info)) {
    const present = new Set(info.split(/\s+/).map((w) => w.replace(/=.*/, '')));
    const options = OPTIONS.filter((o) => !present.has(o.label.replace(/=.*/, '')) && !(o.label === '{…}' && info.includes('{')));
    // "diff" as the first word: offer a second language
    if (/^diff\s+[\w+#.-]*$/.test(info)) return { from: ctx.pos - opt[1].length, options: [...languageOptions(), ...options], validFor: /^[\w+#.=-]*$/ };
    return { from: ctx.pos - opt[1].length, options, validFor: /^[\w=-]*$/ };
  }
  return null;
}
