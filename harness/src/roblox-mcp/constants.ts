// Tools hidden from the model to keep the advertised Roblox toolset focused.
export const DEFAULT_ROBLOX_MCP_BRIDGE_PORT = 37778;
export const ROBLOX_MCP_PROTOCOL_VERSION = '2025-11-25';
export const ROBLOX_MCP_CLIENT_NAME = 'ollama-harness';
export const ROBLOX_MCP_CLIENT_VERSION = '1.0.0';
export const ROBLOX_MCP_REQUEST_TIMEOUT_MS = 120_000;

export const ROBLOX_TOOL_BLACKLIST = [
  'roblox_list_place',
  'roblox_open_place',
  'roblox_close_place',
  'roblox_save_place',
  'roblox_get_studio_state',
  'roblox_character_navigation',
  'roblox_http_get',
  'roblox_store_image',
  'roblox_generate_avatar',
  'roblox_auto_setup_avatar',
  'roblox_generate_mesh',
  'roblox_generate_procedural_model',
  'roblox_generate_scene',
  'roblox_generate_animation',
  'roblox_generate_texture',
  'roblox_generate_material',
  'roblox_segment_mesh',
  'roblox_get_roblox_skill', // might want to bring back roblox skills now
  'roblox_list_roblox_skills',
  'roblox_create_skill',
  'roblox_edit_skill',
  'roblox_list_plugin_actions',
  'roblox_list_plugin_guis',
  'roblox_open_plugin',
  'roblox_start_stop_play', // roblox playtesting
  'roblox_user_keyboard_input',
  'roblox_user_mouse_input',
  'roblox_screen_capture',
  'roblox_video_capture',
  'roblox_capture_plugin_gui',
  'roblox_get_console_output',
  'roblox_wait_job_finished',
  'roblox_submit_feedback',
  'roblox_subagent',
] as const;

export const ROBLOX_TOOL_BLACKLIST_SET = new Set<string>(ROBLOX_TOOL_BLACKLIST);
