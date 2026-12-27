// The texts of the desktop app beside the editor's catalog: same languages, same rules, keys as `desktop.<name>`.
import { catalogs } from '../../src/core/i18n/catalog';
import { t, type MessageKey, type Params } from '../../src/core/i18n';
import * as messages from './messages';

export type DesktopKey = keyof typeof messages.en;

for (const lang of ['en', 'de'] as const) {
  for (const [key, text] of Object.entries(messages[lang])) catalogs[lang][`desktop.${key}`] = text;
}

export function td(key: DesktopKey, params?: Params): string {
  return t(`desktop.${key}` as MessageKey, params);
}
