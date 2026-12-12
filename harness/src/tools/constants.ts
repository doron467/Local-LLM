import type { ToolDefinition } from './types.js';

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  /*{
    
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List files and directories immediately inside a workspace directory.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Workspace-relative directory, or . for the workspace root.' } },
        required: ['path'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a UTF-8 text file inside the workspace.',
      parameters: {
        type: 'object',
        properties: { file_path: { type: 'string', description: 'Workspace-relative file path.' } },
        required: ['file_path'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Write UTF-8 text to a file inside the workspace, creating parent directories if needed.',
      parameters: {
        type: 'object',
        properties: {
          file_path: { type: 'string', description: 'Workspace-relative file path.' },
          content: { type: 'string', description: 'Complete file contents.' },
        },
        required: ['file_path', 'content'],
        additionalProperties: false,
      },
    },
  }, */
  {
    type: 'function',
    function: {
      name: 'run_bash_command',
      description: 'Run a Bash command in the workspace without an approval prompt. Returns its exit code, stdout, and stderr.',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string', description: 'Bash command to execute from the workspace directory.' } },
        required: ['command'],
        additionalProperties: false,
      },
    },
  },
];
