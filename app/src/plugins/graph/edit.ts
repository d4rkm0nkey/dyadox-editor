// Serializer of the graph base: changes to the model as minimal text changes.
// Every function gets the current raw text and returns the new raw text.
// Kinds keep the form the diagram already uses ([extern] stays [extern]); see spell().
import { parseGraph, declHead, isRef, splitLink, splitTags, variantSections, DEF_RE, type Dialect, type GraphModel, type GNode, type GEdge } from './model';
import { findParts } from '../../core/scan';

function lineStarts(raw: string): number[] {
  const s = [0];
  for (let i = 0; i < raw.length; i++) if (raw[i] === '\n') s.push(i + 1);
  return s;
}

function replaceLine(raw: string, line: number, text: string | null): string {
  const ls = lineStarts(raw);
  const s = ls[line];
  const e = line + 1 < ls.length ? ls[line + 1] : raw.length;
  const hasNl = line + 1 < ls.length;
  if (text === null) return raw.slice(0, s) + raw.slice(e);
  return raw.slice(0, s) + text + (hasNl ? '\n' : '') + raw.slice(e);
}

function insertLineAfter(raw: string, line: number, text: string): string {
  const ls = lineStarts(raw);
  if (line < 0) return text + '\n' + raw;
  const e = line + 1 < ls.length ? ls[line + 1] : raw.length;
  const needNl = e === raw.length && !raw.endsWith('\n');
  return raw.slice(0, e) + (needNl ? '\n' : '') + text + '\n' + raw.slice(e);
}

/** Indentation new top-level lines get (like the first content line). */
function baseIndent(model: GraphModel): string {
  for (const l of model.lines) if (l.trim() && !l.trim().startsWith('<')) return /^\s*/.exec(l)![0];
  return '  ';
}

function indentOfLine(model: GraphModel, line: number) {
  return /^\s*/.exec(model.lines[line])![0];
}

function tagsText(tags: string[]) {
  return tags.length ? ` [${tags.join(', ')}]` : '';
}

/**
 * Tags to write for `n`: a kind in the form the element already uses, else the form used elsewhere in the
 * diagram, else the dialect's form for new kinds (document language). Other tags as they are.
 */
function spell(m: GraphModel, d: Dialect, n: Pick<GNode, 'tagForms'>, tags: string[]): string[] {
  return tags.map((tag) => n.tagForms?.[tag] ?? m.tagForms?.get(tag)
    ?? (d.tagAliases?.[tag.toLowerCase()] === tag ? d.spellTag?.(tag) : undefined) ?? tag);
}

/** Last line that still belongs to the shorthand (before the <part> blocks). */
function lastContentLine(model: GraphModel, raw: string): number {
  const firstPart = model.parts[0]?.tag.outerStart ?? raw.length;
  const before = raw.slice(0, firstPart).split('\n');
  // new lines belong to the base, before the first variant
  const end = Math.min(before.length, variantSections(model.lines)[0]?.end ?? Infinity);
  for (let i = end - 1; i >= 0; i--) if (before[i].trim()) return i;
  return -1;
}

/** Last line of a group block. */
function lastLineOfGroup(model: GraphModel, groupId: string): number {
  const g = model.groups.get(groupId)!;
  let last = g.line;
  for (let j = g.line + 1; j < model.lines.length; j++) {
    const l = model.lines[j];
    if (!l.trim()) continue;
    if (/^\s*/.exec(l)![0].length <= g.indent) break;
    last = j;
  }
  return last;
}

function declText(indent: string, head: string, tags: string[], desc: string) {
  return `${indent}${head}${tagsText(tags)}${desc ? `: ${desc}` : ''}`;
}

/** `link`: target as written in "[Name](target)", '' takes the link away. */
export function setNode(raw: string, d: Dialect, id: string, change: { desc?: string; tags?: string[]; link?: string }): string {
  const m = parseGraph(raw, d);
  const old = m.nodes.get(id);
  if (!old) return raw;
  const n = change.link === undefined ? old : { ...old, link: change.link || undefined };
  const tags = spell(m, d, n, change.tags ?? n.tags);
  const desc = change.desc ?? n.desc;
  if (n.declLine !== undefined) {
    const ind = indentOfLine(m, n.declLine);
    if (n.members.length) return replaceLine(raw, n.declLine, `${ind}${declHead(n)}${tagsText(tags)}:`);
    return replaceLine(raw, n.declLine, declText(ind, declHead(n), tags, desc));
  }
  // remove tags attached at connections, so that only the declaration counts
  let out = raw;
  if (change.tags || change.link !== undefined) out = stripInlineNodeTags(out, d, id);
  const m2 = parseGraph(out, d);
  if (!desc && !tags.length && !n.link) return out;
  return addDeclLine(out, m2, id, n.group, declText('', declHead(n), tags, desc));
}

