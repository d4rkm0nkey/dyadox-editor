// Numbered connections (`numbered:` in the description), e.g. for Domain Storytelling: a number at the start
// of a connection label is the step of the story and is drawn as a circle. No DOM, so it can be tested.
//
//   Customer [person] -> Order [document]: 1 places      → step 1, label "places"
//   Order -> Shop [system]: at                           → same sentence, no own number
import type { GraphModel } from './model';

const STEP_RE = /^(\d{1,3})(?:[.)])?(?:\s+(.*))?$/s;

/** Splits "3 checks" (also "3. checks", "3) checks", "3") into step and remaining text. */
export function splitStep(label: string): { step?: string; text: string } {
  const m = STEP_RE.exec(label.trim());
  return m ? { step: m[1], text: (m[2] ?? '').trim() } : { text: label };
}

/** Highest step used in the diagram, 0 if none. */
export function maxStep(m: GraphModel): number {
  let max = 0;
  for (const e of m.edges) {
    const s = splitStep(e.label).step;
    if (s) max = Math.max(max, Number(s));
  }
  return max;
}

/**
 * Label for a new connection starting at `from`: the next free step, or nothing if `from` has one of the
 * kinds in `continues` (work objects: the sentence goes on from there and keeps the number of its activity).
 */
export function nextStepLabel(m: GraphModel, from: string, continues: readonly string[] = []): string {
  const node = m.nodes.get(from);
  if (node && node.tags.some((t) => continues.includes(t))) return '';
  return String(maxStep(m) + 1);
}

/** Label that is only a step ("3"): when editing it, the cursor goes behind it instead of selecting it. */
export function isStepOnly(label: string): boolean {
  const s = splitStep(label);
  return !!s.step && !s.text;
}
