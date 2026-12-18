// Fullscreen view for a diagram: covers the whole app, fits the content and
// allows zooming. Esc or ✕ closes. "Screen" additionally toggles the real browser full screen.
//   Keys (scope "fullscreen" in core/commandDefs.ts): Esc close · + / − zoom · 0 fit · 1 = 100 %
//   · S / P / J export as SVG, PNG, JPG
import { docSheet } from '../core/render';
import { exportImage, FORMATS, type ImageFormat } from './exportImage';
import { hasPlayer, playIn } from '../plugins/spotlight';
import { pushModal, bindCommand, tip, shortcut } from '../core/commands';
import { t } from '../core/i18n';

const CSS = `
.sd-fs { position: fixed; inset: 0; z-index: 1000; display: flex; flex-direction: column; background: var(--doc-bg, #fff); color: var(--doc-text, #1d2330); font-family: var(--doc-font, system-ui); }
.sd-fs-bar { position: relative; display: flex; align-items: center; gap: 6px; padding: 8px 12px; background: var(--doc-surface, #f4f6fa); }
.sd-fs-title { font-weight: 600; margin-right: auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sd-fs-bar button { font: 13px var(--doc-font, system-ui); border: 1px solid var(--doc-border, #d5dae3); background: var(--doc-bg, #fff); color: inherit; border-radius: var(--doc-radius-s); padding: 4px 10px; cursor: pointer; }
.sd-fs-bar button:hover { border-color: var(--doc-primary, #2f6fdb); }
.sd-fs-zoom { min-width: 52px; text-align: center; font-variant-numeric: tabular-nums; font-size: 13px; }
.sd-fs-hint { font-size: 12px; color: var(--doc-muted, #667085); margin-left: 8px; }
/* The stage centers the box; if it is larger than the stage, it scrolls (margin: auto stays safe) */
.sd-fs-stage:focus { outline: none; }
.sd-fs-stage { flex: 1; min-height: 0; overflow: auto; padding: 24px 32px; display: flex; box-sizing: border-box; }
.sd-fs-box { position: relative; margin: auto; flex: none; }
.sd-fs-inner { position: absolute; left: 0; top: 0; transform-origin: 0 0; width: max-content; }
.sd-fs-export { position: relative; }
.sd-fs-menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 2; display: flex; flex-direction: column; min-width: 330px; padding: 4px;
  background: var(--ui-raised, var(--doc-bg, #fff)); border-radius: var(--ui-r-l, 12px); box-shadow: var(--ui-shadow-2, 0 6px 20px rgba(0,0,0,.15)); }
.sd-fs-menu[hidden] { display: none; }
.sd-fs-bar .sd-fs-menu button { display: flex; gap: 8px; align-items: baseline; text-align: left; border: 0; padding: 6px 8px; }
.sd-fs-bar .sd-fs-menu button:hover, .sd-fs-bar .sd-fs-menu button:focus { background: var(--doc-surface, #f4f6fa); outline: none; }
.sd-fs-menu b { min-width: 34px; }
.sd-fs-menu small { color: var(--doc-muted, #667085); flex: 1; }
.sd-fs-menu kbd { font-size: 11px; color: var(--doc-muted, #667085); }
@media (max-width: 700px) { .sd-fs-hint { display: none; } }
`;

let styled = false;
function ensureStyle() {
  if (styled) return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = CSS;
  document.head.appendChild(s);
}

const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

/**
 * Shows a diagram in full screen. `render` fills a shadow root that has the documentation styles.
 * `fluid`: the content adapts to the width (bars, cards) and gets the full stage width.
 * Otherwise it has a fixed size (graphs, sequences) and is fitted in the center.
 * `exportable: false` hides "Export" (images and PDF are already files).
 */