/** Tags and link of a group; everything else in its line stays. */
export function setGroup(raw: string, d: Dialect, id: string, change: { tags?: string[]; link?: string }): string {
  const m = parseGraph(raw, d);
  const g = m.groups.get(id);
  if (!g) return raw;
  const name = splitTags(m.lines[g.line].trim().replace(/\s*:$/, '')).text;
  const def = DEF_RE.exec(name), { text } = splitLink(def ? def[2] : name);
  const link = change.link ?? g.link;
  const tags = change.tags ? spell(m, d, {}, change.tags) : spell(m, d, {}, g.tags);
  return replaceLine(raw, g.line, `${indentOfLine(m, g.line)}${def ? `${def[1]} = ` : ''}${link ? `[${text}](${link})` : text}${tagsText(tags)}:`);
}

/** Page of a team ("@Shop") for the whole diagram: changes, adds or (link '') removes the line "[@Shop](page)". */
export function setTeamPage(raw: string, d: Dialect, team: string, link: string): string {
  const m = parseGraph(raw, d);
  const old = m.teams.get(team);
  if (old) return replaceLine(raw, old.line, link ? `${indentOfLine(m, old.line)}[${team}](${link})` : null);
  return link ? insertLineAfter(raw, lastContentLine(m, raw), `${baseIndent(m)}[${team}](${link})`) : raw;
}

function stripInlineNodeTags(raw: string, d: Dialect, id: string): string {
  const m = parseGraph(raw, d);
  let out = raw;
  for (const e of [...m.edges].reverse()) {
    if ((e.from !== id && e.to !== id) || e.implied) continue;
    out = replaceLine(out, e.line, edgeText(indentOfLine(m, e.line), e.from === id ? id : e.fromText, withEnds(e, e.arrow), e.to === id ? id : e.toText, e.label, e.tags));
  }
  return out;
}

function addDeclLine(raw: string, m: GraphModel, id: string, group: string | undefined, text: string): string {
  if (group && m.groups.has(group)) {
    const g = m.groups.get(group)!;
    const last = lastLineOfGroup(m, group);
    const ind = ' '.repeat(g.indent + 2);
    return insertLineAfter(raw, last, ind + text.trimStart());
  }
  // before the first top-level connection, otherwise at the end
  const firstEdge = m.edges[0];
  const ind = baseIndent(m);
  if (firstEdge && !m.nodes.get(firstEdge.from)?.group) return insertLineAfter(raw, firstEdge.line - 1, ind + text.trimStart());
  void id;
  return insertLineAfter(raw, lastContentLine(m, raw), ind + text.trimStart());
}

/**
 * Moves an element into another group (swimlane): creates the declaration with its entries there.
 * group = '' or undefined → top level. Connections stay where they are.
 */
export function moveToGroup(raw: string, d: Dialect, id: string, group: string | undefined): string {
  const m = parseGraph(raw, d);
  const n = m.nodes.get(id);
  if (!n || (n.group ?? '') === (group ?? '') || (group && !m.groups.has(group))) return raw;
  let out = raw;
  if (n.declLine !== undefined) {
    for (const l of [n.declLine, ...n.memberLines].sort((a, b) => b - a)) out = replaceLine(out, l, null);
  }
  const tags = spell(m, d, n, n.tags);
  const head = n.members.length ? `${declHead(n)}${tagsText(tags)}:` : declText('', declHead(n), tags, n.desc);
  const m2 = parseGraph(out, d);
  if (!n.members.length) return addDeclLine(out, m2, id, group || undefined, head);
  // with entries: head + indented entries as one block
  const marker = '\u0000decl';
  out = addDeclLine(out, m2, id, group || undefined, marker);
  return out.replace(new RegExp(`^([ \\t]*)${marker}$`, 'm'), (_, ind: string) => [ind + head, ...n.members.map((x) => `${ind}  ${x}`)].join('\n'));
}

export function addNode(raw: string, d: Dialect, id: string, group?: string): string {
  const m = parseGraph(raw, d);
  if (m.nodes.has(id) || m.groups.has(id)) return raw;
  return addDeclLine(raw, m, id, group, id);
}

/** Changes the displayed name of an element with a key; key and references stay. */
export function setLabel(raw: string, d: Dialect, id: string, label: string): string {
  const m = parseGraph(raw, d);
  const n = m.nodes.get(id);
  if (!n || !label.trim()) return raw;
  const next = { ...n, label: label.trim() };
  const tags = spell(m, d, n, n.tags);
  if (n.declLine === undefined) return addDeclLine(raw, m, id, n.group, declText('', declHead(next), tags, n.desc));
  const ind = indentOfLine(m, n.declLine);
  if (n.members.length) return replaceLine(raw, n.declLine, `${ind}${declHead(next)}${tagsText(tags)}:`);
  return replaceLine(raw, n.declLine, declText(ind, declHead(next), tags, n.desc));
}

