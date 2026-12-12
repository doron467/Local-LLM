import type { ToolCall } from '../tools/types.js';

export type ChatPayload = {
  model: string;
  messages: any[];
  tools: unknown[];
  tool_choice: string;
  stream: boolean;
  reasoning_budget_tokens: number;
};

export type ChatMessage = {
  role: string;
  content: string | null;
  tool_calls?: ToolCall[];
  [key: string]: any;
};

export type TextChannel = 'content' | 'reasoning';
export type TextDelta = (text: string, channel?: TextChannel) => void;
export type Transport = (payload: ChatPayload, onTextDelta?: TextDelta) => Promise<any>;
