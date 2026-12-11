import * as path from 'node:path';

export const input = process.stdin;
export const output = process.stdout;
export const MODEL = process.env.OLLAMA_MODEL || 'qwen3-coder:30b';
export const BASE_URL = (process.env.OLLAMA_BASE_URL || 'http://ollama-gateway:11434/v1').replace(/\/$/, '');
export const ROOT = path.resolve("/workspace");

export const MAX_TOOL_ROUNDS = 10;
export const SYSTEM_PROMPT = `You are a coding assistant. Use the provided file tools for workspace changes and run_bash_command for Bash commands. Use roblox_ tools to inspect or modify the currently connected Roblox Studio project. The workspace root is ${ROOT}.`;

const config = { input, output, MODEL, BASE_URL, ROOT, MAX_TOOL_ROUNDS, SYSTEM_PROMPT };
export default config;
