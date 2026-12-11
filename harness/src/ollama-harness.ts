#!/usr/bin/env node
// Minimal streaming OpenAI-compatible Strata coding harness.

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { input, output, MODEL, BASE_URL, API_KEY, ROOT, SYSTEM_PROMPT } from './config.js';
import { tools } from './tools-list.js';
import { runTool } from './tools-runner.js';
import { RobloxMcpTools } from './roblox-mcp/roblox-mcp.js';
import { parseSseData, parseTextToolCalls } from './utils.js';
import type { ToolCall } from './utils.js';

const LOG_DIR = path.join(ROOT, '.ollama-harness-logs');
const SESSION_LOG_DIR = path.join(LOG_DIR, `session-${new Date().toISOString().replace(/[:.]/g, '-')}`);

export type ChatPayload = { model: string; messages: any[]; tools: unknown[]; tool_choice: string; stream: boolean };
type ChatMessage = { role: string; content: string | null; tool_calls?: ToolCall[]; [key: string]: any };
type TextDelta = (text: string, channel?: 'content' | 'reasoning') => void;
export type Transport = (payload: ChatPayload, onTextDelta?: TextDelta) => Promise<any>;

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

// Retain the old export for existing tests and callers using this harness API.
export const postToOllama = postToStrata;

export class Harness {
  private readonly transport: Transport;
  private readonly logDir: string;
  readonly messages: any[];
  private readonly roblox = new RobloxMcpTools();
  private activeTools: unknown[] = [...tools];
  private requestNumber = 0;
  private showReasoning = false;

  constructor({ transport = postToStrata, logDir = SESSION_LOG_DIR }: { transport?: Transport; logDir?: string } = {}) {
    this.transport = transport;
    this.logDir = logDir;
    this.messages = [{ role: 'system', content: SYSTEM_PROMPT }];
  }

  async connectRoblox(): Promise<void> {
    const robloxTools = await this.roblox.connect();
    this.activeTools = [...tools, ...robloxTools];
    if (robloxTools.length) console.log(`Connected to Roblox Studio MCP (${robloxTools.length} tools).`);
  }

  async close(): Promise<void> {
    await this.roblox.close();
  }

  toggleReasoning(): boolean {
    this.showReasoning = !this.showReasoning;
    return this.showReasoning;
  }

  async request(onTextDelta?: TextDelta): Promise<{ message: ChatMessage; streamed: boolean }> {
    const payload: ChatPayload = { model: MODEL, messages: this.messages, tools: this.activeTools, tool_choice: 'auto', stream: true };
    this.requestNumber += 1;
    await fs.mkdir(this.logDir, { recursive: true });
    const requestId = String(this.requestNumber).padStart(3, '0');
    await fs.writeFile(path.join(this.logDir, `request-${requestId}.json`), JSON.stringify(payload, null, 2), 'utf8');
    let streamed = false;
    const result = await this.transport(payload, (text, channel = 'content') => {
      streamed = true;
      if (channel !== 'reasoning' || this.showReasoning) onTextDelta?.(text, channel);
    });
    await fs.writeFile(path.join(this.logDir, `response-${requestId}.json`), JSON.stringify(result, null, 2), 'utf8');
    const message = result?.choices?.[0]?.message as ChatMessage | undefined;
    if (!message) throw new Error(`Unexpected chat completion response: ${JSON.stringify(result).slice(0, 1200)}`);
    return { message, streamed };
  }

