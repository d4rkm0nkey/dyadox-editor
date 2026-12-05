// Slash menu in the page editor: "/" at the start of a line lists what one can insert (as in Notion).
//   /tab → table · /c4 → C4 diagram · /time → timeline · /h2 → heading 2 …
// Hooked in as an additional source of the autocompletion (diagramComplete.ts).
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import { allPlugins } from '../core/registry';
import { runCommand } from '../core/commands';
import { toggleLinePrefix, insertBlock, insertTable, insertRule, tableTemplate } from './mdCommands';
import { t, translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';

/** Deletes "/word" and then runs the action. */
function act(run: (view: EditorView) => void) {
  return (view: EditorView, _c: Completion, from: number, to: number) => {
    view.dispatch({ changes: { from: from - 1, to, insert: '' } });
    run(view);
  };
}

const prefix = (kind: Parameters<typeof toggleLinePrefix>[1]) => act((v) => toggleLinePrefix(v, kind));

function textItems(): Completion[] {
  // Inserted text follows the document language, labels the UI language
  const lang = docLang();
  const summary = translate(lang, 'editor.docDetailsSummary');
  const content = translate(lang, 'editor.docDetailsContent');
  const note = translate(lang, 'editor.docNote');
  return [
    { label: t('editor.slashH1'), detail: 'h1', apply: prefix('h1') },
    { label: t('editor.slashH2'), detail: 'h2', apply: prefix('h2') },
    { label: t('editor.slashH3'), detail: 'h3', apply: prefix('h3') },
    { label: t('editor.slashBullets'), detail: t('editor.slashBulletsDetail'), apply: prefix('ul') },
    { label: t('editor.slashNumbered'), detail: '1. 2. 3.', apply: prefix('ol') },
    { label: t('editor.slashTasks'), detail: '- [ ]', apply: prefix('task') },
    { label: t('editor.slashQuote'), detail: '>', apply: prefix('quote') },
    { label: t('editor.slashTable'), detail: tableTemplate(lang).split('\n')[0].slice(0, 20) + ' …', apply: act(insertTable) },
    { label: t('editor.slashCodeBlock'), detail: '```', apply: act((v) => insertBlock(v, '```\nCode\n```', 'Code')) },
    { label: t('editor.slashRule'), detail: '---', apply: act(insertRule) },
    { label: t('editor.slashDetails'), detail: '<details>', info: t('editor.slashDetailsInfo'),
      apply: act((v) => insertBlock(v, `<details>\n<summary>${summary}</summary>\n\n${content}\n\n</details>`, summary)) },
    { label: t('editor.slashCallout'), detail: `> **${note}**`, apply: act((v) => insertBlock(v, `> **${note}:** Text`, 'Text')) },
  ].map((c) => ({ ...c, type: 'text', section: t('editor.slashSectionText') }));
}

function diagramItems(): Completion[] {
  const out: Completion[] = allPlugins().map((d) => ({
    label: d.title,
    detail: `<${d.alias}>`,
    info: d.useWhen ?? d.description,
    type: 'class',
    section: t('editor.slashSectionViews'),
    apply: act((v) => insertBlock(v, d.template)),
  }));
  out.push({
    label: t('editor.slashVizFile'),
    detail: t('editor.slashVizFileDetail'),
    type: 'keyword',
    section: t('editor.slashSectionViews'),
    apply: act(() => { runCommand('md.diagram'); }),
  });
  return out;
}

export function slashSource(ctx: CompletionContext): CompletionResult | null {
  const line = ctx.state.doc.lineAt(ctx.pos);
  const before = line.text.slice(0, ctx.pos - line.from);
  // Only at the start of a line (indentation allowed) and if nothing follows
  const m = /^\s*\/([\wäöüßÄÖÜ -]*)$/.exec(before); // i18n-ok: letters typed by users
  if (!m || line.text.slice(before.length).trim()) return null;
  // No slash menu in code blocks and embedded components (there "/" can be content)
  const text = ctx.state.sliceDoc(0, line.from);
  const fences = (text.match(/^\s*(```|~~~)/gm) ?? []).length;
  if (fences % 2 === 1) return null;
  return {
    from: ctx.pos - m[1].length,
    options: [...textItems(), ...diagramItems()],
    validFor: /^[\wäöüßÄÖÜ -]*$/, // i18n-ok: letters typed by users
  };
}
