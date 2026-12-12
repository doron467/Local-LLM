export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type?: string;
      properties: Record<string, { type?: string; description?: string; [key: string]: unknown }>;
      required: string[];
      additionalProperties?: boolean;
      [key: string]: unknown;
    };
  };
}
