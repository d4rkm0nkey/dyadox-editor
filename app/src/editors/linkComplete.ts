// Link completion in the page editor (hooked in like slashMenu.ts / codeLangComplete.ts):
//   [Text](|          → pages, views and files, relative to the current page
//   [Text](page.md#|  → headings of the target (anchors like GitLab), "](#" → headings of this page
// So broken links are not created in the first place.
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { state, getCached } from '../core/store';
import { headingsOf, rawFor } from '../core/linkCheck';
import { resolveLink, ext, dirname, stem } from '../core/paths';

const RANK: Record<string, number> = { '.md': 3, '.viz': 2 };

export function linkSource(file: string) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    const m = /\]\(\s*<?([^)\s>#]*)(#[^)\s>]*)?$/.exec(before);
    if (!m || /^[a-z][a-z0-9+.-]*:/i.test(m[1])) return null;
    if (m[2] !== undefined) {
      const target = m[1] ? resolveLink(file, m[1]) : file;
      if (!target || ext(target) !== '.md') return null;
      const text = target === file ? ctx.state.doc.toString() : getCached(target);
      if (text === undefined) return null;
      const options: Completion[] = headingsOf(text).map((h, i) => ({
        label: h.slug, detail: `${'#'.repeat(h.level)} ${h.text}`, type: 'property', boost: -i / 1000,
      }));
      return { from: ctx.pos - m[2].length + 1, options, validFor: /^[^\s)#]*$/ };
    }
    const options: Completion[] = state.files
      .filter((f) => f.type === 'file' && f.path !== file && !f.path.endsWith('/layout.json'))
      .map((f) => ({
        label: rawFor(file, f.path),
        detail: stem(f.path) + (dirname(f.path) ? ` · ${dirname(f.path)}` : ''),
        type: ext(f.path) === '.md' ? 'text' : 'variable',
        boost: RANK[ext(f.path)] ?? 0,
      }));
    return { from: ctx.pos - m[1].length, options, validFor: /^[^\s)#]*$/ };
  };
}
