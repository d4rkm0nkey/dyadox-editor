// Numbered connections (`numbered:` in the description), e.g. for Domain Storytelling: a number at the start
// of a connection label is the step of the story and is drawn as a circle. No DOM, so it can be tested.
//
//   Customer [person] -> Order [document]: 1 places      → step 1, label "places"
//   Order -> Shop [system]: at                           → same sentence, no own number
import type { GraphModel, GEdge } from './model';
import type { Measure } from './route';

/** Height of the step circle in px; also the sequence diagram draws its message numbers with it. */
export const STEP_SIZE = 18;
/** The step mark (class sd-step) at the start of a label: a filled circle, wider from three digits on. */
export const STEP_CSS = `
.sd-step { flex: none; min-width: ${STEP_SIZE}px; height: ${STEP_SIZE}px; padding: 0 3px; box-sizing: border-box; border-radius: ${STEP_SIZE / 2}px;
  background: var(--doc-primary-fill); color: var(--doc-primary-ink); font: 600 11.5px/${STEP_SIZE}px var(--doc-font); text-align: center; }`;
/** Room for the step mark before the text of a label (`measure` in the font of the mark), with 5 px gap to the text. */
export function stepLead(step: string, text: string, measure?: Measure): number {
  return Math.max(STEP_SIZE, (measure?.(step) ?? 0) + 6) + (text ? 5 : 0);
}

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

/**
 * Step of every connection, for playing the story step by step: its own number, or for a connection without one
 * the step of the latest connection before it that ends where it starts (the sentence goes on: "Order -> Shop: at").
 * `inOrder` (types without numbers): every connection is a step, in the order of the text.
 */
export function edgeSteps(m: GraphModel, inOrder = false): Map<GEdge, number> {
  const steps = new Map<GEdge, number>(), into = new Map<string, number>();
  for (const [i, e] of [...m.edges].sort((a, b) => a.line - b.line).entries()) {
    const own = inOrder ? String(i + 1) : splitStep(e.label).step, step = own ? Number(own) : into.get(e.from);
    if (step === undefined) continue;
    steps.set(e, step);
    into.set(e.to, step);
  }
  return steps;
}
