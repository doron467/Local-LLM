import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { Harness, postToOllama } from '../ollama-harness.js';
import type { ChatPayload, Transport } from '../ollama-harness.js';
import { runTool, runBashCommand } from '../tools-runner.js';
import { tools } from '../tools-list.js';
import { parseTextToolCalls } from '../utils.js';
import config from '../config.js';

const workspace: string = process.cwd();
const createdFiles = new Set<string>();
let consoleErrorSpy: jest.SpiedFunction<typeof console.error> | undefined;

async function makeLogDirectory(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'ollama-harness-jest-'));
}

describe('shared harness configuration', () => {
  test('feeds the configured model and system prompt into each request', async () => {
    const transport = jest.fn<Transport>(async () => ({ choices: [{ message: { role: 'assistant', content: 'ok' } }] }));
    const logDir: string = await makeLogDirectory();

    try {
      const harness = new Harness({ transport, logDir });
      await harness.request();

      expect(transport.mock.calls[0]?.[0].model).toBe(config.MODEL);
      expect(transport.mock.calls[0]?.[0].messages[0]?.content).toBe(config.SYSTEM_PROMPT);
      expect(config.ROOT).toBe(workspace);
      expect(config.input).toBe(process.stdin);
      expect(config.output).toBe(process.stdout);
    } finally {
      await fs.rm(logDir, { recursive: true, force: true });
    }
  });

  test('routes chat completions to the configured base URL', async () => {
    const response: { choices: { message: { role: string; content: string } }[] } = {
      choices: [{ message: { role: 'assistant', content: 'ok' } }],
    };
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify(response),
    } as Response);

    try {
      await postToOllama({ model: config.MODEL, messages: [], tools: [], tool_choice: 'auto', stream: true });
      expect(fetchSpy).toHaveBeenCalledWith(
        `${config.BASE_URL}/chat/completions`,
        expect.objectContaining({ method: 'POST' }),
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  test('uses the configured maximum number of tool rounds', async () => {
    const transport = jest.fn<Transport>(async () => ({
      choices: [{
        message: {
          role: 'assistant',
          tool_calls: [{ id: 'unknown-tool', type: 'function', function: { name: 'unknown_tool', arguments: '{}' } }],
        },
      }],
    }));
    const logDir: string = await makeLogDirectory();

    try {
      const harness = new Harness({ transport, logDir });
      await expect(harness.send('Continue calling the unknown tool.')).rejects.toThrow(
        `Stopped after ${config.MAX_TOOL_ROUNDS} consecutive tool-call rounds.`,
      );
      expect(transport).toHaveBeenCalledTimes(config.MAX_TOOL_ROUNDS);
    } finally {
      await fs.rm(logDir, { recursive: true, force: true });
    }
  });
});

beforeEach(() => {
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  consoleErrorSpy?.mockRestore();
  await Promise.all([...createdFiles].map((file) => fs.rm(file, { force: true })));
  createdFiles.clear();
});

describe('tool registration and textual tool-call compatibility', () => {
  test('advertises the Bash command tool with a required command argument', () => {
    const bashTool = tools.find((tool) => tool.function.name === 'run_bash_command');
    if (!bashTool) throw new Error('run_bash_command is not registered.');
    expect(bashTool.function.parameters.required).toEqual(['command']);
    const commandSchema = bashTool.function.parameters.properties.command;
    if (!commandSchema) throw new Error('The Bash tool has no command schema.');
    expect(commandSchema.type).toBe('string');
  });

  test('parses the textual function syntax observed in Ollama responses', () => {
    const response = 'I will inspect the workspace.\n<function=list_files>\n<parameter=path>\n.\n</parameter>\n</function>\n</tool_call>';

    const parsed: ReturnType<typeof parseTextToolCalls> = parseTextToolCalls(response, 3);

    expect(parsed.calls).toHaveLength(1);
    const call = parsed.calls[0];
    if (!call) throw new Error('Expected a parsed list_files call.');
    expect(call.function.name).toBe('list_files');
    expect(JSON.parse(call.function.arguments)).toEqual({ path: '.' });
    expect(parsed.content).toBe('I will inspect the workspace.');
  });

  test('parses JSON inside a textual tool_call block', () => {
    const parsed: ReturnType<typeof parseTextToolCalls> = parseTextToolCalls('<tool_call>{"name":"read_file","arguments":{"file_path":"prime_numbers.c"}}</tool_call>', 4);

    const call = parsed.calls[0];
    if (!call) throw new Error('Expected a parsed read_file call.');
    expect(call.function.name).toBe('read_file');
    expect(JSON.parse(call.function.arguments)).toEqual({ file_path: 'prime_numbers.c' });
  });
});

describe('conversation and tool execution', () => {
  test('keeps earlier user turns in the next API request', async () => {
    const requests: ChatPayload[] = [];
    const transport = jest.fn<Transport>(async (payload) => {
      requests.push(structuredClone(payload));
      const response = requests.length === 1 ? 'Got it.' : 'BLUE-942';
      return { choices: [{ message: { role: 'assistant', content: response } }] };
    });
    const logDir: string = await makeLogDirectory();

    try {
      const harness = new Harness({ transport, logDir });
      await harness.send('My test phrase is BLUE-942. Reply only with Got it.');
      await harness.send('What was my test phrase?');

      const secondRequest = requests[1];
      if (!secondRequest) throw new Error('Expected a second API request.');
      expect(secondRequest.messages).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: 'user', content: expect.stringContaining('BLUE-942') }),
      ]));
    } finally {
      await fs.rm(logDir, { recursive: true, force: true });
    }
  });

  test('executes a structured write_file tool call and returns its result to the model', async () => {
    const filename: string = `.jest-harness-${process.pid}-${Date.now()}.txt`;
    const file: string = path.join(workspace, filename);
    createdFiles.add(file);
    const logDir: string = await makeLogDirectory();
    let round: number = 0;
    const transport = jest.fn<Transport>(async (payload) => {
      round += 1;
      if (round === 1) {
        return {
          choices: [{
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [{
                id: 'write-1',
                type: 'function',
                function: { name: 'write_file', arguments: JSON.stringify({ file_path: filename, content: 'jest-file-content' }) },
              }],
            },
          }],
        };
      }
      expect(payload.messages).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: 'tool', tool_call_id: 'write-1', content: `Wrote ${filename}` }),
      ]));
      return { choices: [{ message: { role: 'assistant', content: 'File written.' } }] };
    });

    try {
      const harness = new Harness({ transport, logDir });
      await expect(harness.send(`Write ${filename}.`)).resolves.toBe('File written.');
      await expect(fs.readFile(file, 'utf8')).resolves.toBe('jest-file-content');
      expect(round).toBe(2);
    } finally {
      await fs.rm(file, { force: true });
      createdFiles.delete(file);
      await fs.rm(logDir, { recursive: true, force: true });
    }
  });

  test('runs Bash in the workspace and reports nonzero status and output streams', async () => {
    const result: string = await runBashCommand("pwd; printf 'out'; printf 'err' >&2; exit 7");

    expect(result).toContain('exit_code=7');
    expect(result).toContain('/workspace');
    expect(result).toContain('stdout:\n/workspace\nout');
    expect(result).toContain('stderr:\nerr');
  });

  test('rejects file-tool paths that escape the workspace', async () => {
    await expect(runTool('read_file', { file_path: '../outside.txt' })).rejects.toThrow('outside the harness workspace');
  });
});
