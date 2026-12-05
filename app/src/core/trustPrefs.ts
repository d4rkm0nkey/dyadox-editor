// Reads and stores the trust of a documentation folder (meaning see trust.ts). Stored in the project settings
// in the user folder (server/prefs.ts, projectFile), never in the documentation.
import { getPref, setPref, flushPrefs } from './prefs';
import { setTrustState } from './trust';

const KEY = 'trusted';

/** Call once after loadPrefs() (main.ts). */
export function initTrust() {
  setTrustState(getPref('project', KEY, false));
}

/** Trust a folder or revoke the trust. Then reload so everything is drawn consistently. */
export async function setTrusted(v: boolean, reload = true) {
  setPref('project', KEY, v ? true : undefined);
  setTrustState(v);
  await flushPrefs();
  if (reload) location.reload();
}
