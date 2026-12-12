# OpenAI-compatible Strata harness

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

The source is organized by module under `src/harness`, `src/tools`, `src/roblox-mcp`, and `src/shared`; each feature module owns its constants, types, and controllers. Harness settings live in `src/harness/constants.ts`. `STRATA_MODEL`, `STRATA_BASE_URL`, `STRATA_API_KEY`, and `STRATA_REASONING_BUDGET_TOKENS` override the defaults. The reasoning budget defaults to 1,024 tokens per model request; set it to `0` to disable the budget. Legacy `OLLAMA_MODEL`, `OLLAMA_BASE_URL`, and `OLLAMA_API_KEY` variables are still accepted as fallbacks.

## Run on Windows directly

With Node.js 22 and `tsx` available on `PATH`, from `C:\local-agent\harness`:

```powershell
$env:STRATA_BASE_URL = "http://127.0.0.1:8080/v1"
$env:STRATA_MODEL = "qwen4-35b-a3b-compact"
tsx .\src\harness\index.ts
```

If Strata has API-key authentication enabled, set `$env:STRATA_API_KEY` to that key. Otherwise the default placeholder key is accepted by Strata.

## Commands and diagnostics

- `/reset` clears the current in-memory conversation.
- `/reasoning` toggles live display of the model's reasoning for the next request. It is off by default; when enabled, reasoning appears under `Thinking>` and the final answer under `Assistant>`.
- `/exit` exits the harness.
- `run_bash_command` runs the supplied Bash command from `/workspace` in the agent container without an approval prompt. It returns the exit code, stdout, and stderr; each command has a two-minute timeout.
- Assistant text streams to the terminal as it arrives. Reasoning is received and saved with the response but hidden by default; enter `/reasoning` before a prompt to toggle its live display. Long reasoning traces can produce a lot of terminal output. Each tool call and its result are printed on stderr; long results are shortened there to keep the terminal readable. The full arguments and result are appended to `tool-calls.jsonl`, separate from the assistant's chat text.
- Each session gets its own directory under `.ollama-harness-logs/session-*/`, with matching `request-NNN.json`, `response-NNN.json`, and `tool-calls.jsonl` files. Earlier sessions are preserved.
- Jest tests live in `/opt/ollama-harness/src/tests/ollama-harness.test.ts` and run without contacting Strata. Jest is launched with Node's ESM VM support enabled.

The harness sources and tests are TypeScript. From this package directory, run `npm run build`, then `npm run harness` to execute the built harness; use `npm test` for Jest. The container image installs `typescript`, `tsx`, and the Jest TypeScript transformer globally; rebuild the image to pick up those tools.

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

The harness discovers the server's tool schemas and offers them to the model with a `roblox_` prefix. Tool results return to the model like the existing local tools. The broker pairs one Windows bridge with one harness and authenticates both with the shared token. Its host port is `37778` by default and binds only to `127.0.0.1`. `.env` is git-ignored and should stay private.

## Strata connection

The container uses `http://ollama-gateway:8080/v1`; `gateway/nginx.conf` forwards that to the Windows host at `host.docker.internal:11436`. The gateway route was added for Strata and is preserved. On Windows, Strata itself normally listens at `http://127.0.0.1:8080/v1`; if the host bridge port `11436` has not been set up to reach Strata's port `8080`, configure that forwarding first. The model defaults to `qwen4-35b-a3b-compact`. Compose settings can be overridden through `STRATA_BASE_URL`, `STRATA_MODEL`, and `STRATA_API_KEY` in the root `.env`.
