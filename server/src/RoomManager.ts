import { randomInt } from 'node:crypto';
import {
  GAME_CONFIG,
  normalizeRoomCode,
  type AvatarConfig,
} from '@terivobatein/shared';
import { Room, type PlayerRecord, type RoomCallbacks, type RoomTimingConfig } from './Room.js';
import type { WordService } from './WordService.js';

export interface SocketMembership {
  roomCode: string;
  playerId: string;
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly socketMembership = new Map<string, SocketMembership>();
  private readonly cleanupTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly options: {
      wordService?: WordService;
      timings?: Partial<RoomTimingConfig>;
      callbacks?: RoomCallbacks;
      emptyRoomTtlMs?: number;
    } = {},
  ) {}

  get roomCount(): number {
    return this.rooms.size;
  }

  generateUniqueCode(): string {
    const alphabet = GAME_CONFIG.ROOM_CODE_ALPHABET;
    const length = GAME_CONFIG.ROOM_CODE_LENGTH;

    for (let attempt = 0; attempt < 50; attempt += 1) {
      let code = '';
      for (let i = 0; i < length; i += 1) {
        code += alphabet[randomInt(alphabet.length)];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }

    throw new Error('Could not generate a unique room code');
  }

  createRoom(params: {
    socketId: string;
    name: string;
    avatar: AvatarConfig;
    sessionToken?: string;
  }): { room: Room; player: PlayerRecord } {
    this.leaveBySocket(params.socketId);
    const code = this.generateUniqueCode();
    const room = new Room(code, {
      wordService: this.options.wordService,
      timings: this.options.timings,
      callbacks: this.options.callbacks,
    });
    const player = room.addPlayer(params);
    this.rooms.set(code, room);
    this.socketMembership.set(params.socketId, { roomCode: code, playerId: player.id });
    return { room, player };
  }

  joinRoom(params: {
    code: string;
    socketId: string;
    name: string;
    avatar: AvatarConfig;
    sessionToken?: string;
  }):
    | { ok: true; room: Room; player: PlayerRecord; reconnected: boolean }
    | { ok: false; error: string; code: 'NOT_FOUND' | 'FULL' | 'KICKED' } {
    const normalized = normalizeRoomCode(params.code);
    const room = this.rooms.get(normalized);
    if (!room) {
      return { ok: false, error: 'Room not found. Check the code and try again.', code: 'NOT_FOUND' };
    }

    if (room.isTokenKicked(params.sessionToken)) {
      return { ok: false, error: 'You were kicked from this room.', code: 'KICKED' };
    }

    // Reconnect into held seat if matching session token already exists in this room
    const heldPlayer = room.findPlayerBySessionToken(params.sessionToken);
    if (heldPlayer) {
      const existingMembership = this.socketMembership.get(params.socketId);
      if (existingMembership && existingMembership.roomCode !== normalized) {
        this.leaveBySocket(params.socketId);
      }
      this.cancelCleanup(normalized);
      const { player, previousSocketId, wasDisconnected } = room.reconnectPlayer({
        player: heldPlayer,
        socketId: params.socketId,
        name: params.name,
        avatar: params.avatar,
      });
      if (previousSocketId && previousSocketId !== params.socketId) {
        this.socketMembership.delete(previousSocketId);
      }
      this.socketMembership.set(params.socketId, { roomCode: normalized, playerId: player.id });
      return { ok: true, room, player, reconnected: wasDisconnected };
    }

    const existingMembership = this.socketMembership.get(params.socketId);
    const alreadyInThisRoom = existingMembership?.roomCode === normalized;
    if (!alreadyInThisRoom && room.isFull()) {
      return { ok: false, error: 'This room is full.', code: 'FULL' };
    }

    if (existingMembership) {
      this.leaveBySocket(params.socketId);
    }

    this.cancelCleanup(normalized);
    const player = room.addPlayer({
      socketId: params.socketId,
      name: params.name,
      avatar: params.avatar,
      sessionToken: params.sessionToken,
    });
    this.socketMembership.set(params.socketId, { roomCode: normalized, playerId: player.id });
    return { ok: true, room, player, reconnected: false };
  }

  getRoom(code: string): Room | undefined {
    return this.rooms.get(normalizeRoomCode(code));
  }

  getMembership(socketId: string): SocketMembership | undefined {
    return this.socketMembership.get(socketId);
  }

  getRoomForSocket(socketId: string): { room: Room; playerId: string } | null {
    const membership = this.socketMembership.get(socketId);
    if (!membership) return null;
    const room = this.rooms.get(membership.roomCode);
    if (!room) {
      this.socketMembership.delete(socketId);
      return null;
    }
    return { room, playerId: membership.playerId };
  }

  leaveBySocket(socketId: string): {
    room: Room;
    removed: PlayerRecord;
    newHostId: string | null;
  } | null {
    const membership = this.socketMembership.get(socketId);
    if (!membership) return null;
    this.socketMembership.delete(socketId);

    const room = this.rooms.get(membership.roomCode);
    if (!room) return null;

    const { removed, newHostId } = room.removePlayer(membership.playerId);
    if (!removed) return null;

    if (room.isEmpty) {
      this.scheduleCleanup(room.code);
    }

    return { room, removed, newHostId };
  }

  disconnectBySocket(socketId: string): {
    room: Room;
    player: PlayerRecord;
    endedDrawerTurn: boolean;
  } | null {
    const membership = this.socketMembership.get(socketId);
    if (!membership) return null;
    this.socketMembership.delete(socketId);

    const room = this.rooms.get(membership.roomCode);
    if (!room) return null;

    const result = room.disconnectPlayer(membership.playerId);
    if (!result) return null;

    return { room, player: result.player, endedDrawerTurn: result.endedDrawerTurn };
  }

  dropSocketMapping(socketId: string): void {
    if (socketId) {
      this.socketMembership.delete(socketId);
    }
  }

  checkAndScheduleCleanup(code: string): void {
    const room = this.rooms.get(code);
    if (room && room.isEmpty) {
      this.scheduleCleanup(code);
    }
  }

  private scheduleCleanup(code: string): void {
    this.cancelCleanup(code);
    const ttl = this.options.emptyRoomTtlMs ?? GAME_CONFIG.EMPTY_ROOM_TTL_MS;
    const timer = setTimeout(() => {
      const room = this.rooms.get(code);
      if (room && room.isEmpty) {
        room.dispose();
        this.rooms.delete(code);
      }
      this.cleanupTimers.delete(code);
    }, ttl);
    timer.unref?.();
    this.cleanupTimers.set(code, timer);
  }

  private cancelCleanup(code: string): void {
    const existing = this.cleanupTimers.get(code);
    if (existing) {
      clearTimeout(existing);
      this.cleanupTimers.delete(code);
    }
  }

  dispose(): void {
    for (const timer of this.cleanupTimers.values()) {
      clearTimeout(timer);
    }
    this.cleanupTimers.clear();
    for (const room of this.rooms.values()) {
      room.dispose();
    }
  }
}
