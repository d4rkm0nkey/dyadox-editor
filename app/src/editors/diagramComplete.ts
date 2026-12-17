// Autocompletion for Dyadox components in all code editors:
// - after "<": components (tag or complete example)
// - in the opening tag: attributes and allowed values
// - in graph diagrams: existing element names, arrows, tags in [...], <part for="…">
import { autocompletion, snippet, type Completion, type CompletionContext, type CompletionResult, type CompletionSource } from '@codemirror/autocomplete';
import { EditorState, type Extension } from '@codemirror/state';
import { allPlugins, pluginFor, type PluginDef } from '../core/registry';
import { readElement } from '../core/scan';
import { graphPlugins } from '../plugins';
import { parseGraph, isTeam } from '../plugins/graph/model';
import { kindTag, kindOf } from '../plugins/graph/spec';
import { docLang } from '../core/i18n/docLang';
import { spellKeyword } from '../core/i18n/keywords';
import { t } from '../core/i18n';
import { iconEl } from '../ui/iconDom';

/** Component whose content contains the position (innermost). */
function enclosingPlugin(text: string, pos: number): { def: PluginDef; innerStart: number; innerEnd: number } | null {
  const names = allPlugins().flatMap((d) => [d.alias, d.name]).map((n) => n.replace(/[-]/g, '\\-')).join('|');
  const re = new RegExp(`<(${names})(?=[\\s>/])`, 'g');
  let best: { def: PluginDef; innerStart: number; innerEnd: number } | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && m.index < pos) {
    const el = readElement(text, m.index);
    if (!el || el.innerStart > pos || el.innerEnd < pos) continue;
    const def = pluginFor(el.name);
    if (def && (!best || el.innerStart > best.innerStart)) best = { def, innerStart: el.innerStart, innerEnd: el.innerEnd };
  }
  return best;
}

function tagCompletions(): Completion[] {
  const out: Completion[] = [];
  for (const d of allPlugins()) {
    out.push({
      label: d.alias,
      detail: d.title,
      info: d.description,
      type: 'class',
      boost: 2,
      apply: snippet(`${d.alias}>\n  \${}\n</${d.alias}>`),
    });
    out.push({
      label: t('editor.tagExample', { name: d.alias }),
      detail: t('editor.tagInsertComplete'),
      info: `${d.description}\n\n${d.template}`,
      type: 'text',
      apply: (view, _c, from, to) => {
        // the "<" before it belongs to the example
        view.dispatch({ changes: { from: from - 1, to, insert: d.template } });
      },
    });
  }
  return out;
}

function attrCompletions(def: PluginDef, present: Set<string>): Completion[] {
  const specs = { ...(def.attributes ?? {}), id: { label: t('editor.attrId'), type: 'text' as const } };
  return Object.entries(specs)
    .filter(([n]) => !present.has(n))
    .map(([n, s]) => ({ label: n, detail: s.label, info: 'help' in s ? (s as { help?: string }).help : undefined, type: 'property', apply: snippet(`${n}="\${}"`) }));
}

