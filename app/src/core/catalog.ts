// Catalog of the diagram types that ship with the app, and the state of the docs' copies.
//
// The app ships examples (src/plugins/examples, variant `en`) and the German starter types of the handbook
// (fixtures/handbuch/components, variant `de`). Once copied into components/ of the docs, a file belongs to the
// team: it may be changed, moved or deleted. To bring improvements of later versions into the docs anyway:
//
//   catalog.json   every version of every type as a hash per variant (src/plugins/catalog, built by
//                  scripts/catalog.ts, checked by tests/catalog.test.ts); old texts in history/
//   origin:        line in the copied file, e.g. `origin: erd@3` or `origin: card@2/de`: the version the team
//                  started from (basis of the three-way merge)
//   catalogSeen    per person in the project settings (not in the docs): the catalog revision last looked at,
//                  separates "new in this update" from "deleted by the team"
//
// The app never writes into the docs by itself. No DOM, no file system: the app and the command line pass in
// the texts. Concept: docs/28-diagrammtypen-aktualisieren.md.
import { merge3, mergeText, type MergeResult } from './merge';

/** Variants of the catalog: `en` = examples (texts per language), `de` = German starter types of the handbook. */
export const VARIANTS = ['en', 'de'] as const;
export type Variant = typeof VARIANTS[number];
export const DEFAULT_VARIANT: Variant = 'en';

export interface CatalogEntry {
  /** Catalog revision that added the type. */
  since: number;
  /** Current version. */
  version: number;
  /** Catalog revision that removed the type (local copies keep working, but get no more updates). */
  removed?: number;
  /** Successor of a removed type. */
  replacedBy?: string;
  /** Path of the current file per variant, relative to its source folder (folder = category). */
  files: Partial<Record<Variant, string>>;
  /** Hash per version and variant. */
  versions: Record<string, Partial<Record<Variant, string>>>;
}

export interface Catalog {
  /** Increases whenever a type is added or removed. */
  revision: number;
  types: Record<string, CatalogEntry>;
}

// ---------------------------------------------------------------------------------------------
// Text, hash, origin

