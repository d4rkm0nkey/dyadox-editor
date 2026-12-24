// Every window of the desktop app loads this page; Rust says what it shows: the start window, or a file or folder.
import { bridge, type Boot } from './bridge';
import { setLocale } from '../src/core/i18n';
import './i18n';

async function start() {
  const boot = await bridge.invoke<Boot>('boot');
  setLocale(boot.language);
  document.documentElement.lang = boot.language;
  const el = document.getElementById('app')!;
  if (boot.kind === 'start') await (await import('./start')).showStart(el, boot);
  else await (await import('./document')).openDocument(el, boot);
  await bridge.invoke('ready');
}

void start();
