import { afterEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  EVENTS,
  randomAvatar,
  type ClientToServerEvents,
  type JoinRoomSuccess,
  type ServerToClientEvents,
  type SocketAck,
  type VoiceTokenResponse,
} from '@terivobatein/shared';
import { createServerApp } from './app.js';

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function connect(baseUrl: string): Promise<TestSocket> {
  return new Promise((resolve, reject) => {
    const s: TestSocket = createClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
    });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
}

function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const parts = jwt.split('.');
  if (parts.length !== 3) throw new Error('Invalid JWT format');
  const json = Buffer.from(parts[1]!, 'base64url').toString('utf8');
  return JSON.parse(json) as Record<string, unknown>;
}

describe('POST /api/voice-token security (Milestone 7)', () => {
  let closeServer: (() => Promise<void>) | null = null;
  const sockets: TestSocket[] = [];

  afterEach(async () => {
    while (sockets.length > 0) sockets.pop()!.disconnect();
    if (closeServer) {
      await closeServer();
      closeServer = null;
    }
  });

  it('issues scoped LiveKit JWTs only to active members of that room', async () => {
    const server = createServerApp({
      corsOrigin: true,
      clientDistPath: '/nonexistent',
      voiceConfig: {
        url: 'wss://test-project.livekit.cloud',
        apiKey: 'APIkeyTest123456',
        apiSecret: 'secret-test-value-with-enough-length-for-hs256-signing',
      },
    });
    closeServer = server.close;
    await new Promise<void>((resolve) => server.httpServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad address');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const alice = await connect(baseUrl);
    const bob = await connect(baseUrl);
    sockets.push(alice, bob);

    const createA = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      alice.emit(EVENTS.ROOM_CREATE, { name: 'Alice', avatar: randomAvatar(), sessionToken: 'alice-voice-token-1111' }, r),
    );
    expect(createA.ok).toBe(true);
    if (!createA.ok) return;
    const roomA = createA.data.room.code;

    const createB = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      bob.emit(EVENTS.ROOM_CREATE, { name: 'Bob', avatar: randomAvatar(), sessionToken: 'bob-voice-token-2222' }, r),
    );
    expect(createB.ok).toBe(true);
    if (!createB.ok) return;

    // 1. Missing/invalid fields -> 400
    const badReq = await fetch(`${baseUrl}/api/voice-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomCode: 'NO', sessionToken: 'short' }),
    });
    expect(badReq.status).toBe(400);

    // 2. Non-existent room -> 404
    const missingRoom = await fetch(`${baseUrl}/api/voice-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomCode: 'ZZZZZ', sessionToken: 'alice-voice-token-1111' }),
    });
    expect(missingRoom.status).toBe(404);

    // 3. Player from ANOTHER room cannot get a token for roomA -> 403
    const crossRoom = await fetch(`${baseUrl}/api/voice-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomCode: roomA, sessionToken: 'bob-voice-token-2222' }),
    });
    expect(crossRoom.status).toBe(403);

    // 4. Valid member of roomA gets a valid short-lived LiveKit JWT scoped to terivobatein-roomA
    const okRes = await fetch(`${baseUrl}/api/voice-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomCode: roomA, sessionToken: 'alice-voice-token-1111' }),
    });
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as VoiceTokenResponse;
    expect(body.url).toBe('wss://test-project.livekit.cloud');
    expect(body.roomName).toBe(`terivobatein-${roomA}`);
    expect(body.identity).toBe(createA.data.playerId);

    const claims = decodeJwtPayload(body.token);
    expect(claims.sub).toBe(createA.data.playerId);
    expect(claims.name).toBe('Alice');
    const video = claims.video as { room?: string; roomJoin?: boolean; canPublish?: boolean; canSubscribe?: boolean };
    expect(video.room).toBe(`terivobatein-${roomA}`);
    expect(video.roomJoin).toBe(true);
    expect(video.canPublish).toBe(true);
    expect(video.canSubscribe).toBe(true);

    // Ensure API secret is never present in response body
    expect(JSON.stringify(body)).not.toContain('secret-test-value');
    expect(JSON.stringify(body)).not.toContain('APIkeyTest123456');
  });

  it('returns 503 cleanly when LiveKit is not configured', async () => {
    const server = createServerApp({
      corsOrigin: true,
      clientDistPath: '/nonexistent',
      voiceConfig: null,
    });
    closeServer = server.close;
    await new Promise<void>((resolve) => server.httpServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad address');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const alice = await connect(baseUrl);
    sockets.push(alice);
    const createA = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      alice.emit(EVENTS.ROOM_CREATE, { name: 'Alice', avatar: randomAvatar(), sessionToken: 'alice-no-voice-token-11' }, r),
    );
    if (!createA.ok) throw new Error('create failed');

    const res = await fetch(`${baseUrl}/api/voice-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomCode: createA.data.room.code, sessionToken: 'alice-no-voice-token-11' }),
    });
    expect(res.status).toBe(503);
  });
});
