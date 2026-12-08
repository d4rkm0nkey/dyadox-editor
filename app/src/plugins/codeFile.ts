// <code-file src="../src/Returns/Credit.cs" lines="40-72">: embeds code from the repo
// (docs/20-wiki-luecken.md, section 5). The file is read on every render, so it is always up to date.
// Paths are relative to the page and may point out of the docs folder up to the Git root
// (server: GET /api/code-file, read only). A missing file or line range counts as a
// broken link (store.ts, brokenLinks).
//
// Next step (deliberately not done yet): symbol="Credit.Book" instead of lines, i.e. finding the
// range via the syntax tree of the language, so that it moves along when the code is refactored.
import { registerPlugin } from '../core/registry';
import { resolveLink, isOutside, basename } from '../core/paths';
import { hasFile, readCodeFile } from '../core/store';
import { parseLineRange, parseLineList } from '../core/codeInfo';
import { codeHtml, ensureLanguage, languageForFile } from '../core/codeHighlight';
import { openEditor } from '../core/render';
import { showNotice } from '../core/notice';
import { showFullscreen } from '../ui/fullscreen';
import { iconEl } from '../ui/iconDom';
import { t, translate } from '../core/i18n';
import { docLang } from '../core/i18n/docLang';

const CSS = `
:host { display: block; margin: 1em 0; }
.cf { border-radius: var(--doc-radius); background: var(--doc-surface); overflow: hidden; }
.cf-head { display: flex; align-items: center; gap: 10px; padding: 5px 6px 5px 12px; border-bottom: 1px solid var(--doc-border);
  font: 12.5px/1.4 var(--doc-font); color: var(--doc-muted); white-space: nowrap; }
.cf-name { display: inline-flex; align-items: center; gap: 6px; color: var(--doc-text); font-weight: 550; overflow: hidden; text-overflow: ellipsis; }
.cf-path { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.cf-tools { margin-left: auto; display: inline-flex; gap: 2px; }
.cf-tools button { display: inline-flex; align-items: center; gap: 5px; height: 24px; border: 0; background: transparent; color: var(--doc-muted);
  border-radius: var(--doc-radius-s); padding: 0 8px; cursor: pointer; font: 500 12px var(--doc-font); }
.cf-tools button:hover { background: color-mix(in srgb, var(--doc-text) 7%, transparent); color: var(--doc-text); }
.cf pre.sd-code { margin: 0; border-radius: 0; max-height: 34em; }
.cf-error { margin: 0; border-radius: 0; }
`;

/** Whole file in full screen, the embedded range marked (for files outside the docs folder). */
function showWholeFile(path: string, text: string, range: { from: number; to: number } | null) {
  const desc = languageForFile(path);
  showFullscreen(path, (root) => {
    const marks = range ? parseLineList(`${range.from}-${Number.isFinite(range.to) ? range.to : range.from + 10000}`) : [];
    const box = document.createElement('div');
    box.style.cssText = 'min-width: min(960px, 90vw)';
    box.innerHTML = codeHtml(text.replace(/\n$/, ''), { desc, numbers: true, marks });
    root.append(box);
    if (range) requestAnimationFrame(() => box.querySelector('.sd-cl-mark')?.scrollIntoView({ block: 'center' }));
  }, { fluid: true });
}

/** Code out of the space in full screen, opened from a link "../src/X.cs#L42" (render.ts codeAttrs). */
export async function showCodeFile(path: string, lines?: string) {
  const res = await readCodeFile(path);
  if (res.ok) showWholeFile(path, res.text, parseLineRange(lines));
  else showNotice(res.missing ? t('graph.codeFileNotFound', { src: path }) : t('graph.codeFileCannotEmbed', { error: res.error }));
}

