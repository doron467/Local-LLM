# Minimal Ollama harness

This is a small interactive OpenAI-compatible chat client with workspace file tools (`list_files`, `read_file`, `write_file`) and a Bash tool (`run_bash_command`).

## Run in the agent container

The harness source lives outside the agent's writable `/workspace` mount. Compose mounts it read-only at `/opt/ollama-harness`.

From a shell inside the agent container, run:

```sh
cd /workspace
npm run harness
```

Or from Windows PowerShell:

```powershell
docker exec -it -w /workspace local-agent npm run harness
```

Run its Jest suite from the container with:

```sh
npm test
```

Model, endpoint, workspace root, maximum tool rounds, and system prompt are defined in `src/config.ts`. The harness package is ESM (`type: module`) and uses NodeNext imports with `.js` specifiers. `OLLAMA_MODEL`, `OLLAMA_BASE_URL`, and `HARNESS_WORKSPACE` can override the corresponding defaults.

## Run on Windows directly

With Node.js 22 and `tsx` available on `PATH`, from `C:\local-agent\harness`:

```powershell
$env:OLLAMA_BASE_URL = "http://127.0.0.1:11435/v1"
$env:OLLAMA_MODEL = "qwen3-coder:30b"
tsx .\src\ollama-harness.ts
```

`11435` is the host port forwarded by this workspace's Ollama gateway setup. If Ollama is listening on its default port instead, use `http://127.0.0.1:11434/v1`.

## Commands and diagnostics

- `/reset` clears the current in-memory conversation.
- `/exit` exits the harness.
- `run_bash_command` runs the supplied Bash command from `/workspace` in the agent container without an approval prompt. It returns the exit code, stdout, and stderr; each command has a two-minute timeout.
- Assistant text streams to the terminal as it arrives. Each tool call and its result are printed on stderr; long results are shortened there to keep the terminal readable. The full arguments and result are appended to `tool-calls.jsonl`, separate from the assistant's chat text.
- Each session gets its own directory under `.ollama-harness-logs/session-*/`, with matching `request-NNN.json`, `response-NNN.json`, and `tool-calls.jsonl` files. Earlier sessions are preserved.
- Jest tests live in `/opt/ollama-harness/src/tests/ollama-harness.test.ts` and run without contacting Ollama. Jest is launched with Node's ESM VM support enabled.

The harness sources and tests are TypeScript. From this package directory, run `npm run build`, then `npm run run` to execute the built harness; use `npm test` for Jest. The container image installs `typescript`, `tsx`, and the Jest TypeScript transformer globally; rebuild the image to pick up those tools.

The live tests performed during setup separately confirmed cross-turn recall and `write_file`/`read_file` tool use.

## Roblox Studio MCP bridge

The Windows host runs Roblox Studio's local stdio server; the agent container cannot launch that Windows process directly. An authenticated TCP broker connects them. The broker port is published only on Windows loopback, so the agent never needs a route to the Windows host gateway. The broker alone also joins a second bridge network because Docker does not publish ports for containers attached only to the internal agent network; the agent itself remains on `agent-net` only.

1. In the repository root, copy `.env.example` to `.env` and set `ROBLOX_MCP_BRIDGE_TOKEN` to a random 64-character hex secret. Use the same `.env` for Compose and the host bridge.
2. On Windows, install/use Node.js 22. Build the harness and start the containers first:

   ```powershell
   cd C:\local-agent\harness
   npm run build
   cd ..
   docker compose up -d --build
   ```

3. In one terminal, start the harness: `docker exec -it -w /workspace local-agent npm run harness`.
4. In another PowerShell terminal, run `cd C:\local-agent\harness; npm run bridge`. The bridge waits for the harness, then starts `%LOCALAPPDATA%\Roblox\mcp.bat` once the two sides connect. Roblox Studio should be open with MCP enabled. If that file is elsewhere, set `$env:ROBLOX_MCP_BAT` to its full path first.

The harness discovers the server's tool schemas and offers them to Ollama with a `roblox_` prefix. Tool results return to the model like the existing local tools. The broker pairs one Windows bridge with one harness and authenticates both with the shared token. Its host port is `37778` by default and binds only to `127.0.0.1`. `.env` is git-ignored and should stay private.
