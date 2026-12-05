// Task lists like in GitLab: "- [ ] Text" is open, "- [x] Text" done.
// Only pure text functions here; checkbox in the editor: editors/tasks.ts, in rendered HTML: core/render.ts.

/** Box directly after the list marker: one space, then [ ], [x] or [X], then whitespace or end of line. */
const BOX = /^ \[([ xX])\](?=[ \t]|$)/;

export interface TaskBox {
  /** Position of the opening bracket "[" */
  open: number;
  /** Position after the closing bracket "]" */
  end: number;
  checked: boolean;
}

/**
 * Reads the box after a list marker ("-", "*", "+", "1.").
 * `afterMark` is the text from the end of the list marker, `markEnd` its position in the document.
 */
export function taskBoxAfter(afterMark: string, markEnd: number): TaskBox | null {
  const m = BOX.exec(afterMark);
  if (!m) return null;
  return { open: markEnd + 1, end: markEnd + 4, checked: m[1] !== ' ' };
}

/** Change that toggles the box: the character between the brackets. */
export function toggleChange(box: TaskBox): { from: number; to: number; insert: string } {
  return { from: box.open + 1, to: box.open + 2, insert: box.checked ? ' ' : 'x' };
}

/** For rendered Markdown: does the text of a list item start with a box? */
export function taskPrefix(text: string): { checked: boolean; length: number } | null {
  const m = /^\[([ xX])\](?:[ \t]+|$)/.exec(text);
  return m ? { checked: m[1] !== ' ', length: m[0].length } : null;
}