registerPlugin({
  name: 'sd-code-file',
  alias: 'code-file',
  get title() { return t('graph.codeFileTitle'); },
  icon: 'file-code',
  get description() { return t('graph.codeFileDescription'); },
  get useWhen() { return t('graph.codeFileUseWhen'); },
  editor: 'properties',
  core: true,
  attributes: {
    src: { get label() { return t('common.file'); }, type: 'text', get help() { return t('graph.codeFileSrcHelp'); } },
    lines: { get label() { return t('graph.codeFileLines'); }, type: 'text', get help() { return t('graph.codeFileLinesHelp'); } },
    title: { get label() { return t('graph.codeFileTitleAttr'); }, type: 'text', get help() { return t('graph.codeFileTitleHelp'); } },
  },
  syntax: [
    { code: '<code-file src="../src/X.cs"></code-file>', get text() { return t('graph.codeFileSyntaxWhole'); } },
    { code: 'lines="40-72"', get text() { return t('graph.codeFileSyntaxLines'); } },
    { get code() { return t('graph.codeFileSyntaxTitleCode'); }, get text() { return t('graph.codeFileSyntaxTitle'); } },
  ],
  // example in the document language of the open page
  get template() { return translate(docLang(), 'graph.codeFileTemplate'); },
  css: CSS,
  async render(ctx) {
    const src = ctx.attrs.src ?? '';
    const target = src ? resolveLink(ctx.file, src, true) : null;
    const range = parseLineRange(ctx.attrs.lines);
    const box = document.createElement('div');
    box.className = 'cf';
    const head = document.createElement('div');
    head.className = 'cf-head';
    const name = document.createElement('span');
    name.className = 'cf-name';
    name.replaceChildren(iconEl('file-code', 14), ctx.attrs.title || (target ? basename(target) : t('graph.codeFileTitle')));
    const where = document.createElement('span');
    where.className = 'cf-path';
    head.append(name, where);
    box.append(head);
    ctx.root.replaceChildren(box);

    const fail = (msg: string) => {
      const e = document.createElement('div');
      e.className = 'sd-error cf-error';
      e.textContent = msg;
      box.append(e);
    };
    if (!target) { fail(t('graph.codeFileSrcMissing')); return; }

    const res = await readCodeFile(target);
    if (!res.ok) { fail(res.missing ? t('graph.codeFileNotFound', { src }) : t('graph.codeFileCannotEmbed', { error: res.error ?? '' })); return; }
    const all = res.text.replace(/\n$/, '').split('\n');
    const from = range ? range.from : 1;
    const to = range ? Math.min(range.to, all.length) : all.length;
    where.textContent = range ? t('graph.codeFileRange', { from, to, total: all.length }) : t('graph.codeFileLineCount', { n: all.length });
    where.title = target;

    const tools = document.createElement('span');
    tools.className = 'cf-tools';
    const copy = document.createElement('button');
    copy.replaceChildren(iconEl('copy', 14));
    copy.title = t('graph.codeFileCopyTitle');
    const part = all.slice(from - 1, to).join('\n');
    copy.onclick = () => {
      navigator.clipboard?.writeText(part).then(() => showNotice(t('graph.codeFileCopied')), () => showNotice(t('graph.codeFileCopyFailed')));
    };
    const open = document.createElement('button');
    open.replaceChildren(iconEl('arrow-up-right', 14), t('graph.codeFileOpen'));
    open.title = isOutside(target) || !hasFile(target) ? t('graph.codeFileViewOutside', { path: target }) : t('graph.codeFileOpenPath', { path: target });
    open.onclick = () => {
      if (!isOutside(target) && hasFile(target)) openEditor({ kind: 'page', file: target });
      else showWholeFile(target, res.text, range);
    };
    tools.append(copy, open);
    head.append(tools);

    if (range && range.from > all.length) {
      fail(t('graph.codeFileRangeMissing', { lines: ctx.attrs.lines ?? '', file: basename(target), n: all.length }));
      return;
    }
    const desc = languageForFile(target);
    await ensureLanguage(desc);
    const code = document.createElement('div');
    code.innerHTML = codeHtml(part, { desc, numbers: true, firstLine: from });
    box.append(...code.childNodes);
    if (range && Number.isFinite(range.to) && range.to > all.length) {
      fail(t('graph.codeFileRangePastEnd', { lines: ctx.attrs.lines ?? '', n: all.length }));
    }
  },
});
