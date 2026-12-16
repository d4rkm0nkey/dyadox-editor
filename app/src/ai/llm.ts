// Connection to the user's own AI (OpenAI compatible), via the local server (server/aiApi.ts).
// Dyadox does not ship a model itself.
import { serviceUrl } from '../core/backend';
import { reactive } from 'vue';
import { t } from '../core/i18n';

export interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface ToolSpec { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }

// The hint is translated when read (getter), not at module load: this module may also be loaded outside the browser.
export const PRESETS = [
  { label: 'Ollama', baseUrl: 'http://localhost:11434/v1', get hint() { return t('ai.presetOllamaHint'); } },
  { label: 'LM Studio', baseUrl: 'http://localhost:1234/v1', get hint() { return t('ai.presetLmStudioHint'); } },
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', get hint() { return t('ai.presetOpenAiHint'); } },
];

export const conn = reactive({
  loaded: false,
  baseUrl: '',
  model: '',
  hasKey: false,
  /** Location of the settings file (for information) */
  path: '',
  generating: false,
});

export function connected(): boolean {
  return !!conn.baseUrl && !!conn.model;
}

/** Address of the AI service of the local server; without one (e.g. an embedding page without AI) AI is off. */
function aiUrl(path: string): string {
  const url = serviceUrl(path);
  if (!url) throw new Error(t('ai.unavailable'));
  return url;
}

async function json<T>(r: Response): Promise<T> {
  const j = await r.json().catch(() => ({ error: `${r.status} ${r.statusText}` }));
  if (!r.ok) throw new Error(j.error ?? `${r.status} ${r.statusText}`);
  return j as T;
}

export async function loadConfig() {
  const j = await json<{ baseUrl: string; model: string; hasKey: boolean; path: string }>(await fetch(aiUrl('/api/ai/config')));
  Object.assign(conn, j, { loaded: true });
}

/** apiKey: undefined = leave unchanged, '' = delete */
export async function saveConfig(c: { baseUrl: string; model: string; apiKey?: string }) {
  const j = await json<{ baseUrl: string; model: string; hasKey: boolean; path: string }>(
    await fetch(aiUrl('/api/ai/config'), { method: 'PUT', body: JSON.stringify(c) }));
  Object.assign(conn, j, { loaded: true });
}

export async function listModels(): Promise<string[]> {
  return (await json<{ models: string[] }>(await fetch(aiUrl('/api/ai/models')))).models;
}

let ctrl: AbortController | null = null;

export function stopGenerating() {
  ctrl?.abort();
}

export interface Completion { content: string; toolCalls: ToolCall[] }

/**
 * A request to the AI. Streams the text (onText gets the whole text so far) and collects tool calls.
 * If the service answers without a stream (some proxies), the whole answer is read at once.
 */
export async function chatCompletion(messages: ChatMessage[], tools: ToolSpec[], onText: (t: string) => void): Promise<Completion> {
  ctrl = new AbortController();
  conn.generating = true;
  try {
    const r = await fetch(aiUrl('/api/ai/chat'), {
      method: 'POST',
      body: JSON.stringify({ messages, tools, stream: true, temperature: 0.2 }),
      signal: ctrl.signal,
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `${r.status} ${r.statusText}`);
    if (!(r.headers.get('content-type') ?? '').includes('event-stream')) {
      const j = await r.json();
      const m = j.choices?.[0]?.message ?? {};
      onText(m.content ?? '');
      return { content: m.content ?? '', toolCalls: m.tool_calls ?? [] };
    }
    return await readStream(r.body!, onText);
  } finally {
    conn.generating = false;
    ctrl = null;
  }
}

interface Delta { content?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] }

async function readStream(body: ReadableStream<Uint8Array>, onText: (t: string) => void): Promise<Completion> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let content = '';
  const calls: ToolCall[] = [];
  const handle = (data: string) => {
    if (data === '[DONE]') return;
    let j: { choices?: { delta?: Delta }[]; error?: { message?: string } };
    try { j = JSON.parse(data); } catch { return; }
    if (j.error) throw new Error(j.error.message ?? t('ai.llmError'));
    const d = j.choices?.[0]?.delta;
    if (!d) return;
    if (d.content) { content += d.content; onText(content); }
    for (const tc of d.tool_calls ?? []) {
      const i = tc.index ?? calls.length;
      calls[i] ??= { id: '', type: 'function', function: { name: '', arguments: '' } };
      if (tc.id) calls[i].id = tc.id;
      if (tc.function?.name) calls[i].function.name += tc.function.name;
      if (tc.function?.arguments) calls[i].function.arguments += tc.function.arguments;
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line.startsWith('data:')) handle(line.slice(5).trim());
    }
  }
  if (buf.trim().startsWith('data:')) handle(buf.trim().slice(5).trim());
  const toolCalls = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${i}` }));
  return { content, toolCalls };
}
