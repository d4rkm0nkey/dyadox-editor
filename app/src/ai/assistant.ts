// Flow of a question: the user's AI gets the tools and calls them until it answers.
import { reactive } from 'vue';
import { t } from '../core/i18n';
import { availableTools, runToolAsync, describeCall, WRITE_TOOLS, ERROR_PREFIX } from './tools';
import { beginRun, chatCompletion, endRun, stopGenerating, type ChatMessage } from './llm';
import { changes, accept, switchSpace } from './changes';
import { hostAi, refreshHostStatus, setHostStatus, type HostAssistant } from './host';
import { readOnly } from '../core/lock';
import { stripThinking } from './links';

export interface Step { label: string; error?: boolean; write?: boolean }

export interface Turn {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  /** Tool calls of the AI (for traceability) */
  steps?: Step[];
  pending?: boolean;
  error?: string;
  /** The files it is about, for a page that embeds the editor with several (HostAssistant.space) */
  space?: string;
  /** Pages applied in auto mode */
  applied?: string[];
}

export const chat = reactive({ turns: [] as Turn[] });
let nextId = 1;

const MAX_ROUNDS = 16;
const MAX_TOOL_RESULT = 12000;
const HISTORY_CHARS = 6000;

function systemPrompt(currentPage?: string): string {
  // For the model only: fixed English (models follow English instructions most reliably), not translated
  const mode = changes.mode === 'review'
    ? 'Review mode: your changes are shown to the user as a suggestion with a comparison. The user accepts or discards them.'
    : 'Auto mode: your changes are applied at the end of your answer. The user can revert them with undo.';
  const writing = readOnly.value === null ? `
Changing (only when the user asks for it):
- Change as little as possible. For one place: replace_text with exactly copied, unique text (without line numbers). To rewrite a section: replace_section. To add: insert_text. New page: create_page.
- Read the place before changing it. Keep the style, language and formatting of the page. Component tags such as <flow> or <card> and links stay unchanged unless the user wants otherwise.
- ${mode}
- At the end, say briefly what you changed.
` : `
The pages are read only: you cannot change them. If the user asks for a change, say so and give the text they could use.
`;
  const spaces = hostAi.value?.search ? `
- There are other spaces (documentations) besides the open one. search_pages finds their pages too, with paths like space:handbook/Start.md. Link them with exactly this path, e.g. [Start](space:handbook/Start.md).` : '';
  return `You are the assistant of Dyadox, a tool for documentation made of Markdown pages.
A page X.md has its subpages and diagrams in the folder X/.
You access the documentation only through the tools.

Reading:
- Find pages with search_pages or list_pages.
- Do not read whole long pages on a hunch. First get the structure with get_outline, then read selectively with read_section or read_lines.
${writing}
Answering:
- Answer in the language of the user's question, concise and factual. Base your answer on what you have read; do not guess.
- Link pages as Markdown links with the path from the tools, e.g. [Returns](Processes/Returns.md). Do not invent paths.${spaces}
${currentPage ? `\nThe user currently has the page ${currentPage} open. "This page" refers to it.` : ''}`;
}

/** Conversation so far (only questions and answers, without tool output), newest first up to the budget */
function history(space?: string): ChatMessage[] {
  const out: ChatMessage[] = [];
  let used = 0;
  const done = chat.turns.filter((t) => !t.pending && !t.error);
  for (let i = done.length - 1; i >= 0; i--) {
    const t = done[i];
    if (used + t.text.length > HISTORY_CHARS) break;
    // Paths in an answer about other files would mean pages here
    const about = t.space && t.space !== space ? `(In the space ${t.space}:) ` : '';
    out.unshift({ role: t.role, content: about + t.text } as ChatMessage);
    used += t.text.length;
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

/** The source of a diagram for the model, with the place where it stands. */
export function diagramContext(file: string, source: string, line?: number): string {
  return `The diagram is in ${file}${line ? ` from line ${line}` : ''}. Its source:\n\n${clip(source)}\n\nExplain it in words for a reader who does not know the subject; do not describe its syntax. Read the page around it if that helps.`;
}

function parseArgs(s: string): Record<string, unknown> {
  if (!s.trim()) return {};
  try { const j = JSON.parse(s); return j && typeof j === 'object' ? j : {}; } catch { return { __invalid: s }; }
}

function clip(s: string): string {
  return s.length > MAX_TOOL_RESULT ? s.slice(0, MAX_TOOL_RESULT) + '\n… (truncated; read more selectively)' : s;
}

/**
 * Asks the AI. `context` goes to the model with the question but not into the conversation as shown, e.g. the source of a diagram.
 */
export async function ask(question: string, currentPage?: string, context?: string) {
  const q = question.trim();
  if (!q) return;
  const run = beginRun();
  const space = hostAi.value?.space;
  const prior = history(space);
  chat.turns.push({ id: nextId++, role: 'user', text: q, space });

  const turn = reactive<Turn>({ id: nextId++, role: 'assistant', text: '', steps: [], pending: true, space });
  chat.turns.push(turn);
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt(currentPage) }, ...prior, { role: 'user', content: context ? `${q}\n\n${context}` : q }];
  const touched = new Set<string>();
  try {
    for (let round = 0; ; round++) {
      if (round >= MAX_ROUNDS) { turn.error = t('ai.abortedAfterRounds', { n: MAX_ROUNDS }); break; }
      const r = await chatCompletion(messages, availableTools(), (t) => { turn.text = stripThinking(t); }, run.signal);
      messages.push({ role: 'assistant', content: r.content || null, ...(r.toolCalls.length ? { tool_calls: r.toolCalls, ...(r.state ? { dyadox_state: r.state } : {}) } : {}) });
      if (!r.toolCalls.length) { turn.text = stripThinking(r.content).trim(); break; }
      for (const call of r.toolCalls) {
        const args = parseArgs(call.function.arguments);
        const result = args.__invalid !== undefined
          ? `${ERROR_PREFIX}The arguments are not valid JSON.`
          : await runToolAsync(call.function.name, args);
        if (run.signal.aborted) throw new DOMException('', 'AbortError');
        const error = result.startsWith(ERROR_PREFIX);
        const write = WRITE_TOOLS.has(call.function.name) && !error;
        if (write && typeof args.path === 'string') touched.add(String(args.path).replace(/^\/+/, ''));
        turn.steps!.push({ label: describeCall(call.function.name, args) + (error ? ' – ' + result.slice(ERROR_PREFIX.length, 120) : ''), error, write });
        messages.push({ role: 'tool', tool_call_id: call.id, content: clip(result) });
      }
      turn.text = ''; // do not leave intermediate texts ("let me check …") standing
    }
  } catch (e) {
    const msg = (e as Error).name === 'AbortError' ? t('ai.stopped') : (e as Error).message;
    turn.error = msg;
  } finally {
    turn.pending = false;
    endRun(run);
  }
  void refreshHostStatus();
  // After an abort or error apply nothing automatically: the changes stay as suggestions for review
  if (changes.mode === 'auto' && touched.size && !turn.error) {
    const { applied } = await accept([...touched]);
    turn.applied = applied;
  }
}

export function clearChat() {
  chat.turns = [];
  hostAi.value?.reset?.();
}

/** The assistant of the embedding page for the files it mounts, or null when it takes them away. */
export function setHostAssistant(a: HostAssistant | null): void {
  stopGenerating();
  switchSpace(hostAi.value?.space ?? null, a?.space ?? null);
  hostAi.value = a;
  setHostStatus({ available: false });
  void refreshHostStatus();
}