/** Free key from a name, e.g. "Customer" → $customer, $customer2 … */
export function uniqueRef(m: Pick<GraphModel, 'nodes'>, label: string): string {
  const base = label.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u00df/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^(?=\d)/, 'n') || 'element';
  for (let i = 1; ; i++) {
    const id = '$' + base + (i === 1 ? '' : i);
    if (!m.nodes.has(id)) return id;
  }
}

/** Declaration of `n` under the key `id`, with its entries. */
function declLines(m: GraphModel, d: Dialect, n: GNode, id: string): string[] {
  const head = declHead({ ...n, id }), tags = spell(m, d, n, n.tags);
  if (!n.members.length) return [declText('', head, tags, n.desc)];
  return [`${head}${tagsText(tags)}:`, ...n.members.map((x) => `  ${x}`)];
}

/** Shorthand of the elements `ids` and the connections between them (for the clipboard). */
export function copyLines(raw: string, d: Dialect, ids: string[]): string {
  const m = parseGraph(raw, d);
  const sel = new Set(ids.filter((id) => m.nodes.has(id)));
  return [...[...sel].flatMap((id) => declLines(m, d, m.nodes.get(id)!, id)),
    ...m.edges.filter((e) => sel.has(e.from) && sel.has(e.to)).map((e) => edgeText('', e.from, withEnds(e, e.arrow), e.to, e.label, e.tags))].join('\n');
}

/**
 * Adds shorthand lines (e.g. from copyLines) at the end or into `group`. An element whose name is taken becomes a copy
 * with the same name and a free key, its connections follow. `ids`: key in `text` → key in the diagram.
 */
export function pasteLines(raw: string, d: Dialect, text: string, group?: string): { raw: string; ids: Map<string, string> } {
  const m = parseGraph(raw, d), src = parseGraph(text, d);
  const ids = new Map<string, string>();
  const nodes = new Map(m.nodes);
  const lines: string[] = [];
  for (const n of src.nodes.values()) {
    const id = nodes.has(n.id) || m.groups.has(n.id) ? uniqueRef({ nodes }, n.label) : n.id;
    ids.set(n.id, id);
    nodes.set(id, n);
    lines.push(...declLines(m, d, n, id));
  }
  if (!ids.size) return { raw, ids };
  for (const e of src.edges) lines.push(edgeText('', ids.get(e.from)!, withEnds(e, e.arrow), ids.get(e.to)!, e.label, e.tags));
  const g = group ? m.groups.get(group) : undefined;
  const ind = g ? ' '.repeat(g.indent + 2) : baseIndent(m);
  return { raw: insertLineAfter(raw, g ? lastLineOfGroup(m, g.id) : lastContentLine(m, raw), lines.map((l) => ind + l).join('\n')), ids };
}

export function renameNode(raw: string, d: Dialect, oldId: string, newId: string): string {
  if (!newId || oldId === newId) return raw;
  if (isRef(oldId)) return setLabel(raw, d, oldId, newId);
  const m = parseGraph(raw, d);
  let out = raw;
  const esc = oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "Old", "Old [tag]" and the link form "[Old](target)"
  const rename = (s: string) => (s === oldId ? newId : s.replace(new RegExp(`^${esc}(?=\\s*\\[)`), newId).replace(new RegExp(`^\\[${esc}\\](?=\\()`), `[${newId}]`));
  // change lines from the back, so that line numbers stay valid
  const changes: { line: number; text: string }[] = [];
  for (const e of m.edges) {
    // an edge written by indentation is the child's own line, renamed below
    if ((e.from !== oldId && e.to !== oldId) || e.implied) continue;
    changes.push({ line: e.line, text: edgeText(indentOfLine(m, e.line), rename(e.fromText), withEnds(e, e.arrow), rename(e.toText), e.label, e.tags) });
  }
  const n = m.nodes.get(oldId);
  if (n?.declLine !== undefined) {
    const l = m.lines[n.declLine];
    changes.push({ line: n.declLine, text: l.replace(oldId, newId) });
  }
  const g = m.groups.get(oldId);
  if (g) changes.push({ line: g.line, text: m.lines[g.line].replace(oldId, newId) });
  for (const c of changes.sort((a, b) => b.line - a.line)) out = replaceLine(out, c.line, c.text);
  // rename <part for="old">
  for (const p of findParts(out).reverse()) {
    if (p.forName !== oldId) continue;
    const openEnd = p.tag.innerStart;
    const open = out.slice(p.tag.outerStart, openEnd).replace(/for\s*=\s*"[^"]*"/, `for="${newId}"`);
    out = out.slice(0, p.tag.outerStart) + open + out.slice(openEnd);
  }
  return out;
}

