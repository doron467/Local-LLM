import { API_KEY, BASE_URL } from './constants.js';
import { parseSseData } from './sse.js';
import type { ChatMessage, ChatPayload, TextDelta } from './types.js';
export async function postToStrata(payload: ChatPayload, onTextDelta?: TextDelta): Promise<any> {
  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Strata returned HTTP ${response.status}: ${body.slice(0, 1200)}`);
  }

  if (response.headers?.get('content-type')?.includes('application/json')) {
    return response.json();
  }

  // Keep compatibility with simple non-streaming test transports and servers.
  if (!response.body) return JSON.parse(await response.text());

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let content = '';
  let reasoningContent = '';
  let finishReason: string | null = null;
  let usage: unknown;
  let timings: unknown;
  const calls = new Map<number, { id: string; type: 'function'; function: { name: string; arguments: string } }>();

  const consumeLine = (line: string) => {
    if (!line.startsWith('data:')) return;
    const chunk = parseSseData(line.slice(5).trim());
    // Strata sends usage and timing stats on the final SSE chunk, which may
    // carry no choices. Capture these before looking for a choice.
    if (chunk?.usage !== undefined) usage = chunk.usage;
    if (chunk?.timings !== undefined) timings = chunk.timings;
    const choice = chunk?.choices?.[0];
    if (!choice) return;
    const delta = choice.delta || {};
    if (typeof delta.reasoning_content === 'string') {
      reasoningContent += delta.reasoning_content;
      onTextDelta?.(delta.reasoning_content, 'reasoning');
    }
    if (typeof delta.content === 'string') {
      content += delta.content;
      onTextDelta?.(delta.content, 'content');
    }
    for (const part of delta.tool_calls || []) {
      // The OpenAI stream format supplies an index. If a compatible server omits
      // it, keep the fragments together as the single active call (index 0).
      const index = Number.isInteger(part.index) && part.index >= 0 ? part.index : 0;
      const current = calls.get(index) || { id: '', type: 'function' as const, function: { name: '', arguments: '' } };
      if (typeof part.id === 'string' && !current.id) current.id = part.id;
      if (part.type) current.type = part.type;
      if (typeof part.function?.name === 'string') current.function.name += part.function.name;
      if (typeof part.function?.arguments === 'string') current.function.arguments += part.function.arguments;
      calls.set(index, current);
    }
    if (choice.finish_reason) finishReason = choice.finish_reason;
  };

  const consumeText = (text: string, final = false) => {
    if (final) {
      pending += text;
      if (pending) consumeLine(pending);
      pending = '';
      return;
    }
    pending += text;
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() || '';
    for (const line of lines) consumeLine(line);
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    consumeText(decoder.decode(value, { stream: true }));
  }
  consumeText(decoder.decode(), true);

  const message: ChatMessage = { role: 'assistant', content: content || null };
  if (reasoningContent) message.reasoning_content = reasoningContent;
  if (calls.size) message.tool_calls = [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call);
  return {
    choices: [{ message, finish_reason: finishReason }],
    ...(usage !== undefined ? { usage } : {}),
    ...(timings !== undefined ? { timings } : {}),
  };
}
