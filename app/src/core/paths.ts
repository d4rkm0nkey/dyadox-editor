// Path helpers for paths relative to the documentation folder ("Returns/context.viz").

export function dirname(p: string): string {
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

export function basename(p: string): string {
  return p.slice(p.lastIndexOf('/') + 1);
}

export function stem(p: string): string {
  const b = basename(p);
  const i = b.lastIndexOf('.');
  return i <= 0 ? b : b.slice(0, i);
}

export function ext(p: string): string {
  const b = basename(p);
  const i = b.lastIndexOf('.');
  return i <= 0 ? '' : b.slice(i).toLowerCase();
}

export function join(...parts: string[]): string {
  return normalize(parts.filter(Boolean).join('/'));
}

/**
 * Normal form "a/b/c". ".." beyond the documentation folder is dropped, except with `keepUp`: then it stays
 * at the front ("../src/X.cs"), e.g. for included code outside the space (<code-file>).
 */
export function normalize(p: string, keepUp = false): string {
  const out: string[] = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop();
      else if (keepUp) out.push('..');
    } else out.push(seg);
  }
  return out.join('/');
}

/** Is the path (resolved with keepUp) outside the documentation folder? */
export function isOutside(p: string): boolean {
  return p === '..' || p.startsWith('../');
}

/** Resolves a link from within a file. External links → null. `keepUp` see normalize(). */
export function resolveLink(fromFile: string, href: string, keepUp = false): string | null {
  if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#') || href.startsWith('//')) return null;
  let clean: string;
  try { clean = decodeURI(href.split('#')[0].split('?')[0]); } catch { clean = href.split('#')[0].split('?')[0]; }
  if (!clean) return null;
  if (clean.startsWith('/')) return normalize(clean);
  return normalize(`${dirname(fromFile)}/${clean}`, keepUp);
}

/** Relative path from a file to a target. */
export function relativeFrom(fromFile: string, target: string): string {
  const from = dirname(fromFile).split('/').filter(Boolean);
  const to = target.split('/').filter(Boolean);
  let i = 0;
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
  const up = from.length - i;
  return [...Array(up).fill('..'), ...to.slice(i)].join('/');
}

/** Markdown links with spaces need angle brackets or %20. */
export function encodeLinkPath(p: string): string {
  return p.split('/').map((s) => encodeURIComponent(s).replace(/%2F/g, '/')).join('/');
}

/** Every file X.ext owns the folder X/ next to it. */
export function companionDir(file: string): string {
  return join(dirname(file), stem(file));
}
