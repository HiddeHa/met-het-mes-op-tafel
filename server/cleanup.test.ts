import { describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { ServerMessage } from '../src/net/protocol';
import { createOnlineServer } from './index';

class Client {
  readonly ws: WebSocket;
  last: ServerMessage[] = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (data) => {
      this.last.push(JSON.parse(String(data)) as ServerMessage);
    });
  }

  open(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
    });
  }

  send(message: unknown): void {
    this.ws.send(JSON.stringify(message));
  }

  joined(): Promise<Extract<ServerMessage, { type: 'joined' }>> {
    return this.waitFor('joined') as Promise<Extract<ServerMessage, { type: 'joined' }>>;
  }

  async waitFor(type: ServerMessage['type']): Promise<ServerMessage> {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const found = this.last.find((message) => message.type === type);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`timeout waiting for ${type}`);
  }
}

async function waitUntil(predicate: () => boolean, timeout = 5000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('timeout waiting for condition');
}

describe('room cleanup and restart safety', () => {
  it('deletes a lobby room when the last player leaves or disconnects', async () => {
    const server = await createOnlineServer({
      port: 0,
      host: '127.0.0.1',
      silent: true,
    });
    const url = `ws://127.0.0.1:${server.port}/ws`;
    const host = new Client(url);
    const guest = new Client(url);
    try {
      await host.open();
      host.send({ type: 'createRoom', name: 'Host', rounds: 5, deck: 'classic' });
      const hostJoined = await host.joined();

      await guest.open();
      guest.send({ type: 'joinRoom', code: hostJoined.room.code, name: 'Gast' });
      await guest.joined();
      await waitUntil(() => {
        const room = server.rooms.get(hostJoined.room.code);
        return room?.players.length === 2;
      });

      // The guest explicitly leaves: the room stays for the host.
      guest.send({ type: 'leaveRoom' });
      await waitUntil(() => {
        const room = server.rooms.get(hostJoined.room.code);
        return room?.players.length === 1;
      });
      expect(server.rooms.has(hostJoined.room.code)).toBe(true);

      // The host disconnects: the empty room is gone.
      host.ws.close();
      await waitUntil(() => !server.rooms.has(hostJoined.room.code));
      expect(server.rooms.size).toBe(0);
    } finally {
      host.ws.close();
      guest.ws.close();
      await server.close();
    }
  });

  it('cleans up an idle room after everyone disconnects mid-game', async () => {
    const server = await createOnlineServer({
      port: 0,
      host: '127.0.0.1',
      silent: true,
      idleCleanupMs: 200,
    });
    const url = `ws://127.0.0.1:${server.port}/ws`;
    const host = new Client(url);
    const guest = new Client(url);
    try {
      await host.open();
      host.send({ type: 'createRoom', name: 'Host', rounds: 5, deck: 'classic' });
      const hostJoined = await host.joined();
      await guest.open();
      guest.send({ type: 'joinRoom', code: hostJoined.room.code, name: 'Gast' });
      await guest.joined();

      host.send({ type: 'startGame' });
      await waitUntil(() => {
        const room = server.rooms.get(hostJoined.room.code);
        return room?.state?.phase === 'answering';
      });

      host.ws.close();
      guest.ws.close();
      await waitUntil(() => !server.rooms.has(hostJoined.room.code), 5000);
      expect(server.rooms.size).toBe(0);
    } finally {
      host.ws.close();
      guest.ws.close();
      await server.close();
    }
  });

  it('rejects a resume token after the server restarted and drops old rooms', async () => {
    const first = await createOnlineServer({
      port: 0,
      host: '127.0.0.1',
      silent: true,
    });
    const host = new Client(`ws://127.0.0.1:${first.port}/ws`);
    await host.open();
    host.send({ type: 'createRoom', name: 'Host', rounds: 5, deck: 'classic' });
    const joined = await host.joined();
    expect(first.rooms.has(joined.room.code)).toBe(true);
    host.ws.close();
    await first.close();
    expect(first.rooms.size).toBe(0);

    const second = await createOnlineServer({
      port: 0,
      host: '127.0.0.1',
      silent: true,
    });
    const retry = new Client(`ws://127.0.0.1:${second.port}/ws`);
    try {
      await retry.open();
      retry.send({ type: 'resume', code: joined.room.code, token: joined.token });
      const error = await retry.waitFor('error');
      expect(error.type).toBe('error');
      if (error.type === 'error') {
        expect(error.fatal).toBe(true);
        expect(error.message).toContain('bestaat niet meer');
      }
      expect(second.rooms.size).toBe(0);
    } finally {
      retry.ws.close();
      await second.close();
    }
  });
});
