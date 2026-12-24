// The assistant of a page that embeds the editor (lib.ts, MountOptions.assistant): it brings the connection to a model,
// a search over its other documentation and their pages. The conversation, the tools, the suggestions and the panel stay
// the editor's. Without it the local server (server/aiApi.ts) connects the person's own AI.
import { reactive, shallowRef } from 'vue';
import { serviceUrl } from '../core/backend';
import type { ChatMessage, ToolSpec } from './llm';

/** Whether the assistant can be used right now. */
export interface HostAssistantStatus {
  available: boolean;
  /** Which AI answers, e.g. `Ollama · qwen3:32b`. */
  label?: string;
  /** Below the input, e.g. how much of a daily limit is left. */
  note?: string;
  /** Why it is not available. Without a reason the editor shows no trace of the assistant. */
  reason?: string;
}

/** A page of another documentation; `path` starts with `space:`, as in links between them (`space:handbook/Start.md`). */
export interface HostPageHit { path: string; title: string; heading?: string; text: string }

export interface HostAssistant {
  /** Names the mounted files among those the page mounts one after the other. The conversation goes on in the next
   *  ones; links in an answer lead to the files it was about, and suggestions wait for them. */
  space: string;
  status(): Promise<HostAssistantStatus>;
  /** Asks the model. Resolves with an OpenAI-compatible stream of events; anything else is an error with a text for the person. */
  chat(body: { messages: ChatMessage[]; tools: ToolSpec[] }, signal: AbortSignal): Promise<Response>;
  /** Hits in the page's other documentation. */
  search?(query: string, limit: number): Promise<HostPageHit[]>;
  /** Text of a page of another documentation (`space:…`), null if there is none for the person. */
  read?(path: string): Promise<string | null>;
  /** Text for an error in the middle of the stream. */
  errorText?(error: { message?: string; code?: string }): string;
  /** The person began a new conversation. */
  reset?(): void;
}

export const hostAi = shallowRef<HostAssistant | null>(null);
export const hostStatus = reactive<HostAssistantStatus>({ available: false });

export function setHostStatus(s: HostAssistantStatus): void {
  Object.assign(hostStatus, { label: undefined, note: undefined, reason: undefined }, s);
}

export async function refreshHostStatus(): Promise<void> {
  const asked = hostAi.value;
  if (!asked) return;
  try {
    const s = await asked.status();
    if (hostAi.value === asked) setHostStatus(s);
  } catch { /* keeps what was known; the next question says what is wrong */ }
}

/** The assistant has a place in the interface: it can be used, set up, or says why it cannot. */
export function assistantShown(): boolean {
  return hostAi.value ? hostStatus.available || !!hostStatus.reason : !!serviceUrl('/api/ai/config');
}

/** Path of a page of another documentation of the embedding page. */
export const isForeign = (path: string): boolean => /^space:/i.test(path);
