import type { AVATAR_OPTIONS } from './config.js';

export type AvatarColor = (typeof AVATAR_OPTIONS.colors)[number];
export type AvatarEyes = (typeof AVATAR_OPTIONS.eyes)[number];
export type AvatarMouth = (typeof AVATAR_OPTIONS.mouths)[number];
export type AvatarAccessory = (typeof AVATAR_OPTIONS.accessories)[number];

export interface AvatarConfig {
  color: string;
  eyes: AvatarEyes;
  mouth: AvatarMouth;
  accessory: AvatarAccessory;
}

export type GamePhase =
  | 'LOBBY'
  | 'CHOOSING_WORD'
  | 'DRAWING'
  | 'TURN_END'
  | 'GAME_END';

export interface RoomSettings {
  maxPlayers: number;
  drawTimeSec: number;
  rounds: number;
  wordChoices: number;
  hints: number;
  customWordsRaw: string;
  customWordsOnly: boolean;
  autoMuteDrawer: boolean;
}

export interface PlayerSummary {
  id: string;
  name: string;
  avatar: AvatarConfig;
  score: number;
  isHost: boolean;
  isDrawing: boolean;
  hasGuessed: boolean;
  connected: boolean;
}

export interface RoomSnapshot {
  code: string;
  phase: GamePhase;
  settings: RoomSettings;
  players: PlayerSummary[];
  customWordCount: number;
  round: number;
  totalRounds: number;
  turnDrawerId: string | null;
}

export interface DrawPoint {
  x: number;
  y: number;
}

export interface StrokeCommand {
  type: 'stroke';
  id: string;
  color: string;
  size: number;
  isEraser: boolean;
  points: DrawPoint[];
}

export interface FillCommand {
  type: 'fill';
  id: string;
  x: number;
  y: number;
  color: string;
}

export interface ClearCommand {
  type: 'clear';
  id: string;
}

export type DrawingCommand = StrokeCommand | FillCommand | ClearCommand;

export interface FillPayload {
  id: string;
  x: number;
  y: number;
  color: string;
}

export interface StrokeChunkPayload {
  id: string;
  color: string;
  size: number;
  isEraser: boolean;
  points: DrawPoint[];
  done?: boolean;
}

export interface DrawSyncPayload {
  commands: DrawingCommand[];
}

export interface JoinRoomSuccess {
  room: RoomSnapshot;
  playerId: string;
  sessionToken: string;
  drawingCommands: DrawingCommand[];
}

export type SocketAck<T = void> =
  | ([T] extends [void] ? { ok: true } : { ok: true; data: T })
  | { ok: false; error: string; code?: string };

export const EVENTS = {
  ROOM_CREATE: 'room:create',
  ROOM_JOIN: 'room:join',
  ROOM_LEAVE: 'room:leave',
  ROOM_UPDATE_SETTINGS: 'room:update_settings',
  ROOM_STATE: 'room:state',
  ROOM_ERROR: 'room:error',
  ROOM_NOTICE: 'room:notice',
  GAME_START: 'game:start',
  DRAW_STROKE_CHUNK: 'draw:stroke_chunk',
  DRAW_FILL: 'draw:fill',
  DRAW_CLEAR: 'draw:clear',
  DRAW_UNDO: 'draw:undo',
  DRAW_SYNC: 'draw:sync',
} as const;

export interface CreateRoomPayload {
  name: string;
  avatar: AvatarConfig;
  sessionToken?: string;
}

export interface JoinRoomPayload {
  code: string;
  name: string;
  avatar: AvatarConfig;
  sessionToken?: string;
}

export interface ClientToServerEvents {
  [EVENTS.ROOM_CREATE]: (
    payload: CreateRoomPayload,
    ack: (response: SocketAck<JoinRoomSuccess>) => void,
  ) => void;
  [EVENTS.ROOM_JOIN]: (
    payload: JoinRoomPayload,
    ack: (response: SocketAck<JoinRoomSuccess>) => void,
  ) => void;
  [EVENTS.ROOM_LEAVE]: (ack?: (response: SocketAck) => void) => void;
  [EVENTS.ROOM_UPDATE_SETTINGS]: (
    payload: Partial<RoomSettings>,
    ack?: (response: SocketAck<RoomSettings>) => void,
  ) => void;
  [EVENTS.GAME_START]: (ack?: (response: SocketAck) => void) => void;
  [EVENTS.DRAW_STROKE_CHUNK]: (payload: StrokeChunkPayload) => void;
  [EVENTS.DRAW_FILL]: (payload: FillPayload) => void;
  [EVENTS.DRAW_CLEAR]: (ack?: (response: SocketAck) => void) => void;
  [EVENTS.DRAW_UNDO]: (ack?: (response: SocketAck) => void) => void;
}

export interface ServerToClientEvents {
  [EVENTS.ROOM_STATE]: (snapshot: RoomSnapshot) => void;
  [EVENTS.ROOM_NOTICE]: (payload: { message: string; tone?: 'info' | 'warn' }) => void;
  [EVENTS.ROOM_ERROR]: (payload: { message: string }) => void;
  [EVENTS.DRAW_STROKE_CHUNK]: (payload: StrokeChunkPayload) => void;
  [EVENTS.DRAW_FILL]: (command: FillCommand) => void;
  [EVENTS.DRAW_CLEAR]: (command: ClearCommand) => void;
  [EVENTS.DRAW_SYNC]: (payload: DrawSyncPayload) => void;
}
