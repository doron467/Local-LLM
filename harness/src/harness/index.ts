#!/usr/bin/env node
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import * as path from 'node:path';
import { input, output, MODEL, BASE_URL, ROOT, REASONING_BUDGET_TOKENS } from './constants.js';
import { Harness } from './controller.js';

async function main(): Promise<void> {
  console.log(`Strata harness | model=${MODEL} | endpoint=${BASE_URL} | reasoning budget=${REASONING_BUDGET_TOKENS} | workspace=${ROOT}`);
  console.log('Commands: /reset clears this conversation; /reasoning toggles live reasoning display; /exit quits. Requests, responses, and tool calls are logged under .ollama-harness-logs/.');
  const rl = createInterface({ input, output });
  const harness = new Harness();
  try {
    await harness.connectRoblox();
    if (input.isTTY) output.write('\nYou> ');
    for await (const line of rl) {
      if (line.trim() === '/exit') break;
      if (line.trim() === '/reset') {
        harness.messages.splice(1);
        console.log('Conversation reset.');
        if (input.isTTY) output.write('\nYou> ');
        continue;
      }
      if (line.trim() === '/reasoning') {
        console.log(`Live reasoning display ${harness.toggleReasoning() ? 'enabled' : 'disabled'}.`);
        if (input.isTTY) output.write('\nYou> ');
        continue;
      }
      if (!line.trim()) {
        if (input.isTTY) output.write('\nYou> ');
        continue;
      }
      let started = false;
      try {
        let channel: 'content' | 'reasoning' | undefined;
        const answer = await harness.send(line, (delta, deltaChannel = 'content') => {
          if (!started || channel !== deltaChannel) {
            output.write(`\n${deltaChannel === 'reasoning' ? 'Thinking> ' : 'Assistant> '}`);
            started = true;
            channel = deltaChannel;
          }
          output.write(delta);
        });
        if (!started && answer) output.write(`\nAssistant> ${answer}`);
        if (started || answer) output.write('\n');
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`\nRequest failed: ${message}`);
      }
      if (input.isTTY) output.write('\nYou> ');
    }
  } finally {
    rl.close();
    await harness.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
}