export function showFullscreen(title: string, render: (root: ShadowRoot) => void, opts: { fluid?: boolean; exportable?: boolean } = {}) {
  const fluid = opts.fluid ?? true;
  ensureStyle();
  const overlay = document.createElement('div');
  overlay.className = 'sd-fs';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', t('tools.fullscreenLabel', { title }));
  overlay.innerHTML = `
    <div class="sd-fs-bar">
      <span class="sd-fs-title"></span>
      <button data-a="out">−</button>
      <span class="sd-fs-zoom">100 %</span>
      <button data-a="in">+</button>
      <button data-a="fit">${t('tools.fullscreenFit')}</button>
      <button data-a="one">100 %</button>
      <button data-a="screen" title="${t('tools.fullscreenScreenTitle')}">${t('tools.fullscreenScreen')}</button>
      <span class="sd-fs-export">
        <button data-a="export" aria-haspopup="menu" aria-expanded="false" title="${t('tools.fullscreenExportTitle')}">${t('tools.fullscreenExport')}</button>
        <div class="sd-fs-menu" role="menu" hidden></div>
      </span>
      <button data-a="close">${t('common.close')}</button>
      <span class="sd-fs-hint"><span class="sd-fs-status"></span><kbd></kbd> ${t('tools.fullscreenCloses')}</span>
    </div>
    <div class="sd-fs-stage" tabindex="-1"><div class="sd-fs-box"><div class="sd-fs-inner"></div></div></div>`;
  overlay.querySelector('.sd-fs-title')!.textContent = title;
  const exportable = opts.exportable ?? true;
  if (!exportable) overlay.querySelector<HTMLElement>('.sd-fs-export')!.style.display = 'none';
  const titles: Record<string, string> = { out: 'fullscreen.zoomOut', in: 'fullscreen.zoomIn', fit: 'fullscreen.fit', one: 'fullscreen.actual', close: 'fullscreen.close' };
  for (const [a, id] of Object.entries(titles)) overlay.querySelector<HTMLElement>(`[data-a="${a}"]`)!.title = tip(id);
  overlay.querySelector('.sd-fs-hint kbd')!.textContent = shortcut('fullscreen.close');
  const stage = overlay.querySelector<HTMLElement>('.sd-fs-stage')!;
  const box = overlay.querySelector<HTMLElement>('.sd-fs-box')!;
  const inner = overlay.querySelector<HTMLElement>('.sd-fs-inner')!;
  const zoomLabel = overlay.querySelector<HTMLElement>('.sd-fs-zoom')!;
  const status = overlay.querySelector<HTMLElement>('.sd-fs-status')!;
  const menu = overlay.querySelector<HTMLElement>('.sd-fs-menu')!;
  const exportBtn = overlay.querySelector<HTMLElement>('[data-a="export"]')!;
  const exportIds: Record<ImageFormat, string> = { svg: 'fullscreen.exportSvg', png: 'fullscreen.exportPng', jpg: 'fullscreen.exportJpg' };
  for (const f of FORMATS) {
    const b = document.createElement('button');
    b.setAttribute('role', 'menuitem');
    b.dataset.f = f.format;
    b.innerHTML = '<b></b><small></small><kbd></kbd>';
    b.querySelector('b')!.textContent = f.label;
    b.querySelector('small')!.textContent = f.detail;
    b.querySelector('kbd')!.textContent = shortcut(exportIds[f.format]);
    menu.appendChild(b);
  }

  const host = document.createElement('div');
  const sr = host.attachShadow({ mode: 'open' });
  sr.adoptedStyleSheets = [docSheet];
  inner.appendChild(host);
  document.body.appendChild(overlay);
  render(sr);

  let zoom = 1;
  let userZoomed = false;
  // Space on the stage (without padding)
  const avail = () => ({ w: stage.clientWidth - 64, h: stage.clientHeight - 48 });
  // Fluid content (bars, pipelines) gets the stage width, fixed content (graphs) its own
  if (fluid) inner.style.minWidth = `${Math.max(200, avail().w)}px`;
  // Natural size: offset* measures without transform, so independent of the zoom
  const natural = () => ({ w: Math.max(1, inner.offsetWidth), h: Math.max(1, inner.offsetHeight) });
  const apply = () => {
    const n = natural();
    inner.style.transform = `scale(${zoom})`;
    // transform does not change the layout size → the box has the visible size; the stage centers it
    box.style.width = `${Math.ceil(n.w * zoom)}px`;
    box.style.height = `${Math.ceil(n.h * zoom)}px`;
    zoomLabel.textContent = `${Math.round(zoom * 100)} %`;
  };
  const fit = () => {
    const n = natural(), a = avail();
    zoom = Math.max(0.2, Math.min(a.w / n.w, a.h / n.h, 3));
    apply();
  };
  const step = (dir: 1 | -1) => {
    userZoomed = true;
    const next = dir > 0 ? STEPS.find((s) => s > zoom + 0.001) : [...STEPS].reverse().find((s) => s < zoom - 0.001);
    zoom = next ?? zoom;
    apply();
  };

  // Diagrams partly render asynchronously (layout) → fit again on every size change,
  // as long as nobody has zoomed manually
  fit();
  const ro = new ResizeObserver(() => { if (userZoomed) apply(); else fit(); });
  ro.observe(inner);

  const actual = () => { userZoomed = true; zoom = 1; apply(); };
  const showMenu = (open: boolean) => {
    menu.hidden = !open;
    exportBtn.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector<HTMLElement>('button')?.focus();
  };
  let busy = false;
  const doExport = async (format: ImageFormat) => {
    showMenu(false);
    if (busy) return;
    busy = true;
    status.textContent = `${t('tools.fullscreenExporting', { format: format.toUpperCase() })} · `;
    try {
      // Exports at natural size, independent of the zoom
      await exportImage(inner, title, format);
      status.textContent = `${t('tools.fullscreenSaved', { format: format.toUpperCase() })} · `;
    } catch (e) {
      status.textContent = `${(e as Error).message} · `;
    } finally {
      busy = false;
    }
  };
  const refit = () => { userZoomed = false; fit(); };
  // While the full screen is open, only its shortcuts apply
  const popModal = pushModal('fullscreen');
  // Where the focus was (e.g. the page at the selected rendering): it goes back there on closing,
  // otherwise it would be nowhere and the keyboard would do nothing until a click
  const returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  const unbind = [
    // Esc first closes the export menu, then the full screen
    bindCommand('fullscreen.close', () => { if (menu.hidden) close(); else { showMenu(false); exportBtn.focus(); } }),
    bindCommand('fullscreen.zoomIn', () => step(1)),
    bindCommand('fullscreen.zoomOut', () => step(-1)),
    bindCommand('fullscreen.fit', refit),
    bindCommand('fullscreen.actual', actual),
    bindCommand('fullscreen.play', () => playIn(inner, 1), () => hasPlayer(inner)),
    bindCommand('fullscreen.playBack', () => playIn(inner, -1), () => hasPlayer(inner)),
    ...(exportable ? FORMATS.map((f) => bindCommand(exportIds[f.format], () => doExport(f.format))) : []),
  ];
  const close = () => {
    if (document.fullscreenElement === overlay) document.exitFullscreen().catch(() => {});
    ro.disconnect();
    overlay.remove();
    popModal();
    unbind.forEach((u) => u());
    window.removeEventListener('resize', onResize);
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  };
  const onResize = () => {
    if (fluid) inner.style.minWidth = `${Math.max(200, avail().w)}px`;
    if (userZoomed) apply(); else fit();
  };
  window.addEventListener('resize', onResize);
  stage.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    step(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  overlay.querySelector('.sd-fs-bar')!.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest('button')?.dataset.a;
    if (a === 'close') close();
    else if (a === 'in') step(1);
    else if (a === 'out') step(-1);
    else if (a === 'fit') refit();
    else if (a === 'one') actual();
    else if (a === 'export') showMenu(menu.hidden !== false);
    else if ((e.target as HTMLElement).closest<HTMLElement>('[data-f]')) doExport((e.target as HTMLElement).closest<HTMLElement>('[data-f]')!.dataset.f as ImageFormat);
    else if (a === 'screen') {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else overlay.requestFullscreen?.().then(() => setTimeout(onResize, 100)).catch(() => {});
    }
  });
  // Close the menu on a click outside (Esc: see fullscreen.close)
  overlay.addEventListener('mousedown', (e) => { if (!menu.hidden && !(e.target as HTMLElement).closest('.sd-fs-export')) showMenu(false); });
  exportBtn.title = t('tools.fullscreenExportTitleKeys', { keys: FORMATS.map((f) => `${f.label}: ${shortcut(exportIds[f.format])}`).join(', ') });
  // The focus goes to the diagram, not to a button: Space would press the button instead of playing the diagram
  stage.focus({ preventScroll: true });
}
