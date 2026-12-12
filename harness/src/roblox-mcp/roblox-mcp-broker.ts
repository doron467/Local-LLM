#!/usr/bin/env node
// Container-side pairing relay. Docker publishes this port only on Windows localhost.
import { timingSafeEqual } from 'node:crypto';
import * as net from 'node:net';
import { DEFAULT_ROBLOX_MCP_BRIDGE_PORT } from './constants.js';

const port = Number(process.env.ROBLOX_MCP_BRIDGE_PORT || DEFAULT_ROBLOX_MCP_BRIDGE_PORT);
const token = process.env.ROBLOX_MCP_BRIDGE_TOKEN || '';
if (!token) throw new Error('ROBLOX_MCP_BRIDGE_TOKEN is not configured for the broker.');

let hostPeer: net.Socket | undefined;
let clientPeer: net.Socket | undefined;
let paired = false;

function maybePair(): void {
  if (!hostPeer || !clientPeer || paired) return;
  paired = true;
  hostPeer.setTimeout(0);
  clientPeer.setTimeout(0);
  hostPeer.setNoDelay(true);
  clientPeer.setNoDelay(true);
  hostPeer.write('OK\n');
  clientPeer.write('OK\n');
  hostPeer.pipe(clientPeer);
  clientPeer.pipe(hostPeer);
  console.log('Paired Windows Roblox MCP bridge with the agent harness.');
}

const server = net.createServer((socket) => {
  socket.setTimeout(300_000);
  let prelude = Buffer.alloc(0);
  const authenticate = (chunk: Buffer) => {
    prelude = Buffer.concat([prelude, chunk]);
    if (prelude.length > 512) { socket.destroy(new Error('Authentication prelude too long.')); return; }
    const end = prelude.indexOf(10);
    if (end < 0) return;
    socket.removeListener('data', authenticate);
    const fields = prelude.subarray(0, end).toString('utf8').split(' ');
    const [role, suppliedToken] = fields;
    const expected = Buffer.from(token, 'utf8');
    const received = Buffer.from(suppliedToken || '', 'utf8');
    if ((role !== 'HOST' && role !== 'CLIENT') || received.length !== expected.length || !timingSafeEqual(received, expected)) {
      socket.end('DENIED\n');
      return;
    }

    if ((role === 'HOST' && hostPeer) || (role === 'CLIENT' && clientPeer)) {
      socket.end('BUSY\n');
      return;
    }
    if (role === 'HOST') hostPeer = socket;
    else clientPeer = socket;
    socket.once('error', (error) => console.error(`Roblox MCP broker socket error: ${error.message}`));
    socket.once('close', () => {
      if (hostPeer === socket) hostPeer = undefined;
      if (clientPeer === socket) clientPeer = undefined;
      const peer = role === 'HOST' ? clientPeer : hostPeer;
      if (peer && !peer.destroyed) peer.destroy();
      if (!hostPeer || !clientPeer) paired = false;
    });
    maybePair();
  };
  socket.on('data', authenticate);
  socket.once('timeout', () => socket.destroy(new Error('Timed out waiting for the other MCP bridge peer.')));
  socket.once('error', (error) => console.error(`Unauthenticated broker socket error: ${error.message}`));
});

server.listen(port, '0.0.0.0', () => console.log(`Roblox MCP broker listening on 0.0.0.0:${port}`));
server.on('error', (error) => { console.error(error); process.exitCode = 1; });
