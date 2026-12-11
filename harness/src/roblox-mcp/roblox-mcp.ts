import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { ROBLOX_TOOL_BLACKLIST_SET } from './constants.js';

type McpTool = { name: string; description?: string; inputSchema: Record<string, unknown> };
type OpenAiTool = { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } };
type PendingRequest = { resolve: (value: any) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };

export class RobloxMcpTools {
  private child?: ChildProcessWithoutNullStreams | undefined;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly nameMap = new Map<string, string>();
  private nextId = 1;

  get enabled(): boolean { return Boolean(process.env.ROBLOX_MCP_BRIDGE_TOKEN); }

  async connect(): Promise<OpenAiTool[]> {
    if (!this.enabled) return [];
    const shim = fileURLToPath(new URL('./roblox-mcp-stdio-bridge.js', import.meta.url));
    const child = spawn(process.execPath, [shim], { stdio: ['pipe', 'pipe', 'pipe'], env: process.env });
    this.child = child;
    const lines = createInterface({ input: child.stdout });
    child.stderr.pipe(process.stderr);
    lines.on('line', (line) => this.handleLine(line));
    child.stdin.on('error', (error) => this.failAll(error));
    child.once('error', (error) => this.failAll(error));
    child.once('exit', (code, signal) => this.failAll(new Error(`Roblox MCP bridge process exited (code=${code}, signal=${signal}).`)));

    await this.request('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'ollama-harness', version: '1.0.0' },
    });
    this.notify('notifications/initialized', {});
    const result = await this.request('tools/list', {}) as { tools?: McpTool[] };
    const tools = (result.tools || []).flatMap<OpenAiTool>((tool) => {
      const exposedName = `roblox_${tool.name.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      if (ROBLOX_TOOL_BLACKLIST_SET.has(exposedName)) return [];
      if (this.nameMap.has(exposedName)) throw new Error(`Roblox MCP tool name collision after prefixing: ${tool.name}`);
      this.nameMap.set(exposedName, tool.name);
      return [{
        type: 'function',
        function: {
          name: exposedName,
          description: tool.description || `Roblox Studio MCP tool ${tool.name}`,
          parameters: tool.inputSchema,
        },
      }];
    });
    console.log(`Roblox MCP tools: ${tools.length} exposed, ${ROBLOX_TOOL_BLACKLIST_SET.size} blacklisted.`);
    return tools;
  }

  async call(exposedName: string, args: Record<string, unknown>): Promise<string> {
    const name = this.nameMap.get(exposedName);
    if (!name) throw new Error(`Unknown Roblox MCP tool: ${exposedName}`);
    const result = await this.request('tools/call', { name, arguments: args }) as {
      content?: Array<{ type: string; text?: string; [key: string]: unknown }>;
      structuredContent?: unknown;
      isError?: boolean;
    };
    const content = (result.content || []).map((item) => item.type === 'text' ? item.text || '' : JSON.stringify(item));
    if (result.structuredContent !== undefined) content.push(JSON.stringify(result.structuredContent));
    return `${result.isError ? 'MCP tool error: ' : ''}${content.join('\n') || '(empty result)'}`;
  }

  async close(): Promise<void> {
    const child = this.child;
    this.child = undefined;
    if (!child) return;
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 1500);
    timer.unref();
  }

  private request(method: string, params: unknown): Promise<unknown> {
    const child = this.child;
    if (!child || child.killed) return Promise.reject(new Error('Roblox MCP bridge is not running.'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out waiting for Roblox MCP ${method}.`));
      }, 120_000);
      this.pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`, (error) => {
        if (error) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(error);
        }
      });
    });
  }

  private notify(method: string, params: unknown): void {
    this.child?.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  private handleLine(line: string): void {
    let message: { id?: number; result?: unknown; error?: { code?: number; message?: string } };
    try { message = JSON.parse(line); } catch { return; }
    if (typeof message.id !== 'number') return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(message.id);
    if (message.error) pending.reject(new Error(`Roblox MCP error ${message.error.code ?? ''}: ${message.error.message ?? 'unknown error'}`));
    else pending.resolve(message.result);
  }

  private failAll(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}
