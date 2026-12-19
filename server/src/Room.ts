import { randomUUID } from 'node:crypto';
import {
  createDefaultSettings,
  mergeAndClampSettings,
  parseCustomWords,
  type AvatarConfig,
  type GamePhase,
  type PlayerSummary,
  type RoomSettings,
  type RoomSnapshot,
} from '@terivobatein/shared';

import { DrawingLog } from './DrawingLog.js';

export interface PlayerRecord {
  id: string;
  sessionToken: string;
  socketId: string;
  name: string;
  avatar: AvatarConfig;
  score: number;
  isDrawing: boolean;
  hasGuessed: boolean;
  connected: boolean;
  joinedAt: number;
}

export class Room {
  readonly code: string;
  phase: GamePhase = 'LOBBY';
  settings: RoomSettings;
  hostId: string | null = null;
  round = 0;
  turnDrawerId: string | null = null;
  readonly drawingLog = new DrawingLog();

  private readonly players = new Map<string, PlayerRecord>();

  constructor(code: string) {
    this.code = code;
    this.settings = createDefaultSettings();
  }

  get playerCount(): number {
    return this.players.size;
  }

  get isEmpty(): boolean {
    return this.players.size === 0;
  }

  isFull(): boolean {
    return this.players.size >= this.settings.maxPlayers;
  }

  isHost(playerId: string): boolean {
    return this.hostId === playerId;
  }

  /**
   * Who is allowed to draw right now.
   * During LOBBY (before Milestone 4's game loop), the host holds the brush
   * so canvas sync can be used and tested with strict server-side gating.
   */
  getActiveDrawerId(): string | null {
    if (this.phase === 'LOBBY') {
      return this.hostId;
    }
    return this.turnDrawerId;
  }

  canDraw(playerId: string): boolean {
    const active = this.getActiveDrawerId();
    return active !== null && active === playerId;
  }

  addPlayer(params: {
    socketId: string;
    name: string;
    avatar: AvatarConfig;
    sessionToken?: string;
  }): PlayerRecord {
    const id = randomUUID();
    const sessionToken =
      params.sessionToken && params.sessionToken.length >= 16 && params.sessionToken.length <= 128
        ? params.sessionToken
        : randomUUID();

    const record: PlayerRecord = {
      id,
      sessionToken,
      socketId: params.socketId,
      name: params.name,
      avatar: params.avatar,
      score: 0,
      isDrawing: false,
      hasGuessed: false,
      connected: true,
      joinedAt: Date.now(),
    };

    this.players.set(id, record);
    if (!this.hostId) {
      this.hostId = id;
    }
    if (this.phase === 'LOBBY') {
      this.turnDrawerId = this.hostId;
    }

    return record;
  }

  removePlayer(playerId: string): { removed: PlayerRecord | null; newHostId: string | null } {
    const existing = this.players.get(playerId);
    if (!existing) {
      return { removed: null, newHostId: null };
    }

    this.players.delete(playerId);

    let newHostId: string | null = null;
    if (this.hostId === playerId) {
      const next = this.players.values().next().value;
      if (next) {
        this.hostId = next.id;
        newHostId = next.id;
      } else {
        this.hostId = null;
      }
      if (this.phase === 'LOBBY') {
        this.turnDrawerId = this.hostId;
      }
    }

    return { removed: existing, newHostId };
  }

  getPlayer(playerId: string): PlayerRecord | undefined {
    return this.players.get(playerId);
  }

  updateSettings(actorPlayerId: string, patch: Partial<RoomSettings>): RoomSettings | null {
    if (!this.isHost(actorPlayerId)) {
      return null;
    }
    this.settings = mergeAndClampSettings(this.settings, patch, this.players.size);
    return this.settings;
  }

  getSnapshot(): RoomSnapshot {
    const players: PlayerSummary[] = Array.from(this.players.values()).map((player) => ({
      id: player.id,
      name: player.name,
      avatar: player.avatar,
      score: player.score,
      isHost: this.hostId === player.id,
      isDrawing: player.isDrawing,
      hasGuessed: player.hasGuessed,
      connected: player.connected,
    }));

    return {
      code: this.code,
      phase: this.phase,
      settings: { ...this.settings },
      players,
      customWordCount: parseCustomWords(this.settings.customWordsRaw).length,
      round: this.round,
      totalRounds: this.settings.rounds,
      turnDrawerId: this.getActiveDrawerId(),
    };
  }
}
