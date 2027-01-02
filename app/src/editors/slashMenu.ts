// Slash menu in the page editor: "/" at the start of a line lists what one can insert (as in Notion).
//   /tab → table · /c4 → C4 diagram · /time → timeline · /h2 → heading 2 …
// Hooked in as an additional source of the autocompletion (diagramComplete.ts).
import type { Completion, CompletionContext, CompletionResult, CompletionSection } from '@codemirror/autocomplete';
import type { IconCompletion } from './diagramComplete';
import type { EditorView } from '@codemirror/view';
import { allPlugins } from '../core/registry';
import { OTHER, MERMAID, groupOf, groupLabel, comparePlugins } from '../ui/pluginGroups';
import { mermaidKinds } from '../core/mermaidKinds';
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

function textItems(section: CompletionSection): IconCompletion[] {
  // Inserted text follows the document language, labels the UI language
  const lang = docLang();
  const summary = translate(lang, 'editor.docDetailsSummary');
  const content = translate(lang, 'editor.docDetailsContent');
  const note = translate(lang, 'editor.docNote');
  return [
    { label: t('editor.slashH1'), icon: 'h1', detail: '#', apply: prefix('h1') },
    { label: t('editor.slashH2'), icon: 'h2', detail: '##', apply: prefix('h2') },
    { label: t('editor.slashH3'), icon: 'h3', detail: '###', apply: prefix('h3') },
    { label: t('editor.slashBullets'), icon: 'list', detail: '-', apply: prefix('ul') },
    { label: t('editor.slashNumbered'), icon: 'list-ordered', detail: '1. 2. 3.', apply: prefix('ol') },
    { label: t('editor.slashTasks'), icon: 'list-checks', detail: '- [ ]', apply: prefix('task') },
    { label: t('editor.slashQuote'), icon: 'quote', detail: '>', apply: prefix('quote') },
    { label: t('editor.slashTable'), icon: 'table', detail: tableTemplate(lang).split('\n')[0].slice(0, 20) + ' …', apply: act(insertTable) },
    { label: t('editor.slashCodeBlock'), icon: 'code', detail: '```', apply: act((v) => insertBlock(v, '```\nCode\n```', 'Code')) },
    { label: t('editor.slashRule'), icon: 'minus', detail: '---', apply: act(insertRule) },
    { label: t('editor.slashDetails'), icon: 'chevron-right', detail: '<details>', info: t('editor.slashDetailsInfo'),
      apply: act((v) => insertBlock(v, `<details>\n<summary>${summary}</summary>\n\n${content}\n\n</details>`, summary)) },
    { label: t('editor.slashCallout'), icon: 'info', detail: `> **${note}**`, apply: act((v) => insertBlock(v, `> **${note}:** Text`, 'Text')) },
  ].map((c) => ({ ...c, type: 'text', section }));
}

/** Diagram types by category as in the diagram picker; the label also carries the tag so that "/matrix" finds it. */
function diagramItems(sections: (name: string) => CompletionSection): IconCompletion[] {
  const out: IconCompletion[] = [...allPlugins()].sort(comparePlugins).map((d) => ({
    label: `${d.title} ${d.alias}`,
    displayLabel: d.title,
    detail: d.description,
    info: d.useWhen,
    icon: d.icon,
    type: 'class',
    section: sections(groupLabel(groupOf(d))),
    apply: act((v) => insertBlock(v, d.template)),
  }));
  out.push({
    label: t('editor.slashVizFile'),
    detail: t('editor.slashVizFileDetail'),
    icon: 'file-plus',
    type: 'keyword',
    section: sections(groupLabel(OTHER)),
    apply: act(() => { runCommand('md.diagram'); }),
  });
  for (const k of mermaidKinds()) {
    out.push({ label: `${k.title} mermaid`, displayLabel: k.title, detail: 'Mermaid', info: t('mermaid.useWhen'), icon: k.icon, type: 'class', section: sections(groupLabel(MERMAID)),
      apply: act((v) => insertBlock(v, k.template)) });
  }
  return out;
}

/** All entries in a fixed order: text blocks, then the categories; within a section the order given here. */
function slashItems(): IconCompletion[] {
  const ranked = new Map<string, CompletionSection>();
  const section = (name: string) => ranked.get(name) ?? ranked.set(name, { name, rank: ranked.size }).get(name)!;
  const items = [...textItems(section(t('editor.slashSectionText'))), ...diagramItems(section)];
  return items.map((c, i) => ({ ...c, sortText: String(i).padStart(3, '0') }));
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
    options: slashItems(),
    validFor: /^[\wäöüßÄÖÜ -]*$/, // i18n-ok: letters typed by users
  };
}
