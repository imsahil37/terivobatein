import { afterEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  EVENTS,
  randomAvatar,
  type ChatMessage,
  type ClientToServerEvents,
  type JoinRoomSuccess,
  type RoomSnapshot,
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

function waitFor(fn: () => boolean, label: string, timeoutMs = 3000): Promise<void> {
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

describe('Drawing like / dislike votes', () => {
  let closeServer: (() => Promise<void>) | null = null;
  const sockets: TestSocket[] = [];

  afterEach(async () => {
    while (sockets.length > 0) sockets.pop()!.disconnect();
    if (closeServer) {
      await closeServer();
      closeServer = null;
    }
  });

  it('tracks likes/dislikes, blocks drawer self-votes, handles vote switch, and resets next turn', async () => {
    const app = createServerApp({
      corsOrigin: true,
      clientDistPath: '/nonexistent',
      roomTimings: {
        wordChoiceMs: 1000,
        drawTimeOverrideMs: 4000,
        firstGuessCapMs: 2000,
        turnEndMs: 150,
        gameEndMs: 250,
      },
    });
    closeServer = app.close;
    await new Promise<void>((resolve) => app.httpServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = app.httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad address');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const alice = await connect(baseUrl);
    const bob = await connect(baseUrl);
    sockets.push(alice, bob);

    let state: RoomSnapshot | null = null;
    const chat: ChatMessage[] = [];
    alice.on(EVENTS.ROOM_STATE, (s) => { state = s; });
    alice.on(EVENTS.CHAT_MESSAGE, (m) => { chat.push(m); });

    const created = await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      alice.emit(EVENTS.ROOM_CREATE, { name: 'Alice', avatar: randomAvatar() }, r),
    );
    if (!created.ok) throw new Error('create failed');
    const code = created.data.room.code;

    await new Promise<SocketAck<JoinRoomSuccess>>((r) =>
      bob.emit(EVENTS.ROOM_JOIN, { code, name: 'Bob', avatar: randomAvatar() }, r),
    );

    // Cannot vote in LOBBY
    const lobbyVote = await new Promise<SocketAck>((r) =>
      bob.emit(EVENTS.DRAWING_VOTE, { vote: 'like' }, r),
    );
    expect(lobbyVote.ok).toBe(false);

    // Start game & pick word
    await new Promise<SocketAck>((r) => alice.emit(EVENTS.GAME_START, r));
    await waitFor(() => state?.phase === 'CHOOSING_WORD', 'CHOOSING_WORD');
    alice.emit(EVENTS.GAME_CHOOSE_WORD, { index: 0 });
    await waitFor(() => state?.phase === 'DRAWING', 'DRAWING');

    // Drawer cannot vote on their own drawing
    const selfVote = await new Promise<SocketAck>((r) =>
      alice.emit(EVENTS.DRAWING_VOTE, { vote: 'like' }, r),
    );
    expect(selfVote.ok).toBe(false);

    // Bob likes -> tally 1/0 + chat line
    const likeAck = await new Promise<SocketAck>((r) =>
      bob.emit(EVENTS.DRAWING_VOTE, { vote: 'like' }, r),
    );
    expect(likeAck.ok).toBe(true);
    await waitFor(() => state?.drawingVotes.likes === 1, '1 like');
    expect(state?.drawingVotes).toEqual({ likes: 1, dislikes: 0 });
    expect(chat.some((m) => m.kind === 'like' && m.text.includes('Bob liked'))).toBe(true);

    // Repeating same vote is idempotent (no duplicate chat spam)
    const likeChatCount = chat.filter((m) => m.kind === 'like').length;
    await new Promise<SocketAck>((r) =>
      bob.emit(EVENTS.DRAWING_VOTE, { vote: 'like' }, r),
    );
    expect(chat.filter((m) => m.kind === 'like').length).toBe(likeChatCount);

    // Bob switches to dislike -> tally 0/1 + dislike chat line
    await new Promise<SocketAck>((r) =>
      bob.emit(EVENTS.DRAWING_VOTE, { vote: 'dislike' }, r),
    );
    await waitFor(() => state?.drawingVotes.dislikes === 1, '1 dislike');
    expect(state?.drawingVotes).toEqual({ likes: 0, dislikes: 1 });
    expect(chat.some((m) => m.kind === 'dislike' && m.text.includes('Bob disliked'))).toBe(true);

    // Return to lobby resets counts
    app.roomManager.getRoom(code)?.returnToLobby();
    await waitFor(() => state?.phase === 'LOBBY', 'back to lobby');
    expect(state?.drawingVotes).toEqual({ likes: 0, dislikes: 0 });
  });
});
