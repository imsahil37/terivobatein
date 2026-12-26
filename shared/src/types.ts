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
  rank: number;
  isHost: boolean;
  isDrawing: boolean;
  hasGuessed: boolean;
  connected: boolean;
}

export interface TurnPlayerScore {
  playerId: string;
  name: string;
  gained: number;
  total: number;
  isDrawer: boolean;
}

export type DrawingVoteValue = 'like' | 'dislike';

export interface DrawingVoteSummary {
  likes: number;
  dislikes: number;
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
  phaseEndsAt: number | null;
  wordHint: string | null;
  revealedWord: string | null;
  turnScores: TurnPlayerScore[] | null;
  firstGuessTriggered: boolean;
  kickVotes: Record<string, number>;
  kickVotesNeeded: number;
  drawingVotes: DrawingVoteSummary;
}

export type ChatMessageKind =
  | 'chat'
  | 'private_chat'
  | 'system'
  | 'correct'
  | 'close'
  | 'like'
  | 'dislike';

export interface ChatMessage {
  id: string;
  kind: ChatMessageKind;
  text: string;
  senderId?: string;
  senderName?: string;
  timestamp: number;
}

export interface WordChoicesPayload {
  words: string[];
  expiresAt: number;
}

export interface SecretWordPayload {
  word: string;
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
  reconnected?: boolean;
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
  ROOM_VOTE_KICK: 'room:vote_kick',
  ROOM_HOST_KICK: 'room:host_kick',
  ROOM_KICKED: 'room:kicked',
  GAME_START: 'game:start',
  GAME_WORD_CHOICES: 'game:word_choices',
  GAME_CHOOSE_WORD: 'game:choose_word',
  GAME_SECRET_WORD: 'game:secret_word',
  GAME_RETURN_LOBBY: 'game:return_lobby',
  DRAWING_VOTE: 'game:drawing_vote',
  CHAT_SEND: 'chat:send',
  CHAT_MESSAGE: 'chat:message',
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
  [EVENTS.ROOM_VOTE_KICK]: (
    payload: { targetId: string },
    ack?: (response: SocketAck) => void,
  ) => void;
  [EVENTS.ROOM_HOST_KICK]: (
    payload: { targetId: string },
    ack?: (response: SocketAck) => void,
  ) => void;
  [EVENTS.GAME_START]: (ack?: (response: SocketAck) => void) => void;
  [EVENTS.GAME_CHOOSE_WORD]: (payload: { index: number }, ack?: (response: SocketAck) => void) => void;
  [EVENTS.GAME_RETURN_LOBBY]: (ack?: (response: SocketAck) => void) => void;
  [EVENTS.DRAWING_VOTE]: (
    payload: { vote: DrawingVoteValue },
    ack?: (response: SocketAck) => void,
  ) => void;
  [EVENTS.CHAT_SEND]: (payload: { text: string }, ack?: (response: SocketAck) => void) => void;
  [EVENTS.DRAW_STROKE_CHUNK]: (payload: StrokeChunkPayload) => void;
  [EVENTS.DRAW_FILL]: (payload: FillPayload) => void;
  [EVENTS.DRAW_CLEAR]: (ack?: (response: SocketAck) => void) => void;
  [EVENTS.DRAW_UNDO]: (ack?: (response: SocketAck) => void) => void;
}

export interface ServerToClientEvents {
  [EVENTS.ROOM_STATE]: (snapshot: RoomSnapshot) => void;
  [EVENTS.ROOM_NOTICE]: (payload: { message: string; tone?: 'info' | 'warn' }) => void;
  [EVENTS.ROOM_ERROR]: (payload: { message: string }) => void;
  [EVENTS.ROOM_KICKED]: (payload: { reason: string }) => void;
  [EVENTS.GAME_WORD_CHOICES]: (payload: WordChoicesPayload) => void;
  [EVENTS.GAME_SECRET_WORD]: (payload: SecretWordPayload) => void;
  [EVENTS.CHAT_MESSAGE]: (payload: ChatMessage) => void;
  [EVENTS.DRAW_STROKE_CHUNK]: (payload: StrokeChunkPayload) => void;
  [EVENTS.DRAW_FILL]: (command: FillCommand) => void;
  [EVENTS.DRAW_CLEAR]: (command: ClearCommand) => void;
  [EVENTS.DRAW_SYNC]: (payload: DrawSyncPayload) => void;
}

export interface VoiceTokenRequest {
  roomCode: string;
  sessionToken: string;
}

export interface VoiceTokenResponse {
  url: string;
  token: string;
  roomName: string;
  identity: string;
}
