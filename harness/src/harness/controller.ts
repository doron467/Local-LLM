#!/usr/bin/env node
// Minimal streaming OpenAI-compatible Strata coding harness.

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { MODEL, ROOT, SESSION_LOG_DIR, SYSTEM_PROMPT, REASONING_BUDGET_TOKENS } from './constants.js';
import { postToStrata } from './client.js';
import { TOOL_DEFINITIONS } from '../tools/constants.js';
import { runTool } from '../tools/controller.js';
import { parseTextToolCalls } from '../tools/parser.js';
import { RobloxMcpController } from '../roblox-mcp/controller.js';
import type { ToolCall } from '../tools/types.js';
import type { ChatMessage, ChatPayload, TextDelta, Transport } from './types.js';

export class Harness {
  private readonly transport: Transport;
  private readonly logDir: string;
  readonly messages: any[];
  private readonly roblox = new RobloxMcpController();
  private activeTools: unknown[] = [...TOOL_DEFINITIONS];
  private requestNumber = 0;
  private showReasoning = false;

  constructor({ transport = postToStrata, logDir = SESSION_LOG_DIR }: { transport?: Transport; logDir?: string } = {}) {
    this.transport = transport;
    this.logDir = logDir;
    this.messages = [{ role: 'system', content: SYSTEM_PROMPT }];
  }

  async connectRoblox(): Promise<void> {
    const robloxTools = await this.roblox.connect();
    this.activeTools = [...TOOL_DEFINITIONS, ...robloxTools];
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
    const payload: ChatPayload = {
      model: MODEL,
      messages: this.messages,
      tools: this.activeTools,
      tool_choice: 'auto',
      stream: true,
      reasoning_budget_tokens: REASONING_BUDGET_TOKENS,
    };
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

