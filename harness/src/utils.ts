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

  cleaned = cleaned.replace(/<tool_call>\s*(\{[\s\S]*?\})\s*<\/tool_call>/g, (whole, json) => {
    try {
      const call = JSON.parse(json);
      const name = call.name || call.function?.name;
      const args = call.arguments ?? call.function?.arguments ?? {};
      if (typeof name === 'string') addCall(name, typeof args === 'string' ? JSON.parse(args) : args);
      return '';
    } catch {
      return whole;
    }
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
