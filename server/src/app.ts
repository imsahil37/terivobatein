import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { AccessToken } from 'livekit-server-sdk';
import { Server } from 'socket.io';
import {
  EVENTS,
  GAME_CONFIG,
  normalizeRoomCode,
  sanitizeAvatar,
  sanitizeDisplayName,
  sanitizeFillPayload,
  sanitizeStrokeChunk,
  type ClientToServerEvents,
  type DrawingVoteValue,
  type RoomSettings,
  type ServerToClientEvents,
  type VoiceTokenResponse,
} from '@terivobatein/shared';
import { SlidingWindowRateLimiter } from './RateLimiter.js';
import type { RoomTimingConfig } from './Room.js';
import { RoomManager } from './RoomManager.js';
import { WordService } from './WordService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface VoiceServerConfig {
  url: string;
  apiKey: string;
  apiSecret: string;
}

export interface ServerAppOptions {
  corsOrigin?: string | string[] | boolean;
  clientDistPath?: string;
  roomTimings?: Partial<RoomTimingConfig>;
  emptyRoomTtlMs?: number;
  voiceConfig?: VoiceServerConfig | null;
}

export function createServerApp(options: ServerAppOptions = {}) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  const httpServer = createServer(app);
  const corsOrigin = options.corsOrigin ?? false;

  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: corsOrigin
      ? {
          origin: corsOrigin,
          methods: ['GET', 'POST'],
        }
      : undefined,
    maxHttpBufferSize: 128 * 1024,
  });

  const wordService = new WordService();
  const roomManager = new RoomManager({
    wordService,
    timings: options.roomTimings,
    emptyRoomTtlMs: options.emptyRoomTtlMs,
    callbacks: {
      onStateChange: (room) => {
        io.to(room.code).emit(EVENTS.ROOM_STATE, room.getSnapshot());
      },
      onCanvasReset: (room) => {
        io.to(room.code).emit(EVENTS.DRAW_SYNC, { commands: [] });
      },
      onWordChoices: (socketId, words, expiresAt) => {
        io.to(socketId).emit(EVENTS.GAME_WORD_CHOICES, { words, expiresAt });
      },
      onSecretWord: (socketId, word) => {
        io.to(socketId).emit(EVENTS.GAME_SECRET_WORD, { word });
      },
      onChatToAll: (room, message) => {
        io.to(room.code).emit(EVENTS.CHAT_MESSAGE, message);
      },
      onChatToSocket: (socketId, message) => {
        io.to(socketId).emit(EVENTS.CHAT_MESSAGE, message);
      },
      onChatToSockets: (socketIds, message) => {
        for (const sid of socketIds) {
          io.to(sid).emit(EVENTS.CHAT_MESSAGE, message);
        }
      },
      onPlayerKicked: (room, player, reason) => {
        if (player.socketId) {
          roomManager.dropSocketMapping(player.socketId);
          const targetSocket = io.sockets.sockets.get(player.socketId);
          if (targetSocket) {
            targetSocket.emit(EVENTS.ROOM_KICKED, { reason });
            void targetSocket.leave(room.code);
          }
        }
        roomManager.checkAndScheduleCleanup(room.code);
      },
      onSeatExpired: (room, player, newHostId) => {
        if (room.isEmpty) {
          roomManager.checkAndScheduleCleanup(room.code);
          return;
        }
        if (newHostId) {
          const nextHost = room.getPlayer(newHostId);
          if (nextHost) {
            const text = `${player.name} disconnected. ${nextHost.name} is now the host.`;
            io.to(room.code).emit(EVENTS.ROOM_NOTICE, { message: text, tone: 'info' });
            io.to(room.code).emit(EVENTS.CHAT_MESSAGE, {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              kind: 'system',
              text,
              timestamp: Date.now(),
            });
          }
        } else {
          const text = `${player.name} disconnected.`;
          io.to(room.code).emit(EVENTS.ROOM_NOTICE, { message: text, tone: 'info' });
          io.to(room.code).emit(EVENTS.CHAT_MESSAGE, {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            kind: 'system',
            text,
            timestamp: Date.now(),
          });
        }
        io.to(room.code).emit(EVENTS.ROOM_STATE, room.getSnapshot());
      },
    },
  });
  const settingsRateLimiter = new SlidingWindowRateLimiter(
    GAME_CONFIG.SETTINGS_RATE_LIMIT_WINDOW_MS,
    GAME_CONFIG.SETTINGS_RATE_LIMIT_MAX_UPDATES,
  );
  const drawRateLimiter = new SlidingWindowRateLimiter(
    GAME_CONFIG.DRAW_RATE_LIMIT_WINDOW_MS,
    GAME_CONFIG.DRAW_RATE_LIMIT_MAX_EVENTS,
  );
  const chatRateLimiter = new SlidingWindowRateLimiter(
    GAME_CONFIG.CHAT_RATE_LIMIT_WINDOW_MS,
    GAME_CONFIG.CHAT_RATE_LIMIT_MAX_MESSAGES,
  );
  const kickRateLimiter = new SlidingWindowRateLimiter(
    GAME_CONFIG.KICK_RATE_LIMIT_WINDOW_MS,
    GAME_CONFIG.KICK_RATE_LIMIT_MAX_ACTIONS,
  );
  const voteRateLimiter = new SlidingWindowRateLimiter(
    GAME_CONFIG.VOTE_RATE_LIMIT_WINDOW_MS,
    GAME_CONFIG.VOTE_RATE_LIMIT_MAX_ACTIONS,
  );
  const voiceTokenRateLimiter = new SlidingWindowRateLimiter(
    GAME_CONFIG.VOICE_TOKEN_RATE_LIMIT_WINDOW_MS,
    GAME_CONFIG.VOICE_TOKEN_RATE_LIMIT_MAX,
  );

  function resolveVoiceConfig(): VoiceServerConfig | null {
    if (options.voiceConfig !== undefined) return options.voiceConfig;
    const url = process.env.LIVEKIT_URL?.trim();
    const apiKey = process.env.LIVEKIT_API_KEY?.trim();
    const apiSecret = process.env.LIVEKIT_API_SECRET?.trim();
    if (!url || !apiKey || !apiSecret) return null;
    return { url, apiKey, apiSecret };
  }

  app.get('/healthz', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      uptimeSec: Math.round(process.uptime()),
      rooms: roomManager.roomCount,
      voiceConfigured: resolveVoiceConfig() !== null,
    });
  });

  app.post('/api/voice-token', async (req, res) => {
    const body = (req.body ?? {}) as { roomCode?: unknown; sessionToken?: unknown };
    const roomCode = normalizeRoomCode(typeof body.roomCode === 'string' ? body.roomCode : '');
    const sessionToken = typeof body.sessionToken === 'string' ? body.sessionToken : '';

    if (roomCode.length !== GAME_CONFIG.ROOM_CODE_LENGTH || sessionToken.length < 16) {
      res.status(400).json({ error: 'Valid roomCode and sessionToken are required.' });
      return;
    }

    const rateKey = `${req.ip ?? 'ip'}:${roomCode}`;
    if (!voiceTokenRateLimiter.allow(rateKey)) {
      res.status(429).json({ error: 'Too many voice token requests. Please wait a moment.' });
      return;
    }

    const room = roomManager.getRoom(roomCode);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    if (room.isTokenKicked(sessionToken)) {
      res.status(403).json({ error: 'You were kicked from this room.' });
      return;
    }

    const player = room.findPlayerBySessionToken(sessionToken);
    if (!player) {
      res.status(403).json({ error: 'Only members of this room can join voice chat.' });
      return;
    }

    const voiceConfig = resolveVoiceConfig();
    if (!voiceConfig) {
      res.status(503).json({
        error: 'Voice chat is not configured on this server yet.',
      });
      return;
    }

    try {
      const livekitRoomName = `terivobatein-${room.code}`;
      const at = new AccessToken(voiceConfig.apiKey, voiceConfig.apiSecret, {
        identity: player.id,
        name: player.name,
        ttl: GAME_CONFIG.VOICE_TOKEN_TTL_SEC,
      });
      at.addGrant({
        roomJoin: true,
        room: livekitRoomName,
        canPublish: true,
        canSubscribe: true,
        canPublishData: false,
      });
      const token = await at.toJwt();

      const payload: VoiceTokenResponse = {
        url: voiceConfig.url,
        token,
        roomName: livekitRoomName,
        identity: player.id,
      };
      res.status(200).json(payload);
    } catch {
      res.status(500).json({ error: 'Could not generate a voice token.' });
    }
  });

  const clientDistPath =
    options.clientDistPath ?? path.resolve(__dirname, '../../client/dist');

  if (existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get(/^(?!\/api\/|\/socket\.io\/|\/healthz$).*/, (_req, res) => {
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  function broadcastRoomState(roomCode: string): void {
    const room = roomManager.getRoom(roomCode);
    if (!room) return;
    io.to(room.code).emit(EVENTS.ROOM_STATE, room.getSnapshot());
  }

  function handleLeave(socket: Parameters<Parameters<typeof io.on>[1]>[0]): void {
    const result = roomManager.leaveBySocket(socket.id);
    if (!result) return;
    void socket.leave(result.room.code);
    if (!result.room.isEmpty) {
      broadcastRoomState(result.room.code);
      if (result.newHostId) {
        const nextHost = result.room.getPlayer(result.newHostId);
        if (nextHost) {
          const text = `${result.removed.name} left. ${nextHost.name} is now the host.`;
          io.to(result.room.code).emit(EVENTS.ROOM_NOTICE, {
            message: text,
            tone: 'info',
          });
          io.to(result.room.code).emit(EVENTS.CHAT_MESSAGE, {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            kind: 'system',
            text,
            timestamp: Date.now(),
          });
        }
      } else {
        const text = `${result.removed.name} left the room.`;
        io.to(result.room.code).emit(EVENTS.ROOM_NOTICE, {
          message: text,
          tone: 'info',
        });
        io.to(result.room.code).emit(EVENTS.CHAT_MESSAGE, {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          kind: 'system',
          text,
          timestamp: Date.now(),
        });
      }
    }
  }

  io.on('connection', (socket) => {
    socket.on(EVENTS.ROOM_CREATE, (payload, ack) => {
      if (typeof ack !== 'function') return;

      const name = sanitizeDisplayName(payload?.name);
      if (name.length < GAME_CONFIG.DISPLAY_NAME_MIN_LENGTH) {
        ack({ ok: false, error: 'Please enter a display name.' });
        return;
      }

      const prevMembership = roomManager.getMembership(socket.id);
      if (prevMembership) {
        handleLeave(socket);
      }

      const avatar = sanitizeAvatar(payload?.avatar);
      const { room, player } = roomManager.createRoom({
        socketId: socket.id,
        name,
        avatar,
        sessionToken: typeof payload?.sessionToken === 'string' ? payload.sessionToken : undefined,
      });

      void socket.join(room.code);
      const snapshot = room.getSnapshot();
      const drawingCommands = room.drawingLog.getCommands();
      socket.emit(EVENTS.ROOM_STATE, snapshot);
      socket.emit(EVENTS.DRAW_SYNC, { commands: drawingCommands });
      ack({
        ok: true,
        data: {
          room: snapshot,
          playerId: player.id,
          sessionToken: player.sessionToken,
          drawingCommands,
        },
      });
    });

    socket.on(EVENTS.ROOM_JOIN, (payload, ack) => {
      if (typeof ack !== 'function') return;

      const name = sanitizeDisplayName(payload?.name);
      if (name.length < GAME_CONFIG.DISPLAY_NAME_MIN_LENGTH) {
        ack({ ok: false, error: 'Please enter a display name.' });
        return;
      }

      const code = normalizeRoomCode(typeof payload?.code === 'string' ? payload.code : '');
      if (code.length !== GAME_CONFIG.ROOM_CODE_LENGTH) {
        ack({
          ok: false,
          error: `Room codes are ${GAME_CONFIG.ROOM_CODE_LENGTH} characters long.`,
        });
        return;
      }

      const targetRoom = roomManager.getRoom(code);
      if (!targetRoom) {
        ack({
          ok: false,
          error: 'Room not found. Check the code and try again.',
          code: 'NOT_FOUND',
        });
        return;
      }

      const prevMembership = roomManager.getMembership(socket.id);
      if (prevMembership && prevMembership.roomCode !== targetRoom.code) {
        handleLeave(socket);
      }

      const avatar = sanitizeAvatar(payload?.avatar);
      const result = roomManager.joinRoom({
        code,
        socketId: socket.id,
        name,
        avatar,
        sessionToken: typeof payload?.sessionToken === 'string' ? payload.sessionToken : undefined,
      });

      if (!result.ok) {
        ack({ ok: false, error: result.error, code: result.code });
        return;
      }

      void socket.join(result.room.code);
      const snapshot = result.room.getSnapshot();
      const drawingCommands = result.room.drawingLog.getCommands();
      io.to(result.room.code).emit(EVENTS.ROOM_STATE, snapshot);
      socket.emit(EVENTS.DRAW_SYNC, { commands: drawingCommands });
      result.room.sendPrivateStateTo(result.player);
      const joinMsg = result.reconnected
        ? `${result.player.name} reconnected.`
        : `${result.player.name} joined the ${result.room.phase === 'LOBBY' ? 'lobby' : 'game'}.`;
      socket.to(result.room.code).emit(EVENTS.ROOM_NOTICE, {
        message: joinMsg,
        tone: 'info',
      });
      io.to(result.room.code).emit(EVENTS.CHAT_MESSAGE, {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        kind: 'system',
        text: joinMsg,
        timestamp: Date.now(),
      });
      ack({
        ok: true,
        data: {
          room: snapshot,
          playerId: result.player.id,
          sessionToken: result.player.sessionToken,
          drawingCommands,
          reconnected: result.reconnected,
        },
      });
    });

    socket.on(EVENTS.ROOM_LEAVE, (ack) => {
      handleLeave(socket);
      if (typeof ack === 'function') {
        ack({ ok: true });
      }
    });

    socket.on(EVENTS.ROOM_UPDATE_SETTINGS, (patch, ack) => {
      const reply = typeof ack === 'function' ? ack : undefined;
      const context = roomManager.getRoomForSocket(socket.id);
      if (!context) {
        reply?.({ ok: false, error: 'You are not in a room.' });
        return;
      }

      if (!context.room.isHost(context.playerId)) {
        reply?.({ ok: false, error: 'Only the host can change room settings.' });
        return;
      }

      if (!settingsRateLimiter.allow(socket.id)) {
        reply?.({ ok: false, error: 'Slow down! Updating settings too fast.' });
        return;
      }

      const safePatch: Partial<RoomSettings> =
        patch && typeof patch === 'object' ? patch : {};

      const updated = context.room.updateSettings(context.playerId, safePatch);
      if (!updated) {
        reply?.({ ok: false, error: 'Could not update settings.' });
        return;
      }

      broadcastRoomState(context.room.code);
      reply?.({ ok: true, data: updated });
    });

    socket.on(EVENTS.DRAW_STROKE_CHUNK, (rawChunk) => {
      const context = roomManager.getRoomForSocket(socket.id);
      if (!context || !context.room.canDraw(context.playerId)) return;
      if (!drawRateLimiter.allow(socket.id)) return;

      const sanitized = sanitizeStrokeChunk(rawChunk);
      if (!sanitized) return;

      const accepted = context.room.drawingLog.appendStrokeChunk(sanitized);
      if (!accepted) return;

      socket.to(context.room.code).emit(EVENTS.DRAW_STROKE_CHUNK, accepted);
    });

    socket.on(EVENTS.DRAW_FILL, (rawFill) => {
      const context = roomManager.getRoomForSocket(socket.id);
      if (!context || !context.room.canDraw(context.playerId)) return;
      if (!drawRateLimiter.allow(socket.id)) return;

      const sanitized = sanitizeFillPayload(rawFill);
      if (!sanitized) return;

      const cmd = context.room.drawingLog.appendFill(sanitized);
      if (!cmd) return;

      socket.to(context.room.code).emit(EVENTS.DRAW_FILL, cmd);
    });

    socket.on(EVENTS.DRAW_CLEAR, (ack) => {
      const reply = typeof ack === 'function' ? ack : undefined;
      const context = roomManager.getRoomForSocket(socket.id);
      if (!context) {
        reply?.({ ok: false, error: 'You are not in a room.' });
        return;
      }
      if (!context.room.canDraw(context.playerId)) {
        reply?.({ ok: false, error: 'Only the current drawer can clear the canvas.' });
        return;
      }

      const cmd = context.room.drawingLog.clear();
      if (cmd) {
        io.to(context.room.code).emit(EVENTS.DRAW_CLEAR, cmd);
      }
      reply?.({ ok: true });
    });

    socket.on(EVENTS.DRAW_UNDO, (ack) => {
      const reply = typeof ack === 'function' ? ack : undefined;
      const context = roomManager.getRoomForSocket(socket.id);
      if (!context) {
        reply?.({ ok: false, error: 'You are not in a room.' });
        return;
      }
      if (!context.room.canDraw(context.playerId)) {
        reply?.({ ok: false, error: 'Only the current drawer can undo.' });
        return;
      }

      const removed = context.room.drawingLog.undo();
      if (removed) {
        io.to(context.room.code).emit(EVENTS.DRAW_SYNC, {
          commands: context.room.drawingLog.getCommands(),
        });
      }
      reply?.({ ok: true });
    });

    socket.on(EVENTS.GAME_START, (ack) => {
      const reply = typeof ack === 'function' ? ack : undefined;
      const context = roomManager.getRoomForSocket(socket.id);
      if (!context) {
        reply?.({ ok: false, error: 'You are not in a room.' });
        return;
      }

      const result = context.room.startGame(context.playerId);
      if (!result.ok) {
        reply?.({ ok: false, error: result.error });
        return;
      }
      reply?.({ ok: true });
    });

    socket.on(EVENTS.GAME_CHOOSE_WORD, (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : undefined;
      const context = roomManager.getRoomForSocket(socket.id);
      if (!context) {
        reply?.({ ok: false, error: 'You are not in a room.' });
        return;
      }

      const index = typeof payload?.index === 'number' ? payload.index : -1;
      const result = context.room.chooseWord(context.playerId, index);
      if (!result.ok) {
        reply?.({ ok: false, error: result.error });
        return;
      }
      reply?.({ ok: true });
    });

    socket.on(EVENTS.GAME_RETURN_LOBBY, (ack) => {
      const reply = typeof ack === 'function' ? ack : undefined;
      const context = roomManager.getRoomForSocket(socket.id);
      if (!context) {
        reply?.({ ok: false, error: 'You are not in a room.' });
        return;
      }

      const result = context.room.returnToLobby(context.playerId);
      if (!result.ok) {
        reply?.({ ok: false, error: result.error });
        return;
      }
      reply?.({ ok: true });
    });

    socket.on(EVENTS.DRAWING_VOTE, (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : undefined;
      const context = roomManager.getRoomForSocket(socket.id);
      if (!context) {
        reply?.({ ok: false, error: 'You are not in a room.' });
        return;
      }
      if (!voteRateLimiter.allow(socket.id)) {
        reply?.({ ok: false, error: 'Slow down! Voting too fast.' });
        return;
      }
      const vote = payload?.vote as DrawingVoteValue;
      const result = context.room.voteDrawing(context.playerId, vote);
      if (!result.ok) {
        reply?.({ ok: false, error: result.error });
        return;
      }
      reply?.({ ok: true });
    });

    socket.on(EVENTS.CHAT_SEND, (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : undefined;
      const context = roomManager.getRoomForSocket(socket.id);
      if (!context) {
        reply?.({ ok: false, error: 'You are not in a room.' });
        return;
      }

      if (!chatRateLimiter.allow(socket.id)) {
        reply?.({ ok: false, error: 'Slow down! Sending messages too fast.' });
        return;
      }

      const rawText = typeof payload?.text === 'string' ? payload.text : '';
      const result = context.room.handleChat(context.playerId, rawText);
      if (!result.ok) {
        reply?.({ ok: false, error: result.error });
        return;
      }
      reply?.({ ok: true });
    });

    socket.on(EVENTS.ROOM_VOTE_KICK, (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : undefined;
      const context = roomManager.getRoomForSocket(socket.id);
      if (!context) {
        reply?.({ ok: false, error: 'You are not in a room.' });
        return;
      }
      if (!kickRateLimiter.allow(socket.id)) {
        reply?.({ ok: false, error: 'Slow down! Too many kick votes.' });
        return;
      }
      const targetId = typeof payload?.targetId === 'string' ? payload.targetId : '';
      const result = context.room.voteKick(context.playerId, targetId);
      if (!result.ok) {
        reply?.({ ok: false, error: result.error });
        return;
      }
      reply?.({ ok: true });
    });

    socket.on(EVENTS.ROOM_HOST_KICK, (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : undefined;
      const context = roomManager.getRoomForSocket(socket.id);
      if (!context) {
        reply?.({ ok: false, error: 'You are not in a room.' });
        return;
      }
      if (!kickRateLimiter.allow(socket.id)) {
        reply?.({ ok: false, error: 'Slow down!' });
        return;
      }
      const targetId = typeof payload?.targetId === 'string' ? payload.targetId : '';
      const result = context.room.hostKick(context.playerId, targetId);
      if (!result.ok) {
        reply?.({ ok: false, error: result.error });
        return;
      }
      reply?.({ ok: true });
    });

    socket.on('disconnect', () => {
      settingsRateLimiter.clear(socket.id);
      drawRateLimiter.clear(socket.id);
      chatRateLimiter.clear(socket.id);
      kickRateLimiter.clear(socket.id);
      voteRateLimiter.clear(socket.id);

      const disconnected = roomManager.disconnectBySocket(socket.id);
      if (disconnected && !disconnected.endedDrawerTurn && !disconnected.room.isEmpty) {
        broadcastRoomState(disconnected.room.code);
      }
    });
  });

  async function close(): Promise<void> {
    roomManager.dispose();
    await new Promise<void>((resolve) => {
      io.close(() => {
        if (httpServer.listening) {
          httpServer.close(() => resolve());
        } else {
          resolve();
        }
      });
    });
  }

  return { app, httpServer, io, roomManager, close };
}
