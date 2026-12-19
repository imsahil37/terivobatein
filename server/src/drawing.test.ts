import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import {
  EVENTS,
  GAME_CONFIG,
  randomAvatar,
  type ClearCommand,
  type ClientToServerEvents,
  type DrawSyncPayload,
  type FillCommand,
  type JoinRoomSuccess,
  type ServerToClientEvents,
  type SocketAck,
  type StrokeChunkPayload,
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

describe('Canvas drawing sync server (Milestone 2)', () => {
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
      clients.pop()!.disconnect();
    }
    await closeServer();
  });

  async function spawnClient(): Promise<TestSocket> {
    const s = await connectClient(baseUrl);
    clients.push(s);
    return s;
  }

  it('relays drawer strokes, rejects non-drawer writes, replays to late joiner, and syncs undo/clear', async () => {
    const host = await spawnClient();
    const guest = await spawnClient();

    const created = await new Promise<SocketAck<JoinRoomSuccess>>((res) =>
      host.emit(EVENTS.ROOM_CREATE, { name: 'Drawer', avatar: randomAvatar() }, res),
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const code = created.data.room.code;

    const joined = await new Promise<SocketAck<JoinRoomSuccess>>((res) =>
      guest.emit(EVENTS.ROOM_JOIN, { code, name: 'Watcher', avatar: randomAvatar() }, res),
    );
    expect(joined.ok).toBe(true);

    // Host sends a stroke with out-of-bounds point (server must clamp)
    const guestChunkPromise = new Promise<StrokeChunkPayload>((res) =>
      guest.once(EVENTS.DRAW_STROKE_CHUNK, res),
    );
    host.emit(EVENTS.DRAW_STROKE_CHUNK, {
      id: 'stroke-a',
      color: '#FF4D4D',
      size: GAME_CONFIG.BRUSH_SIZES[2],
      isEraser: false,
      points: [
        { x: -10, y: 50 },
        { x: 950, y: 700 },
      ],
      done: true,
    });
    const relayed = await guestChunkPromise;
    expect(relayed.points).toEqual([
      { x: 0, y: 50 },
      { x: GAME_CONFIG.CANVAS_WIDTH, y: GAME_CONFIG.CANVAS_HEIGHT },
    ]);

    // Non-drawer cannot clear, undo, or send strokes
    const guestClear = await new Promise<SocketAck>((res) =>
      guest.emit(EVENTS.DRAW_CLEAR, res),
    );
    expect(guestClear.ok).toBe(false);

    const guestUndo = await new Promise<SocketAck>((res) =>
      guest.emit(EVENTS.DRAW_UNDO, res),
    );
    expect(guestUndo.ok).toBe(false);

    guest.emit(EVENTS.DRAW_STROKE_CHUNK, {
      id: 'hijack',
      color: '#1F2329',
      size: GAME_CONFIG.BRUSH_SIZES[0],
      isEraser: false,
      points: [{ x: 100, y: 100 }],
      done: true,
    });

    // Late joiner gets exact command log with only host's stroke
    const late = await spawnClient();
    const lateJoin = await new Promise<SocketAck<JoinRoomSuccess>>((res) =>
      late.emit(EVENTS.ROOM_JOIN, { code, name: 'LateJoiner', avatar: randomAvatar() }, res),
    );
    expect(lateJoin.ok).toBe(true);
    if (!lateJoin.ok) return;
    expect(lateJoin.data.drawingCommands).toHaveLength(1);
    expect(lateJoin.data.drawingCommands[0]?.id).toBe('stroke-a');

    // Host clears -> all receive clear command
    const guestClearEvent = new Promise<ClearCommand>((res) =>
      guest.once(EVENTS.DRAW_CLEAR, res),
    );
    const clearAck = await new Promise<SocketAck>((res) =>
      host.emit(EVENTS.DRAW_CLEAR, res),
    );
    expect(clearAck.ok).toBe(true);
    const clearCmd = await guestClearEvent;
    expect(clearCmd.type).toBe('clear');

    // Host undoes clear -> everyone gets draw:sync restoring stroke-a
    const guestSync = new Promise<DrawSyncPayload>((res) =>
      guest.once(EVENTS.DRAW_SYNC, res),
    );
    const lateSync = new Promise<DrawSyncPayload>((res) =>
      late.once(EVENTS.DRAW_SYNC, res),
    );
    const undoAck = await new Promise<SocketAck>((res) =>
      host.emit(EVENTS.DRAW_UNDO, res),
    );
    expect(undoAck.ok).toBe(true);
    const [gs, ls] = await Promise.all([guestSync, lateSync]);
    expect(gs.commands).toHaveLength(1);
    expect(ls.commands).toHaveLength(1);
    expect(gs.commands[0]?.id).toBe('stroke-a');

    // Host fills -> non-drawer receives clamped fill command; guest fill is ignored
    const guestFillPromise = new Promise<FillCommand>((res) =>
      guest.once(EVENTS.DRAW_FILL, res),
    );
    guest.emit(EVENTS.DRAW_FILL, {
      id: 'hijack-fill',
      x: 10,
      y: 10,
      color: '#FF4D4D',
    });
    host.emit(EVENTS.DRAW_FILL, {
      id: 'fill-1',
      x: 999.7,
      y: 120.9,
      color: '#69DB7C',
    });
    const fillCmd = await guestFillPromise;
    expect(fillCmd).toEqual({
      type: 'fill',
      id: 'fill-1',
      x: GAME_CONFIG.CANVAS_WIDTH - 1,
      y: 120,
      color: '#69DB7C',
    });

    // Undo fill -> stroke-a remains
    const undoFillSync = new Promise<DrawSyncPayload>((res) =>
      guest.once(EVENTS.DRAW_SYNC, res),
    );
    host.emit(EVENTS.DRAW_UNDO);
    const afterUndoFill = await undoFillSync;
    expect(afterUndoFill.commands).toHaveLength(1);
    expect(afterUndoFill.commands[0]?.id).toBe('stroke-a');
  });
});
