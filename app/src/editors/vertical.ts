// ↑/↓ in the page editor: exactly one line on, blocks (diagrams, tables) count as one line.
// Purely computational, so it is testable; used in livePreview.ts (stopAtBlocks).
import type { Text } from '@codemirror/state';

/** New cursor position for ↑ (dir -1) or ↓ (dir 1); null = let CodeMirror do it. */
export function verticalTarget(
  doc: Text, head: number, dir: 1 | -1, blocks: { from: number; to: number }[], cmTarget: number,
): number | null {
  const line = doc.lineAt(head);
  const col = head - line.from;
  const blockAt = (n: number) => blocks.find((b) => doc.lineAt(b.from).number <= n && doc.lineAt(b.to).number >= n);
  const onBlock = blocks.find((b) => b.from === head);
  // Logical adjacent line; a block counts as one line
  const next = dir > 0 ? (onBlock ? doc.lineAt(onBlock.to).number + 1 : line.number + 1) : line.number - 1;
  if (next < 1 || next > doc.lines) return null;
  const inBlock = blockAt(next);
  if (inBlock) return inBlock.from;
  // CodeMirror's target is plausible (same wrapped line or directly adjacent line)
  const cmLine = doc.lineAt(cmTarget).number;
  if (!onBlock && (cmLine === line.number || cmLine === next)) return cmTarget;
  const l = doc.line(next);
  return l.from + Math.min(col, l.length);
}