function source(fixed?: () => PluginDef | undefined) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const { state, pos } = ctx;
    const line = state.doc.lineAt(pos);
    const before = line.text.slice(0, pos - line.from);

    // 1) Attribute value: <kpi status="ge|
    const av = /<([\w-]+)\b[^<>]*\s([\w-]+)="([^"]*)$/.exec(before);
    if (av) {
      const def = pluginFor(av[1]);
      if (av[1] === 'part' && av[2] === 'for') return nodeNames(state, pos, av[3], fixed);
      const spec = def?.attributes?.[av[2]];
      if (spec?.values) return { from: pos - av[3].length, options: spec.values.map((v) => ({ label: v, type: 'enum' })), validFor: /^[\w-]*$/ };
      return null;
    }
    // 2) Attribute name: <kpi lab|
    const an = /<([\w-]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s+([\w-]*)$/.exec(before);
    if (an) {
      const def = pluginFor(an[1]);
      if (!def) return null;
      const present = new Set([...an[2].matchAll(/([\w-]+)=/g)].map((x) => x[1]));
      return { from: pos - an[3].length, options: attrCompletions(def, present), validFor: /^[\w-]*$/ };
    }
    // 3) Tag name: <c4|
    const tn = /<([\w-]*)$/.exec(before);
    if (tn) {
      const opts = tagCompletions();
      const encl = fixed?.() ?? enclosingPlugin(state.doc.toString(), pos)?.def;
      if (encl && graphPlugins.has(encl.name)) opts.unshift({ label: 'part', detail: t('editor.partDetail'), type: 'keyword', boost: 5, apply: snippet('part for="${}">\n  \n</part>') });
      return { from: pos - tn[1].length, options: opts, validFor: /^[\w-]*$/ };
    }

    // 4) Inside the content of a graph diagram
    const encl = fixed ? (fixed() ? { def: fixed()!, innerStart: 0, innerEnd: state.doc.length } : null) : enclosingPlugin(state.doc.toString(), pos);
    if (!encl || !graphPlugins.has(encl.def.name)) return null;
    const g = graphPlugins.get(encl.def.name)!;
    const raw = state.sliceDoc(encl.innerStart, encl.innerEnd);
    const model = parseGraph(raw, g.dialect);
    const names = [...model.nodes.keys(), ...model.groups.keys()];
    const nameOpts = (exclude = '') => names.filter((n) => n !== exclude && !(before.endsWith(n) && /\S$/.test(before))).map((n) => ({ label: n, type: 'variable', detail: model.groups.has(n) ? t('editor.graphGroup') : n.startsWith('$') ? t('editor.quoted', { text: model.nodes.get(n)?.label ?? 'undefined' }) : t('editor.graphElement') }));

    // Tags: Name [ext|
    const tg = /\[([^\]]*?)(@?[\wäöüß-]*)$/.exec(before); // i18n-ok: letters typed by users
    if (tg) {
      // kinds of the type in the form of the document language ([extern] in German documents); `external` for types without such a kind
      const lang = docLang();
      const own = g.tagOptions.map((o) => ({ tag: kindTag(g.spec, o.tag, lang), label: o.label }));
      const common = kindOf(g.spec, 'external') ? [] : [{ tag: spellKeyword('sequenceKind', 'external', lang), label: t('editor.tagExternal') }];
      const teams = new Set([...model.teams.keys(), ...[...model.nodes.values(), ...model.groups.values()].flatMap((x) => x.tags.filter(isTeam))]);
      const tags = [...own, ...common, ...[...teams].map((tag) => ({ tag, label: t('editor.teamTag') }))];
      return { from: pos - tg[2].length, options: tags.map((o) => ({ label: o.tag, detail: o.label, type: 'keyword' })), validFor: /^@?[\wäöüß-]*$/ }; // i18n-ok: letters typed by users
    }
    const arrows = [...g.dialect.arrows].sort((a, b) => b.length - a.length).map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    // Target after an arrow: A -> Be|
    const tgt = new RegExp(`(?:${arrows})\\s+([^:\\[]*)$`).exec(before);
    if (tgt) return { from: pos - tgt[1].length, options: nameOpts(), validFor: /^[^:\[]*$/ };
    if (before.includes(':')) return null; // description/label: free text
    // After a complete name + space: offer arrows
    const head = /^(\s*)(.*?)(\s+)$/.exec(before);
    if (head && names.includes(head[2])) {
      return {
        from: pos,
        options: g.arrowOptions.map((a, i) => ({ label: a.arrow, detail: a.label, type: 'keyword', boost: -i, apply: `${a.arrow} ` })),
      };
    }
    // Line start: element names
    const start = /^(\s*)(.*)$/.exec(before)!;
    if (!ctx.explicit && !start[2]) return null;
    return { from: pos - start[2].length, options: nameOpts(), validFor: /^[^:\[]*$/ };
  };
}

function nodeNames(state: EditorState, pos: number, typed: string, fixed?: () => PluginDef | undefined): CompletionResult | null {
  const encl = fixed ? (fixed() ? { def: fixed()!, innerStart: 0, innerEnd: state.doc.length } : null) : enclosingPlugin(state.doc.toString(), pos);
  if (!encl || !graphPlugins.has(encl.def.name)) return null;
  const g = graphPlugins.get(encl.def.name)!;
  const model = parseGraph(state.sliceDoc(encl.innerStart, encl.innerEnd), g.dialect);
  return { from: pos - typed.length, options: [...model.nodes.keys()].map((n) => ({ label: n, type: 'variable' })), validFor: /^[^"]*$/ };
}

/** A completion with an icon (slash menu) is shown like a row of the command palette: icon tile, name, description below. */
export type IconCompletion = Completion & { icon?: string };

const iconRows = {
  addToOptions: [{ position: 20, render: (c: IconCompletion) => (c.icon ? iconEl(c.icon, 18) : null) }],
  optionClass: (c: IconCompletion) => (c.icon ? 'sd-icon-option' : ''),
};

/**
 * Autocompletion as an extension. `fixed` returns the plugin if the whole text is the
 * content of a component (source area in the diagram editor). `withHtml` keeps the
 * language's HTML suggestions (HTML editor).
 */
export function diagramCompletion(fixed?: () => PluginDef | undefined, opts: { withHtml?: boolean; extra?: CompletionSource[] } = {}): Extension {
  // The source must stay the same function, otherwise CodeMirror restarts the query endlessly
  const src = source(fixed);
  if (!opts.withHtml) return autocompletion({ activateOnTyping: true, icons: false, ...iconRows, override: [src, ...(opts.extra ?? [])] });
  const data = [{ autocomplete: src }];
  return [
    autocompletion({ activateOnTyping: true, icons: false }),
    EditorState.languageData.of(() => data),
  ];
}
