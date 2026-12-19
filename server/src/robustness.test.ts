import { afterEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  EVENTS,
  GAME_CONFIG,
  randomAvatar,
  type ClientToServerEvents,
  type JoinRoomSuccess,
  type RoomSnapshot,
  type SecretWordPayload,
  type ServerToClientEvents,
  type SocketAck,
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

function waitFor(fn: () => boolean, label: string, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (fn()) return resolve();
      if (Date.now() - start > timeoutMs) return reject(new Error(`Timeout: ${label}`));
      setTimeout(tick, 15);
    };
    tick();
  });
}

describe('Robustness (Milestone 5)', () => {
  let closeServer: (() => Promise<void>) | null = null;
  const sockets: TestSocket[] = [];

  afterEach(async () => {
    while (sockets.length > 0) sockets.pop()!.disconnect();
    if (closeServer) {
      await closeServer();
      closeServer = null;
    }
  });

  async function spawn(baseUrl: string): Promise<TestSocket> {
    const s = await connect(baseUrl);
    sockets.push(s);
    return s;
  }

  async function startApp(overrides?: { reconnectGraceMs?: number; emptyRoomTtlMs?: number }) {
    const app = createServerApp({
      corsOrigin: true,
      clientDistPath: '/nonexistent',
      emptyRoomTtlMs: overrides?.emptyRoomTtlMs ?? 120,
      roomTimings: {
        wordChoiceMs: 1000,
        drawTimeOverrideMs: 4000,
        firstGuessCapMs: 2000,
        turnEndMs: 150,
        gameEndMs: 250,
        reconnectGraceMs: overrides?.reconnectGraceMs ?? 300,
      },
    });
    closeServer = app.close;
    await new Promise<void>((resolve) => app.httpServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = app.httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad address');
    return { baseUrl: `http://127.0.0.1:${addr.port}`, roomManager: app.roomManager };
  }

  it('holds seat on disconnect, reconnects with session token, ends drawer turn with 0 pts, and handles mid-game join', async () => {
    const { baseUrl } = await startApp({ reconnectGraceMs: 450 });
    const a1 = await spawn(baseUrl);
    const b1 = await spawn(baseUrl);

    let stateB: RoomSnapshot | null = null;
    let secretA: string | null = null;
    b1.on(EVENTS.ROOM_STATE, (s) => { stateB = s; });
    a1.on(EVENTS.GAME_SECRET_WORD, (p: SecretWordPayload) => { secretA = p.word; });

    const created = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      a1.emit(EVENTS.ROOM_CREATE, { name: 'Alice', avatar: randomAvatar(), sessionToken: 'alice-session-token-1234' }, r),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const code = created.data.room.code;
    const aliceId = created.data.playerId;

    const joinedB = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      b1.emit(EVENTS.ROOM_JOIN, { code, name: 'Bob', avatar: randomAvatar(), sessionToken: 'bob-session-token-5678' }, r),
    );
    expect(joinedB.ok).toBe(true);

    // Start game; Alice chooses word and draws a stroke
    await new Promise<SocketAck>((r) => a1.emit(EVENTS.GAME_START, r));
    await waitFor(() => stateB?.phase === 'CHOOSING_WORD', 'CHOOSING_WORD');
    a1.emit(EVENTS.GAME_CHOOSE_WORD, { index: 0 });
    await waitFor(() => stateB?.phase === 'DRAWING' && Boolean(secretA), 'DRAWING');

    a1.emit(EVENTS.DRAW_STROKE_CHUNK, {
      id: 'midgame-stroke',
      color: '#1F2329',
      size: GAME_CONFIG.BRUSH_SIZES[1],
      isEraser: false,
      points: [{ x: 100, y: 100 }, { x: 200, y: 200 }],
      done: true,
    });

    // Cara joins mid-game: sees stroke + blanks, NEVER the secret word
    const c1 = await spawn(baseUrl);
    let secretC: string | null = null;
    c1.on(EVENTS.GAME_SECRET_WORD, (p) => { secretC = p.word; });
    const joinedC = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      c1.emit(EVENTS.ROOM_JOIN, { code, name: 'Cara', avatar: randomAvatar(), sessionToken: 'cara-session-token-9999' }, r),
    );
    expect(joinedC.ok).toBe(true);
    if (!joinedC.ok) return;
    expect(joinedC.data.drawingCommands).toHaveLength(1);
    expect(joinedC.data.room.wordHint).not.toBeNull();
    expect(secretC).toBeNull();

    // Bob guesses correctly BEFORE Alice drops
    b1.emit(EVENTS.CHAT_SEND, { text: secretA! });
    await waitFor(() => stateB!.players.find((p) => p.name === 'Bob')!.score > 0, 'Bob scored');
    const bobScore = stateB!.players.find((p) => p.name === 'Bob')!.score;

    // Drawer Alice disconnects -> turn ends IMMEDIATELY with 0 drawer points
    a1.disconnect();
    await waitFor(() => stateB?.phase === 'TURN_END', 'turn ended on drawer disconnect');
    const aliceTurnScore = stateB!.turnScores!.find((s) => s.playerId === aliceId);
    expect(aliceTurnScore?.gained).toBe(0);

    // Alice reconnects within grace period using same sessionToken -> keeps seat, id & host crown!
    const a2 = await spawn(baseUrl);
    const reconnected = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      a2.emit(EVENTS.ROOM_JOIN, { code, name: 'Alice', avatar: randomAvatar(), sessionToken: 'alice-session-token-1234' }, r),
    );
    expect(reconnected.ok).toBe(true);
    if (!reconnected.ok) return;
    expect(reconnected.data.reconnected).toBe(true);
    expect(reconnected.data.playerId).toBe(aliceId);
    expect(reconnected.data.room.players.find((p) => p.id === aliceId)?.isHost).toBe(true);
    expect(reconnected.data.room.players.find((p) => p.name === 'Bob')?.score).toBe(bobScore);
  });

  it('expires abandoned host seat and transfers crown; cleans up empty rooms', async () => {
    const { baseUrl, roomManager } = await startApp({ reconnectGraceMs: 120, emptyRoomTtlMs: 100 });
    const host = await spawn(baseUrl);
    const guest = await spawn(baseUrl);

    let guestState: RoomSnapshot | null = null;
    guest.on(EVENTS.ROOM_STATE, (s) => { guestState = s; });

    const created = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      host.emit(EVENTS.ROOM_CREATE, { name: 'Host', avatar: randomAvatar() }, r),
    );
    if (!created.ok) throw new Error('create failed');
    const code = created.data.room.code;
    await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      guest.emit(EVENTS.ROOM_JOIN, { code, name: 'Guest', avatar: randomAvatar() }, r),
    );

    // Host drops and never comes back -> crown transfers to Guest
    host.disconnect();
    await waitFor(
      () => guestState?.players.length === 1 && guestState.players[0]?.isHost === true,
      'crown handed off after grace expiry',
    );

    // Guest drops too -> room removed after grace + TTL
    guest.disconnect();
    await waitFor(() => roomManager.roomCount === 0, 'empty room cleaned up');
  });

  it('supports majority vote-kick, direct host kick, blocked rejoin, and chat rate limiting', async () => {
    const { baseUrl } = await startApp({ reconnectGraceMs: 500 });
    const alice = await spawn(baseUrl);
    const bob = await spawn(baseUrl);
    const cara = await spawn(baseUrl);

    let stateA: RoomSnapshot | null = null;
    alice.on(EVENTS.ROOM_STATE, (s) => { stateA = s; });

    const created = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      alice.emit(EVENTS.ROOM_CREATE, { name: 'Alice', avatar: randomAvatar(), sessionToken: 'alice-kick-token-1111' }, r),
    );
    if (!created.ok) throw new Error('create failed');
    const code = created.data.room.code;

    const jb = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      bob.emit(EVENTS.ROOM_JOIN, { code, name: 'Bob', avatar: randomAvatar(), sessionToken: 'bob-kick-token-2222' }, r),
    );
    const jc = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      cara.emit(EVENTS.ROOM_JOIN, { code, name: 'Cara', avatar: randomAvatar(), sessionToken: 'cara-kick-token-3333' }, r),
    );
    if (!jb.ok || !jc.ok) throw new Error('join failed');

    // Non-host cannot direct kick
    const deniedKick = await new Promise<SocketAck>((r) =>
      bob.emit(EVENTS.ROOM_HOST_KICK, { targetId: jc.data.playerId }, r),
    );
    expect(deniedKick.ok).toBe(false);

    // Vote kick: 1st vote does NOT kick (needs 2/2 majority with 3 players)
    let caraKickedReason: string | null = null;
    cara.once(EVENTS.ROOM_KICKED, (p) => { caraKickedReason = p.reason; });

    await new Promise<SocketAck>((r) =>
      alice.emit(EVENTS.ROOM_VOTE_KICK, { targetId: jc.data.playerId }, r),
    );
    await waitFor(() => stateA?.kickVotes[jc.data.playerId] === 1, '1 vote recorded');
    expect(caraKickedReason).toBeNull();

    // 2nd vote kicks Cara!
    await new Promise<SocketAck>((r) =>
      bob.emit(EVENTS.ROOM_VOTE_KICK, { targetId: jc.data.playerId }, r),
    );
    await waitFor(() => caraKickedReason !== null, 'Cara kicked by vote');
    expect(stateA?.players.length).toBe(2);

    // Kicked session token cannot rejoin that room
    const rejoinBlocked = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      cara.emit(EVENTS.ROOM_JOIN, { code, name: 'Cara', avatar: randomAvatar(), sessionToken: 'cara-kick-token-3333' }, r),
    );
    expect(rejoinBlocked.ok).toBe(false);
    if (!rejoinBlocked.ok) expect(rejoinBlocked.code).toBe('KICKED');

    // Start game with Alice + Bob, then host kicks Bob -> drops to 1 player -> returns to LOBBY
    await new Promise<SocketAck>((r) => alice.emit(EVENTS.GAME_START, r));
    await waitFor(() => stateA?.phase === 'CHOOSING_WORD', 'game started');

    let bobKicked = false;
    bob.once(EVENTS.ROOM_KICKED, () => { bobKicked = true; });
    await new Promise<SocketAck>((r) =>
      alice.emit(EVENTS.ROOM_HOST_KICK, { targetId: jb.data.playerId }, r),
    );
    await waitFor(() => bobKicked && stateA?.phase === 'LOBBY', 'host kick returned room to lobby');

    // Chat rate limit blocks flood without crashing
    const results: boolean[] = [];
    for (let i = 0; i < GAME_CONFIG.CHAT_RATE_LIMIT_MAX_MESSAGES + 3; i += 1) {
      const ack = await new Promise<SocketAck>((r) =>
        alice.emit(EVENTS.CHAT_SEND, { text: `spam ${i}` }, r),
      );
      results.push(ack.ok);
    }
    expect(results.some((ok) => !ok)).toBe(true);
  });
});
