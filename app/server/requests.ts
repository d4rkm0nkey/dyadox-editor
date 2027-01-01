// What the handlers refuse so that docs cannot get around the trust of a folder (src/core/trust.ts): the app and the
// files of the docs come from the same origin, so a page opened from there has the same access as the app.
import type { IncomingMessage } from 'node:http';

/**
 * A change that comes from a form or a link instead of the app. HTML in docs may contain forms, also without trust,
 * and a form with enctype="text/plain" can send valid JSON. The app itself only uses fetch and sendBeacon.
 */
export function fromForm(req: IncomingMessage): boolean {
  return req.method !== 'GET' && req.method !== 'HEAD' && req.headers['sec-fetch-mode'] === 'navigate';
}

/** File types that run scripts when opened on their own. Everything else unknown is sent as a download (docsApi.ts). */
export const RUNS_SCRIPTS = /\.(html|svg)$/i;
