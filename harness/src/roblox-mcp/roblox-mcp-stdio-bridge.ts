#!/usr/bin/env node
// Container-side stdio adapter connected to the broker on the internal Docker network.
import * as net from 'node:net';
import { DEFAULT_ROBLOX_MCP_BRIDGE_PORT } from './constants.js';

const host = process.env.ROBLOX_MCP_BRIDGE_HOST || 'roblox-mcp-broker';
const port = Number(process.env.ROBLOX_MCP_BRIDGE_PORT || DEFAULT_ROBLOX_MCP_BRIDGE_PORT);
const token = process.env.ROBLOX_MCP_BRIDGE_TOKEN || '';
if (!token) throw new Error('ROBLOX_MCP_BRIDGE_TOKEN is not configured in the agent container.');

const socket = net.createConnection({ host, port });
let handshake = Buffer.alloc(0);
let ready = false;
socket.once('connect', () => socket.write(`CLIENT ${token}\n`));
socket.on('data', function acceptHandshake(chunk) {
  if (ready || typeof(chunk) === 'string') return;
  handshake = Buffer.concat([handshake, chunk]);
  if (handshake.length > 128) { socket.destroy(new Error('Unexpected bridge handshake.')); return; }
  const end = handshake.indexOf(10);
  if (end < 0) return;
  const status = handshake.subarray(0, end).toString('utf8');
  socket.removeListener('data', acceptHandshake);
  if (status !== 'OK') { console.error(`Roblox bridge refused connection: ${status}`); process.exitCode = 1; socket.destroy(); return; }
  ready = true;
  const rest = handshake.subarray(end + 1);
  if (rest.length) process.stdout.write(rest);
  socket.on('data', (data) => process.stdout.write(data));
  process.stdin.pipe(socket);
});
socket.once('error', (error) => { console.error(`Roblox MCP bridge connection failed: ${error.message}`); process.exitCode = 1; });
socket.once('close', () => process.exit());
process.stdin.once('end', () => socket.end());
