// Answers of the assistant: render Markdown and turn links to pages of the documentation into clickable app links.
// Small models often write paths imprecisely ("Returns" instead of "Processes/Returns.md"), so
// every link target is resolved against the existing files.
import MarkdownIt from 'markdown-it';
import { normalize, stem, ext } from '../core/paths';
import { t } from '../core/i18n';

/** Link target → existing file, or null. `files`: all file paths of the documentation. */
export function fixLink(href: string, files: string[]): string | null {
  if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null;
  let p: string;
  try { p = decodeURI(href.replace(/^#\/?/, '').split('#')[0].split('?')[0]); } catch { p = href; }
  p = normalize(p.replace(/^\.?\//, ''));
  if (!p) return null;
  const set = new Set(files);
  if (set.has(p)) return p;
  if (!ext(p) && set.has(p + '.md')) return p + '.md';
  // Only the name matches: look for a unique page with this name (case-insensitive)
  const want = stem(p).toLowerCase();
  const byName = files.filter((f) => ext(f) === '.md' && stem(f).toLowerCase() === want);
  if (byName.length === 1) return byName[0];
  // Path ends matching (e.g. "Returns/Credit.md" instead of "Processes/Returns/Credit.md")
  const tail = (ext(p) ? p : p + '.md').toLowerCase();
  const bySuffix = files.filter((f) => f.toLowerCase().endsWith('/' + tail));
  return bySuffix.length === 1 ? bySuffix[0] : null;
}

const md = new MarkdownIt({ html: false, linkify: false, breaks: true });

/**
 * Renders an answer. Documentation links get `data-sd-link` (the app opens them), unknown targets are marked.
 * `space`, in a page with several documentations: which one is open (`own`) and which one the answer is about (`of`).
 * Links to another one are `space:` links, which the page opens.
 */
export function renderAnswer(text: string, files: string[], space?: { own?: string; of?: string }): string {
  const env = { files };
  const tokens = md.parse(text, env);
  for (const tok of tokens) {
    if (tok.type !== 'inline' || !tok.children) continue;
    for (const c of tok.children) {
      if (c.type !== 'link_open') continue;
      const href = c.attrGet('href') ?? '';
      if (/^https?:/i.test(href)) {
        c.attrSet('target', '_blank');
        c.attrSet('rel', 'noopener noreferrer');
        continue;
      }
      const elsewhere = !!space?.of && space.of !== space.own;
      if (space && (/^space:/i.test(href) || (elsewhere && !/^[a-z][a-z0-9+.-]*:/i.test(href)))) {
        const link = /^space:/i.test(href) ? href : `space:${space.of}/${href.replace(/^#?\.?\/*/, '')}`;
        c.attrSet('href', link);
        c.attrSet('title', link.slice('space:'.length));
        c.attrSet('class', 'doc-link');
        continue;
      }
      const target = fixLink(href, files);
      if (target) {
        c.attrSet('href', `#/${encodeURI(target)}`);
        c.attrSet('data-sd-link', target);
        c.attrSet('title', target);
        c.attrSet('class', 'doc-link');
      } else {
        c.attrSet('href', '#');
        c.attrSet('class', 'doc-link broken');
        c.attrSet('title', t('ai.linkPageNotFound', { href }));
        c.attrSet('data-broken', '1');
      }
    }
  }
  return md.renderer.render(tokens, md.options, env);
}

/** Removes thinking blocks (Qwen3 and others) from the output, including one still open at the end. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>\s*/g, '').replace(/<think>[\s\S]*$/, '').trimStart();
}
