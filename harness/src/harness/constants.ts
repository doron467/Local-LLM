import * as path from 'node:path';
import { WORKSPACE_ROOT } from '../shared/constants.js';

export const input = process.stdin;
export const output = process.stdout;
export const MODEL = /*process.env.STRATA_MODEL || process.env.OLLAMA_MODEL ||*/ 'qwen4-35b-a3b-balanced';
export const BASE_URL = (process.env.STRATA_BASE_URL || process.env.OLLAMA_BASE_URL || 'http://ollama-gateway:8080/v1').replace(/\/$/, '');
export const API_KEY = process.env.STRATA_API_KEY || process.env.OLLAMA_API_KEY || 'strata';
export const ROOT = WORKSPACE_ROOT;
const configuredReasoningBudget = 10000;//Number(process.env.STRATA_REASONING_BUDGET_TOKENS ?? 1024);
if (!Number.isInteger(configuredReasoningBudget) || configuredReasoningBudget < 0) {
  throw new Error('STRATA_REASONING_BUDGET_TOKENS must be a non-negative integer.');
}
export const REASONING_BUDGET_TOKENS = configuredReasoningBudget;
export const LOG_DIR = path.join(ROOT, '.ollama-harness-logs');
export const SESSION_LOG_DIR = path.join(LOG_DIR, `session-${new Date().toISOString().replace(/[:.]/g, '-')}`);

export const SYSTEM_PROMPT = `You are a coding assistant. Use run_bash_command for Bash commands. Use roblox_ tools to inspect or modify the currently connected Roblox Studio project (and don't forget to use the roblox_ prefix for all of these tools) (search asset is only for searching roblox items on the toolbox store, avoid calling it unncessarily). The workspace root is ${ROOT}.`;

const config = { input, output, MODEL, BASE_URL, API_KEY, ROOT, SYSTEM_PROMPT, REASONING_BUDGET_TOKENS };
export default config;
