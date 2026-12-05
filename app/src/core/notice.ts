// Short notices at the bottom of the window ("Copied"). A module of its own without dependencies, so that blocks
// can use it without pulling the commands (and with them the editor) into render mode. The app sets the receiver.
let sink: ((text: string) => void) | null = null;

export function setTipSink(fn: (text: string) => void) { sink = fn; }
export function showNotice(text: string) { sink?.(text); }
