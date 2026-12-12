#!/usr/bin/env node
// Windows host connector: Roblox Studio stdio <-> localhost-published container broker.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { DEFAULT_ROBLOX_MCP_BRIDGE_PORT } from './constants.js';

const port = Number(process.env.ROBLOX_MCP_BRIDGE_PORT || DEFAULT_ROBLOX_MCP_BRIDGE_PORT);
const token = process.env.ROBLOX_MCP_BRIDGE_TOKEN || '';
const mcpBat = process.env.ROBLOX_MCP_BAT || path.join(process.env.LOCALAPPDATA || '', 'Roblox', 'mcp.bat');

if (!token || token === 'replace-with-a-random-secret') throw new Error('Set ROBLOX_MCP_BRIDGE_TOKEN in the root .env file.');
if (!process.env.LOCALAPPDATA && !process.env.ROBLOX_MCP_BAT) throw new Error('LOCALAPPDATA is missing; set ROBLOX_MCP_BAT to the full path of Roblox mcp.bat.');
if (!existsSync(mcpBat)) throw new Error(`Roblox MCP batch file not found: ${mcpBat}. Set ROBLOX_MCP_BAT if Roblox is installed elsewhere.`);

const socket = net.createConnection({ host: '127.0.0.1', port });
socket.once('connect', () => {
  console.log(`Connected to container MCP broker on 127.0.0.1:${port}; waiting for the harness.`);
  socket.write(`HOST ${token}\n`);
});

let handshake = Buffer.alloc(0);
let connected = false;
socket.on('data', function acceptBroker(chunk) {
  if (connected || typeof(chunk) === 'string') return;
  handshake = Buffer.concat([handshake, chunk]);
  const end = handshake.indexOf(10);
  if (end < 0) {
    if (handshake.length > 128) socket.destroy(new Error('Unexpected broker handshake.'));
    return;
  }
  const status = handshake.subarray(0, end).toString('utf8');
  socket.removeListener('data', acceptBroker);
  if (status !== 'OK') { console.error(`Container MCP broker refused connection: ${status}`); socket.destroy(); process.exitCode = 1; return; }

  connected = true;
  console.log('Harness connected; starting Roblox Studio MCP.');
  const child = spawn('cmd.exe', ['/d', '/s', '/c', 'mcp.bat'], {
    cwd: path.dirname(mcpBat),
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  child.once('error', (error) => { console.error(`Could not launch Roblox MCP: ${error.message}`); socket.destroy(); });
  child.once('exit', (code, signal) => {
    if (code !== 0 && code !== null) console.error(`Roblox MCP exited with code ${code}.`);
    if (signal) console.error(`Roblox MCP exited on signal ${signal}.`);
    socket.destroy();
  });
  socket.once('close', () => { if (!child.killed) child.kill(); });
  socket.pipe(child.stdin);
  child.stdout.pipe(socket);
});

socket.once('error', (error) => {
  console.error(`Could not reach the published container broker at 127.0.0.1:${port}: ${error.message}`);
  process.exitCode = 1;
});
socket.once('close', () => { if (!connected) process.exitCode = 1; });