  async send(userText: string, onTextDelta?: TextDelta): Promise<string> {
    this.messages.push({ role: 'user', content: userText });
    while (true) {
      const { message: assistant, streamed } = await this.request(onTextDelta);
      if (!streamed && assistant.content) onTextDelta?.(assistant.content, 'content');
      const parsed = assistant.tool_calls?.length
        ? { calls: assistant.tool_calls, content: assistant.content || '' }
        : parseTextToolCalls(assistant.content, this.requestNumber);
      const calls = parsed.calls;
      if (calls.length === 0 && /<tool_call>|<function=/.test(assistant.content || '')) {
        console.error(`[tool parse] Response ${String(this.requestNumber).padStart(3, '0')} contains a tool-call marker but no complete invocation could be parsed; see response-${String(this.requestNumber).padStart(3, '0')}.json.`);
      }
      this.messages.push(calls.length
        ? { ...assistant, content: parsed.content || null, tool_calls: calls }
        : assistant);
      if (calls.length === 0) return assistant.content || '';

      for (const call of calls) {
        const name = call.function?.name;
        const rawArgs = call.function?.arguments;
        let displayArgs: unknown = rawArgs;
        try { if (typeof rawArgs === 'string') displayArgs = JSON.parse(rawArgs); } catch { /* retain malformed raw arguments for diagnosis */ }
        const serializedArgs = JSON.stringify(displayArgs) ?? 'null';
        console.error(`\n[tool] ${name || '(missing name)'} ${serializedArgs}\n`);

        let outputText: string;
        let failed = false;
        try {
          if (typeof name !== 'string') throw new Error('Tool call must include function.name.');
          const args = typeof rawArgs === 'string' ? JSON.parse(rawArgs) : rawArgs;
          if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Tool call arguments must be a JSON object.');
          outputText = String(name.startsWith('roblox_')
            ? await this.roblox.call(name, args)
            : await runTool(name, args));
        } catch (error) {
          failed = true;
          const message = error instanceof Error ? error.message : String(error);
          outputText = `Tool error: ${message}`;
        }

        this.messages.push({ role: 'tool', tool_call_id: call.id || 'invalid-call', content: outputText });
        const logEntry = {
          timestamp: new Date().toISOString(),
          request: this.requestNumber,
          tool: name || null,
          arguments: displayArgs,
          failed,
          result: outputText,
        };
        await fs.appendFile(path.join(this.logDir, 'tool-calls.jsonl'), `${JSON.stringify(logEntry)}\n`, 'utf8');

        /* prints tool results
        const previewLimit = 2000;
        const preview = outputText.length > previewLimit
          ? `${outputText.slice(0, previewLimit)}\n… [truncated in terminal; full result saved in tool-calls.jsonl]`
          : outputText;
        console.error(`[tool result] ${name || '(missing name)'}${failed ? ' (error)' : ''}\n${preview || '(empty)'}`);
        */  
      }
    }
  }
}

async function main(): Promise<void> {
  console.log(`Strata harness | model=${MODEL} | endpoint=${BASE_URL} | workspace=${ROOT}`);
  console.log('Commands: /reset clears this conversation; /reasoning toggles live reasoning display; /exit quits. Requests, responses, and tool calls are logged under .ollama-harness-logs/.');
  const rl = createInterface({ input, output });
  const harness = new Harness();
  try {
    await harness.connectRoblox();
    if (input.isTTY) output.write('\nYou> ');
    for await (const line of rl) {
      if (line.trim() === '/exit') break;
      if (line.trim() === '/reset') {
        harness.messages.splice(1);
        console.log('Conversation reset.');
        if (input.isTTY) output.write('\nYou> ');
        continue;
      }
      if (line.trim() === '/reasoning') {
        console.log(`Live reasoning display ${harness.toggleReasoning() ? 'enabled' : 'disabled'}.`);
        if (input.isTTY) output.write('\nYou> ');
        continue;
      }
      if (!line.trim()) {
        if (input.isTTY) output.write('\nYou> ');
        continue;
      }
      let started = false;
      try {
        let channel: 'content' | 'reasoning' | undefined;
        const answer = await harness.send(line, (delta, deltaChannel = 'content') => {
          if (!started || channel !== deltaChannel) {
            output.write(`\n${deltaChannel === 'reasoning' ? 'Thinking> ' : 'Assistant> '}`);
            started = true;
            channel = deltaChannel;
          }
          output.write(delta);
        });
        if (!started && answer) output.write(`\nAssistant> ${answer}`);
        if (started || answer) output.write('\n');
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`\nRequest failed: ${message}`);
      }
      if (input.isTTY) output.write('\nYou> ');
    }
  } finally {
    rl.close();
    await harness.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
}