const ORIGIN_LINE = /^origin[ \t]*:[ \t]*["']?([a-z][a-z0-9-]*)@(\d+)(?:\/([a-z]{2}))?["']?[ \t]*(?:#.*)?$/m;
const ANY_ORIGIN_LINE = /^origin[ \t]*:.*(?:\r?\n|$)/gm;

export interface Origin { name: string; version: number; variant: Variant }

/** Text without the origin line and without differences that do not matter (line ends, trailing spaces). */
export function normalizeSpec(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(ANY_ORIGIN_LINE, '').split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n').replace(/\n+$/, '');
}

/** 53-bit hash (cyrb53), as 14 hex digits. Not for security: only to recognize versions. */
export function hashString(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export const specHash = (text: string) => hashString(normalizeSpec(text));

export function parseOrigin(text: string): Origin | null {
  const m = ORIGIN_LINE.exec(text);
  if (!m) return null;
  const variant = (VARIANTS as readonly string[]).includes(m[3] ?? '') ? m[3] as Variant : DEFAULT_VARIANT;
  return { name: m[1], version: Number(m[2]), variant };
}

export const formatOrigin = (o: Origin) => `${o.name}@${o.version}${o.variant === DEFAULT_VARIANT ? '' : `/${o.variant}`}`;

/**
 * Sets the origin line: replaces an existing one, otherwise inserts it after the comment block at the top
 * (before the first key), so that the file still starts with its explanation.
 */
export function setOrigin(text: string, o: Origin): string {
  const line = `origin: ${formatOrigin(o)}`;
  if (/^origin[ \t]*:/m.test(text)) return text.replace(/^origin[ \t]*:.*$/m, line);
  const lines = text.split('\n');
  let i = 0;
  while (i < lines.length && (/^\s*#/.test(lines[i]) || !lines[i].trim())) i++;
  lines.splice(i, 0, line);
  return lines.join('\n');
}

/** Name of the type a description defines: `name:`, otherwise `extends:` (a customization without a name). */
export function specName(text: string): string | null {
  const n = /^name[ \t]*:[ \t]*["']?([a-z][a-z0-9-]*)["']?[ \t]*(?:#.*)?$/m.exec(text);
  if (n) return n[1];
  const e = /^extends[ \t]*:[ \t]*["']?([a-z][a-z0-9-]*)["']?[ \t]*(?:#.*)?$/m.exec(text);
  return e ? e[1] : null;
}

// ---------------------------------------------------------------------------------------------
// requires: smallest app version that understands a description

/** Compares versions like 1.2.3 (missing parts count as 0). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0), pb = b.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** `requires:` of a description, if the app is too old for it: the required version and its line (from 1). */
export function requiresNewer(text: string, appVersion: string): { required: string; line: number } | null {
  const m = /^requires[ \t]*:[ \t]*["']?(\d+(?:\.\d+){0,2})["']?[ \t]*(?:#.*)?$/m.exec(text);
  if (!m || compareVersions(m[1], appVersion) <= 0) return null;
  return { required: m[1], line: text.slice(0, m.index).split('\n').length };
}

// ---------------------------------------------------------------------------------------------
// State of the docs' copies

export type TypeState =
  /** Same as the current catalog version. */
  | 'current'
  /** Unchanged copy of an older version: can be updated without asking. */
  | 'outdated'
  /** Changed by the team, and the catalog has a newer version: three-way merge. */
  | 'diverged'
  /** Changed by the team, nothing new in the catalog. */
  | 'customized'
  /** Removed from the catalog: the copy keeps working but gets no more updates. */
  | 'retired'
  /** The docs have their own type with the name of a catalog type that came later. */
  | 'clash'
  /** Missing in the docs and new since the person last looked. */
  | 'new'
  /** Missing in the docs (deleted or never added): offered under "Examples" only. */
  | 'available';

export interface TypeStatus {
  /** Name in the catalog. */
  name: string;
  state: TypeState;
  /** File in the docs (not for new/available). */
  file?: string;
  /** Name of the type in the docs, if the team renamed its copy. */
  localName?: string;
  variant: Variant;
  /** Version the copy is based on (origin or recognized by its hash; assumed 1 for old copies). */
  base?: number;
  /** The base was neither written down nor recognized: assumed to be version 1, the start of the catalog. */
  baseAssumed?: boolean;
  /** The file has an origin line. */
  hasOrigin?: boolean;
  latest: number;
  replacedBy?: string;
}

export interface LocalSpec { file: string; text: string }

/** Hash of `version` in `variant`; a variant missing there falls back to the default one. */
function hashOf(e: CatalogEntry, version: number, variant: Variant): string | undefined {
  const v = e.versions[String(version)];
  return v?.[variant] ?? v?.[DEFAULT_VARIANT];
}

/** Variant a new copy gets in docs of the given language. */
export function variantFor(e: CatalogEntry, lang: string | undefined): Variant {
  const v = VARIANTS.find((x) => x === lang && x !== DEFAULT_VARIANT && e.files[x]);
  return v ?? (e.files[DEFAULT_VARIANT] ? DEFAULT_VARIANT : (Object.keys(e.files)[0] as Variant ?? DEFAULT_VARIANT));
}

/**
 * State of every catalog type in the docs. `seen`: catalog revision the person last looked at (undefined =
 * unknown, then nothing counts as new). `lang`: document language, to guess the variant of old copies.
 */
export function classify(catalog: Catalog, locals: LocalSpec[], opts: { seen?: number; lang?: string } = {}): TypeStatus[] {
  const out: TypeStatus[] = [];
  const covered = new Set<string>();
  for (const { file, text } of locals) {
    const origin = parseOrigin(text);
    const localName = specName(text) ?? undefined;
    const name = origin?.name ?? localName;
    const e = name ? catalog.types[name] : undefined;
    if (!name || !e) continue;
    const h = specHash(text);
    let variant: Variant;
    let base: number | undefined;
    let baseAssumed = false;
    if (origin) { variant = origin.variant; base = origin.version; }
    else {
      // Without origin: recognize an unchanged copy of some version by its hash
      const hit = Object.keys(e.versions).map(Number).sort((a, b) => b - a)
        .flatMap((v) => VARIANTS.filter((x) => e.versions[String(v)][x] === h).map((x) => ({ v, x })))[0];
      if (hit) { variant = hit.x; base = hit.v; }
      else if (e.since > 1) {
        // A type of this name came with a later catalog revision: the file is the team's own type
        out.push({ name, state: 'clash', file, localName, variant: DEFAULT_VARIANT, latest: e.version });
        covered.add(name);
        continue;
      } else {
        // Copy from before the catalog, changed since: assume version 1, the state when the catalog started
        variant = variantFor(e, opts.lang);
        base = 1;
        baseAssumed = true;
      }
    }
    covered.add(name);
    const latestHash = hashOf(e, e.version, variant);
    const baseHash = hashOf(e, base, variant);
    let state: TypeState;
    if (e.removed) state = 'retired';
    else if (h === latestHash) state = 'current';
    else if (base >= e.version || baseHash === latestHash) state = 'customized';
    else if (h === baseHash) state = 'outdated';
    else state = 'diverged';
    out.push({
      name, state, file, localName: localName !== name ? localName : undefined, variant, base, baseAssumed: baseAssumed || undefined,
      hasOrigin: !!origin, latest: e.version, replacedBy: e.replacedBy,
    });
  }
  for (const [name, e] of Object.entries(catalog.types)) {
    if (covered.has(name) || e.removed) continue;
    const isNew = opts.seen !== undefined && e.since > opts.seen;
    out.push({ name, state: isNew ? 'new' : 'available', variant: variantFor(e, opts.lang), latest: e.version });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || (a.file ?? '').localeCompare(b.file ?? ''));
}

/** States that have something to do (shown as updates). */
export const isUpdate = (s: TypeStatus) => s.state === 'outdated' || s.state === 'diverged';

// ---------------------------------------------------------------------------------------------
// Updating

/** Gives the text of a catalog type in a version and variant (app: bundled files, CLI: file system). */
export type CatalogTexts = (name: string, version: number, variant: Variant) => Promise<string | undefined>;

export interface UpdatePlan {
  status: TypeStatus;
  /** Text after the update (with conflict markers if `conflicts` > 0). */
  text: string;
  conflicts: number;
  merge?: MergeResult;
  /** Current catalog text (for "take the new version"). */
  theirs: string;
}

/** Keeps a renamed copy's own name when its text is replaced by catalog text. */
function keepName(text: string, s: TypeStatus): string {
  if (!s.localName) return text;
  if (/^name[ \t]*:/m.test(text)) return text.replace(/^name[ \t]*:.*$/m, `name: ${s.localName}`);
  // customization without a name (`extends: board`) copied under another name
  return text.replace(/^(extends[ \t]*:.*)$/m, `$1\nname: ${s.localName}`);
}

/**
 * Text after updating a copy: an unchanged copy becomes the new version, a changed one is merged with it.
 * In both cases the origin moves to the new version.
 */
export async function planUpdate(s: TypeStatus, local: string, texts: CatalogTexts): Promise<UpdatePlan> {
  const origin: Origin = { name: s.name, version: s.latest, variant: s.variant };
  const latest = await texts(s.name, s.latest, s.variant);
  if (latest === undefined) throw new Error(`Catalog text missing: ${s.name}@${s.latest}/${s.variant}`);
  const theirs = setOrigin(keepName(latest, s), origin);
  if (s.state !== 'diverged') return { status: s, text: theirs, conflicts: 0, theirs };
  const baseText = s.base !== undefined ? await texts(s.name, s.base, s.variant) : undefined;
  const lines = (t: string) => normalizeSpec(t).split('\n');
  // Without the base text only a two-way choice is possible: everything that differs is a conflict
  const base = baseText !== undefined ? lines(keepName(baseText, s)) : [];
  const merge = merge3(base, lines(local), lines(keepName(latest, s)));
  // With conflicts the origin stays at the base until they are resolved (`keep` then moves it on), so that
  // the file keeps counting as an update and "take the new version" still works
  const text = setOrigin(mergeText(merge, { local: 'docs', theirs: `${s.name}@${s.latest}` }) + '\n',
    merge.conflicts ? { ...origin, version: s.base ?? 1 } : origin);
  return { status: s, text, conflicts: merge.conflicts, merge, theirs };
}

/** "Keep my version": text stays, the origin moves to the latest version, so the update counts as seen. */
export function keepLocal(s: TypeStatus, local: string): string {
  return setOrigin(local, { name: s.name, version: s.latest, variant: s.variant });
}

/** Origin of an unchanged copy of a catalog version (recognized by its hash), otherwise null. */
export function catalogOrigin(catalog: Catalog, text: string): Origin | null {
  const name = specName(text);
  const e = name ? catalog.types[name] : undefined;
  if (!name || !e) return null;
  const h = specHash(text);
  for (const v of Object.keys(e.versions).map(Number).sort((a, b) => b - a)) {
    const variant = VARIANTS.find((x) => e.versions[String(v)][x] === h);
    if (variant) return { name, version: v, variant };
  }
  return null;
}

/** Text of a new copy with its origin. */
export function withOrigin(text: string, name: string, version: number, variant: Variant): string {
  return setOrigin(text, { name, version, variant });
}

/** Path of the history file of a version: history/<variant>/<name>@<version>.yaml */
export const historyPath = (name: string, version: number, variant: Variant) => `${variant}/${name}@${version}.yaml`;
