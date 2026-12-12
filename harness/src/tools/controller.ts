

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execFileAsync = promisify(execFile);

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { WORKSPACE_ROOT } from '../shared/constants.js';

function resolveInsideRoot(value: string = '.') {
  const full = path.resolve(WORKSPACE_ROOT, value);
  if (full !== WORKSPACE_ROOT && !full.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error('Path is outside the harness workspace.');
  }
  return full;
}

export async function runBashCommand(command: string): Promise<string> {
  if (typeof command !== 'string') throw new Error('command must be a string.');
  const commandEnv = { ...process.env };
  // The model can ask Bash to print its environment; keep the host bridge
  // credential available only to the MCP transport process.
  delete commandEnv.ROBLOX_MCP_BRIDGE_TOKEN;
  try {
    const result = await execFileAsync('bash', ['-c', command], {
      cwd: WORKSPACE_ROOT,
      env: commandEnv,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
      timeout: 120_000,
    });
    return `exit_code=0\nstdout:\n${result.stdout || '(empty)'}\nstderr:\n${result.stderr || '(empty)'}`;
  } catch (error) {
    const commandError = error as { code?: number | string; stdout?: string; stderr?: string; message?: string };
    const exitCode = typeof commandError.code === 'number' ? commandError.code : (commandError.code || 'unknown');
    return `exit_code=${exitCode}\nstdout:\n${commandError.stdout || '(empty)'}\nstderr:\n${commandError.stderr || commandError.message || '(empty)'}`;
  }
}

export async function runTool(name: string, args: Record<string, any>): Promise<string> {
  if (name === 'list_files') {
    const dir = resolveInsideRoot(args.path);
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries.map((entry) => `${entry.isDirectory() ? 'dir ' : 'file'} ${path.relative(WORKSPACE_ROOT, path.join(dir, entry.name))}`).join('\n') || '(empty directory)';
  }
  if (name === 'read_file') return await fs.readFile(resolveInsideRoot(args.file_path), 'utf8');
  if (name === 'write_file') {
    const file = resolveInsideRoot(args.file_path);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, args.content, 'utf8');
    return `Wrote ${path.relative(WORKSPACE_ROOT, file)}`;
  }
  if (name === 'run_bash_command') return await runBashCommand(args.command);
  throw new Error(`Unknown tool: ${name}`);
}

