import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  EVENTS,
  GAME_CONFIG,
  isValidRoomCode,
  randomAvatar,
  type ClientToServerEvents,
  type JoinRoomSuccess,
  type RoomSettings,
  type RoomSnapshot,
  type ServerToClientEvents,
  type SocketAck,
} from '@terivobatein/shared';
import { createServerApp } from './app.js';

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function connectClient(baseUrl: string): Promise<TestSocket> {
  return new Promise((resolve, reject) => {
    const socket: TestSocket = createClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
    });
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

function waitForState(
  socket: TestSocket,
  predicate: (snapshot: RoomSnapshot) => boolean,
  timeoutMs = 2000,
): Promise<RoomSnapshot> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(EVENTS.ROOM_STATE, onState);
      reject(new Error('Timed out waiting for matching room:state'));
    }, timeoutMs);

    const onState = (snapshot: RoomSnapshot) => {
      if (predicate(snapshot)) {
        clearTimeout(timer);
        socket.off(EVENTS.ROOM_STATE, onState);
        resolve(snapshot);
      }
    };

    socket.on(EVENTS.ROOM_STATE, onState);
  });
}

function emitCreate(socket: TestSocket, name: string): Promise<SocketAck<JoinRoomSuccess>> {
  return new Promise((resolve) => {
    socket.emit(EVENTS.ROOM_CREATE, { name, avatar: randomAvatar() }, resolve);
  });
}

function emitJoin(
  socket: TestSocket,
  code: string,
  name: string,
): Promise<SocketAck<JoinRoomSuccess>> {
  return new Promise((resolve) => {
    socket.emit(EVENTS.ROOM_JOIN, { code, name, avatar: randomAvatar() }, resolve);
  });
}

function emitUpdateSettings(
  socket: TestSocket,
  patch: Partial<RoomSettings>,
): Promise<SocketAck<RoomSettings>> {
  return new Promise((resolve) => {
    socket.emit(EVENTS.ROOM_UPDATE_SETTINGS, patch, resolve);
  });
}

describe('Room & lobby server (Milestone 1)', () => {
  let baseUrl = '';
  let closeServer: () => Promise<void>;
  const clients: TestSocket[] = [];

  beforeEach(async () => {
    const server = createServerApp({ corsOrigin: true, clientDistPath: '/nonexistent' });
    closeServer = server.close;
    await new Promise<void>((resolve) => {
      server.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Unexpected server address');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    while (clients.length > 0) {
      const c = clients.pop()!;
      c.disconnect();
    }
    await closeServer();
  });

  async function spawnClient(): Promise<TestSocket> {
    const client = await connectClient(baseUrl);
    clients.push(client);
    return client;
  }

  it('exposes /healthz', async () => {
    const res = await fetch(`${baseUrl}/healthz`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; rooms: number };
    expect(body.status).toBe('ok');
    expect(body.rooms).toBe(0);
  });

  it('syncs lobby players and host settings across 3 clients instantly', async () => {
    const c1 = await spawnClient();
    const c2 = await spawnClient();
    const c3 = await spawnClient();

    const createRes = await emitCreate(c1, 'HostAlice');
    expect(createRes.ok).toBe(true);
    if (!createRes.ok) return;

    const code = createRes.data.room.code;
    expect(isValidRoomCode(code)).toBe(true);
    expect(createRes.data.room.players[0]?.isHost).toBe(true);

    const c1SeesThree = waitForState(c1, (s) => s.players.length === 3);
    const c2SeesThree = waitForState(c2, (s) => s.players.length === 3);

    const join2 = await emitJoin(c2, code, 'Bob');
    expect(join2.ok).toBe(true);
    const join3 = await emitJoin(c3, code, 'Cara');
    expect(join3.ok).toBe(true);

    const [snap1, snap2] = await Promise.all([c1SeesThree, c2SeesThree]);
    expect(snap1.players.map((p) => p.name)).toEqual(['HostAlice', 'Bob', 'Cara']);
    expect(snap2.players.map((p) => p.name)).toEqual(['HostAlice', 'Bob', 'Cara']);

    // Non-host cannot update settings
    const denied = await emitUpdateSettings(c2, { drawTimeSec: 120 });
    expect(denied.ok).toBe(false);

    // Host updates settings and all 3 clients receive the change
    const customWords = Array.from({ length: 12 }, (_, i) => `sketch${i}`).join(', ');
    const wait1 = waitForState(c1, (s) => s.settings.drawTimeSec === 120);
    const wait2 = waitForState(c2, (s) => s.settings.drawTimeSec === 120);
    const wait3 = waitForState(c3, (s) => s.settings.drawTimeSec === 120);

    const updateRes = await emitUpdateSettings(c1, {
      drawTimeSec: 120,
      rounds: 5,
      wordChoices: 4,
      hints: 3,
      customWordsRaw: customWords,
      customWordsOnly: true,
      autoMuteDrawer: true,
    });
    expect(updateRes.ok).toBe(true);

    const [u1, u2, u3] = await Promise.all([wait1, wait2, wait3]);
    for (const snap of [u1, u2, u3]) {
      expect(snap.settings.drawTimeSec).toBe(120);
      expect(snap.settings.rounds).toBe(5);
      expect(snap.settings.wordChoices).toBe(4);
      expect(snap.settings.hints).toBe(3);
      expect(snap.settings.customWordsOnly).toBe(true);
      expect(snap.settings.autoMuteDrawer).toBe(true);
      expect(snap.customWordCount).toBe(12);
    }

    // Host leaves -> Bob inherits the crown
    const bobIsHost = waitForState(
      c2,
      (s) => s.players.length === 2 && s.players.find((p) => p.name === 'Bob')?.isHost === true,
    );
    const caraSeesBobHost = waitForState(
      c3,
      (s) => s.players.length === 2 && s.players.find((p) => p.name === 'Bob')?.isHost === true,
    );
    c1.emit(EVENTS.ROOM_LEAVE);
    await Promise.all([bobIsHost, caraSeesBobHost]);
  });

  it('rejects joining unknown or full rooms and enforces start rules', async () => {
    const c1 = await spawnClient();
    const c2 = await spawnClient();
    const c3 = await spawnClient();

    const badJoin = await emitJoin(c1, 'ZZZZZ', 'Nobody');
    expect(badJoin.ok).toBe(false);

    const createRes = await emitCreate(c1, 'Host');
    expect(createRes.ok).toBe(true);
    if (!createRes.ok) return;
    const code = createRes.data.room.code;

    // Cannot start with 1 player
    const startAlone = await new Promise<SocketAck>((resolve) => {
      c1.emit(EVENTS.GAME_START, resolve);
    });
    expect(startAlone.ok).toBe(false);

    // Lower maxPlayers to 2
    const shrinkRes = await emitUpdateSettings(c1, { maxPlayers: GAME_CONFIG.MIN_MAX_PLAYERS });
    expect(shrinkRes.ok).toBe(true);

    expect((await emitJoin(c2, code, 'P2')).ok).toBe(true);
    const fullRes = await emitJoin(c3, code, 'P3');
    expect(fullRes.ok).toBe(false);
    if (!fullRes.ok) {
      expect(fullRes.code).toBe('FULL');
    }

    // Non-host cannot start
    const nonHostStart = await new Promise<SocketAck>((resolve) => {
      c2.emit(EVENTS.GAME_START, resolve);
    });
    expect(nonHostStart.ok).toBe(false);
  });
});
