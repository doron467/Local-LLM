export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export function parseSseData(data: string): any | undefined {
  if (!data || data === '[DONE]') return undefined;
  try {
    return JSON.parse(data);
  } catch {
    return undefined;
  }
}

function parseJsonToolCall(block: string): { name: string; args: Record<string, unknown> } | undefined {
  try {
    const value: unknown = JSON.parse(block);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;

    const call = value as Record<string, unknown>;
    const fn = call.function !== null && typeof call.function === 'object' && !Array.isArray(call.function)
      ? call.function as Record<string, unknown>
      : undefined;
    const name = typeof call.name === 'string' ? call.name : fn?.name;
    if (typeof name !== 'string') return undefined;

    const rawArgs = call.arguments ?? fn?.arguments ?? {};
    const args: unknown = typeof rawArgs === 'string' ? JSON.parse(rawArgs) : rawArgs;
    if (args === null || typeof args !== 'object' || Array.isArray(args)) return undefined;
    return { name, args: args as Record<string, unknown> };
  } catch {
    return undefined;
  }
}

function decodeMarkupValue(value: string): string {
  return value.replace(/&(?:lt|gt|amp|quot|apos);/g, (entity) => ({
    '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&apos;': "'",
  })[entity] ?? entity);
}

// Some local Qwen/Ollama combinations return the trained textual tool syntax
// in message.content instead of the OpenAI message.tool_calls field.
export function parseTextToolCalls(content: string | null | undefined, requestNumber: number): { calls: ToolCall[]; content: string } {
  const calls: ToolCall[] = [];
  let cleaned = content || '';
  const addCall = (name: string, args: unknown) => calls.push({
    id: `text-call-${requestNumber}-${calls.length + 1}`,
    type: 'function',
    function: { name, arguments: JSON.stringify(args) ?? 'null' },
  });

  cleaned = cleaned.replace(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g, (whole, block: string) => {
    const call = parseJsonToolCall(block);
    if (!call) return whole;
    addCall(call.name, call.args);
    return '';
  });

  cleaned = cleaned.replace(/<function=([\w-]+)>([\s\S]*?)<\/function>/g, (whole, name, block) => {
    const args: Record<string, string> = {};
    const parameter = /<parameter=([\w-]+)>([\s\S]*?)<\/parameter>/g;
    let match;
    while ((match = parameter.exec(block)) !== null) {
      const [, key, value] = match;
      if (key !== undefined && value !== undefined) args[key] = decodeMarkupValue(value.trim());
    }
    if (Object.keys(args).length > 0) addCall(name, args);
    return '';
  });
  cleaned = cleaned.replace(/<\/?tool_call>/g, '').trim();
  return { calls, content: cleaned };
}