export function deleteNode(raw: string, d: Dialect, id: string): string {
  let out = removePart(raw, id);
  const m = parseGraph(out, d);
  const lines = new Set<number>();
  for (const e of m.edges) if (e.from === id || e.to === id) lines.add(e.line);
  const n = m.nodes.get(id);
  if (n?.declLine !== undefined) lines.add(n.declLine);
  n?.memberLines.forEach((l) => lines.add(l));
  for (const l of [...lines].sort((a, b) => b - a)) out = replaceLine(out, l, null);
  return out;
}

/** The arrow with the texts at its ends as written: "1" -- "*" */
const withEnds = (e: GEdge, arrow: string) => (e.ends ? [e.ends[0] && `"${e.ends[0]}"`, arrow, e.ends[1] && `"${e.ends[1]}"`].filter(Boolean).join(' ') : arrow);

export function edgeText(indent: string, from: string, arrow: string, to: string, label: string, tags: string[]) {
  return `${indent}${from} ${arrow} ${to}${label || tags.length ? ':' : ''}${label ? ` ${label}` : ''}${tagsText(tags)}`;
}

export function addEdge(raw: string, d: Dialect, from: string, to: string, arrow?: string, label = ''): string {
  const m = parseGraph(raw, d);
  const a = arrow ?? d.arrows[0];
  const fromNode = m.nodes.get(from);
  const sameGroup = fromNode?.group && fromNode.group === m.nodes.get(to)?.group ? fromNode.group : undefined;
  if (sameGroup) {
    const g = m.groups.get(sameGroup)!;
    return insertLineAfter(raw, lastLineOfGroup(m, sameGroup), edgeText(' '.repeat(g.indent + 2), from, a, to, label, []));
  }
  return insertLineAfter(raw, lastContentLine(m, raw), edgeText(baseIndent(m), from, a, to, label, []));
}

/** Changes a connection; `from`/`to` hang that end onto another element. */
export function setEdge(raw: string, d: Dialect, line: number, change: { label?: string; arrow?: string; tags?: string[]; from?: string; to?: string }): string {
  const m = parseGraph(raw, d);
  const e = m.edges.find((x) => x.line === line);
  if (!e || e.implied) return raw;
  return replaceLine(raw, line, edgeText(indentOfLine(m, line), change.from ?? e.fromText, withEnds(e, change.arrow ?? e.arrow), change.to ?? e.toText, change.label ?? e.label, change.tags ?? e.tags));
}

export function deleteEdge(raw: string, line: number): string {
  return replaceLine(raw, line, null);
}

export function setMembers(raw: string, d: Dialect, id: string, members: string[]): string {
  const m = parseGraph(raw, d);
  const n = m.nodes.get(id);
  if (!n) return raw;
  let out = raw;
  const clean = members.map((x) => x.trim()).filter(Boolean);
  const tags = spell(m, d, n, n.tags);
  if (n.declLine !== undefined) {
    const ind = indentOfLine(m, n.declLine);
    for (const l of [...n.memberLines].sort((a, b) => b - a)) out = replaceLine(out, l, null);
    const head = clean.length ? `${ind}${declHead(n)}${tagsText(tags)}:` : declText(ind, declHead(n), tags, n.desc);
    out = replaceLine(out, n.declLine, [head, ...clean.map((c) => `${ind}  ${c}`)].join('\n'));
    return out;
  }
  if (!clean.length) return raw;
  const ind = baseIndent(m);
  return insertLineAfter(out, lastContentLine(m, out), [`${ind}${declHead(n)}${tagsText(tags)}:`, ...clean.map((c) => `${ind}  ${c}`)].join('\n'));
}

// ---------------------------------------------------------------------------------------------
// <part>

export function setPart(raw: string, key: { forName?: string; name?: string }, html: string): string {
  const parts = findParts(raw);
  const p = parts.find((x) => (key.forName ? x.forName === key.forName : x.name === key.name));
  if (p) return raw.slice(0, p.tag.innerStart) + html + raw.slice(p.tag.innerEnd);
  const ind = (/\n([ \t]*)\S/.exec(raw)?.[1]) ?? '  ';
  const attr = key.forName ? `for="${key.forName}"` : `name="${key.name}"`;
  const body = html.trim() ? html : `\n${ind}  \n${ind}`;
  const block = `\n${ind}<part ${attr}>${body}</part>\n`;
  const trimmed = raw.replace(/\s*$/, '');
  return trimmed + '\n' + block + raw.slice(trimmed.length).replace(/^\n/, '');
}

export function removePart(raw: string, forName: string): string {
  const p = findParts(raw).find((x) => x.forName === forName);
  if (!p) return raw;
  let s = p.tag.outerStart, e = p.tag.outerEnd;
  while (s > 0 && raw[s - 1] === ' ') s--;
  if (raw[e] === '\n') e++;
  return raw.slice(0, s) + raw.slice(e);
}
