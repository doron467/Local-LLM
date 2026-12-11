import * as path from 'node:path';

export const input = process.stdin;
export const output = process.stdout;
export const MODEL = process.env.STRATA_MODEL || process.env.OLLAMA_MODEL || 'qwen4-35b-a3b-compact';
export const BASE_URL = (process.env.STRATA_BASE_URL || process.env.OLLAMA_BASE_URL || 'http://ollama-gateway:8080/v1').replace(/\/$/, '');
export const API_KEY = process.env.STRATA_API_KEY || process.env.OLLAMA_API_KEY || 'strata';
export const ROOT = path.resolve("/workspace");

export const MAX_TOOL_ROUNDS = 10;
export const SYSTEM_PROMPT = `You are a coding assistant. Use run_bash_command for Bash commands. Use roblox_ tools to inspect or modify the currently connected Roblox Studio project (and don't forget to use the roblox_ prefix for all of these tools) (search asset is only for searching roblox items on the toolbox store, avoid calling it unncessarily). The workspace root is ${ROOT}.`;

const config = { input, output, MODEL, BASE_URL, API_KEY, ROOT, MAX_TOOL_ROUNDS, SYSTEM_PROMPT };
export default config;
