// Flow of a question: the user's AI gets the tools and calls them until it answers.
// Without a connected AI the panel only shows matching pages (search runs locally).
import { reactive } from 'vue';
import { t } from '../core/i18n';
import { TOOLS, runTool, describeCall, searchPages, WRITE_TOOLS, ERROR_PREFIX } from './tools';
import { chatCompletion, connected, type ChatMessage } from './llm';
import { changes, accept } from './changes';
import { stripThinking } from './links';
import type { Hit } from './search';

export interface Step { label: string; error?: boolean; write?: boolean }

export interface Turn {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  /** Tool calls of the AI (for traceability) */
  steps?: Step[];
  /** Answer without AI: pages found */
  sources?: Hit[];
  pending?: boolean;
  error?: string;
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
  return `You are the assistant of SuperDoc, a tool for documentation made of Markdown pages.
A page X.md has its subpages and diagrams in the folder X/.
You access the documentation only through the tools.

Reading:
- Find pages with search_pages or list_pages.
- Do not read whole long pages on a hunch. First get the structure with get_outline, then read selectively with read_section or read_lines.

Changing (only when the user asks for it):
- Change as little as possible. For one place: replace_text with exactly copied, unique text (without line numbers). To rewrite a section: replace_section. To add: insert_text. New page: create_page.
- Read the place before changing it. Keep the style, language and formatting of the page. Component tags such as <flow> or <card> and links stay unchanged unless the user wants otherwise.
- ${mode}
- At the end, say briefly what you changed.

Answering:
- Answer in the language of the user's question, concise and factual. Base your answer on what you have read; do not guess.
- Link pages as Markdown links with the path from the tools, e.g. [Returns](Processes/Returns.md). Do not invent paths.
${currentPage ? `\nThe user currently has the page ${currentPage} open. "This page" refers to it.` : ''}`;
}

/** Conversation so far (only questions and answers, without tool output), newest first up to the budget */
function history(): ChatMessage[] {
  const out: ChatMessage[] = [];
  let used = 0;
  const done = chat.turns.filter((t) => !t.pending && !t.error && (t.role === 'user' || !t.sources));
  for (let i = done.length - 1; i >= 0; i--) {
    const t = done[i];
    if (used + t.text.length > HISTORY_CHARS) break;
    out.unshift({ role: t.role, content: t.text } as ChatMessage);
    used += t.text.length;
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

function parseArgs(s: string): Record<string, unknown> {
  if (!s.trim()) return {};
  try { const j = JSON.parse(s); return j && typeof j === 'object' ? j : {}; } catch { return { __invalid: s }; }
}

function clip(s: string): string {
  return s.length > MAX_TOOL_RESULT ? s.slice(0, MAX_TOOL_RESULT) + '\n… (truncated; read more selectively)' : s;
}

export async function ask(question: string, currentPage?: string) {
  const q = question.trim();
  if (!q) return;
  const prior = history();
  chat.turns.push({ id: nextId++, role: 'user', text: q });

  if (!connected()) {
    const hits = searchPages(q, 5);
    chat.turns.push({
      id: nextId++, role: 'assistant', sources: hits,
      text: hits.length ? t('ai.noAiHits') : t('ai.noAiNoHits'),
    });
    return;
  }

  const turn = reactive<Turn>({ id: nextId++, role: 'assistant', text: '', steps: [], pending: true });
  chat.turns.push(turn);
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt(currentPage) }, ...prior, { role: 'user', content: q }];
  const touched = new Set<string>();
  try {
    for (let round = 0; ; round++) {
      if (round >= MAX_ROUNDS) { turn.error = t('ai.abortedAfterRounds', { n: MAX_ROUNDS }); break; }
      const r = await chatCompletion(messages, TOOLS, (t) => { turn.text = stripThinking(t); });
      messages.push({ role: 'assistant', content: r.content || null, ...(r.toolCalls.length ? { tool_calls: r.toolCalls } : {}) });
      if (!r.toolCalls.length) { turn.text = stripThinking(r.content).trim(); break; }
      for (const call of r.toolCalls) {
        const args = parseArgs(call.function.arguments);
        const result = args.__invalid !== undefined
          ? `${ERROR_PREFIX}The arguments are not valid JSON.`
          : runTool(call.function.name, args);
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
  }
  // After an abort or error apply nothing automatically: the changes stay as suggestions for review
  if (changes.mode === 'auto' && touched.size && !turn.error) {
    const { applied } = await accept([...touched]);
    turn.applied = applied;
  }
}

export function clearChat() {
  chat.turns = [];
}
