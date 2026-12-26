import { randomInt, randomUUID } from 'node:crypto';
import {
  createDefaultSettings,
  GAME_CONFIG,
  mergeAndClampSettings,
  parseCustomWords,
  type AvatarConfig,
  type ChatMessage,
  type DrawingVoteSummary,
  type DrawingVoteValue,
  type GamePhase,
  type PlayerSummary,
  type RoomSettings,
  type RoomSnapshot,
  type TurnPlayerScore,
} from '@terivobatein/shared';
import { DrawingLog } from './DrawingLog.js';
import { evaluateGuess, normalizeGuess } from './GuessService.js';
import {
  computeHintRevealElapsedSec,
  formatWordHint,
  pickRandomUnrevealedIndex,
} from './HintService.js';
import {
  calculateDrawerPoints,
  calculateGuesserPoints,
  computeRankMap,
} from './ScoreService.js';
import { WordService } from './WordService.js';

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

export interface RoomTimingConfig {
  wordChoiceMs: number;
  firstGuessCapMs: number;
  turnEndMs: number;
  gameEndMs: number;
  reconnectGraceMs: number;
  drawTimeOverrideMs?: number;
}

export interface RoomCallbacks {
  onStateChange: (room: Room) => void;
  onCanvasReset: (room: Room) => void;
  onWordChoices: (socketId: string, words: string[], expiresAt: number) => void;
  onSecretWord: (socketId: string, word: string) => void;
  onChatToAll: (room: Room, message: ChatMessage) => void;
  onChatToSocket: (socketId: string, message: ChatMessage) => void;
  onChatToSockets: (socketIds: string[], message: ChatMessage) => void;
  onPlayerKicked?: (room: Room, player: PlayerRecord, reason: string) => void;
  onSeatExpired?: (room: Room, player: PlayerRecord, newHostId: string | null) => void;
}

export function createDefaultRoomTimings(): RoomTimingConfig {
  return {
    wordChoiceMs: GAME_CONFIG.WORD_CHOICE_TIME_SEC * 1000,
    firstGuessCapMs: GAME_CONFIG.FIRST_GUESS_CAP_SEC * 1000,
    turnEndMs: GAME_CONFIG.TURN_END_DURATION_SEC * 1000,
    gameEndMs: GAME_CONFIG.GAME_END_DURATION_SEC * 1000,
    reconnectGraceMs: GAME_CONFIG.RECONNECT_GRACE_MS,
  };
}

function makeChatMessage(
  kind: ChatMessage['kind'],
  text: string,
  sender?: { id: string; name: string },
): ChatMessage {
  return {
    id: randomUUID(),
    kind,
    text,
    senderId: sender?.id,
    senderName: sender?.name,
    timestamp: Date.now(),
  };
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
  private readonly wordService: WordService;
  private readonly timings: RoomTimingConfig;
  private readonly callbacks: RoomCallbacks | null;

  // Game loop state
  private turnOrder: string[] = [];
  private pendingNextRoundPlayers: string[] = [];
  private turnOrderIndex = 0;
  private usedWordsNormalized = new Set<string>();
  private wordChoices: string[] = [];
  private secretWord: string | null = null;
  private revealedHintIndices = new Set<number>();
  private phaseEndsAt: number | null = null;
  private drawDurationMs = 0;
  private firstGuessTriggered = false;
  private turnGuesserGains = new Map<string, number>();
  private revealedWord: string | null = null;
  private turnScores: TurnPlayerScore[] | null = null;

  // Reconnection & moderation state
  private readonly disconnectTimers = new Map<string, NodeJS.Timeout>();
  private readonly kickVotes = new Map<string, Set<string>>();
  private readonly kickedTokens = new Set<string>();
  private readonly drawingVotes = new Map<string, DrawingVoteValue>();

  private phaseTimer: NodeJS.Timeout | null = null;
  private hintTimers: NodeJS.Timeout[] = [];

  constructor(
    code: string,
    options: {
      wordService?: WordService;
      timings?: Partial<RoomTimingConfig>;
      callbacks?: RoomCallbacks;
    } = {},
  ) {
    this.code = code;
    this.settings = createDefaultSettings();
    this.wordService = options.wordService ?? new WordService();
    this.timings = { ...createDefaultRoomTimings(), ...options.timings };
    this.callbacks = options.callbacks ?? null;
  }

  get playerCount(): number {
    return this.players.size;
  }

  get connectedPlayerCount(): number {
    let count = 0;
    for (const p of this.players.values()) {
      if (p.connected) count += 1;
    }
    return count;
  }

  get isEmpty(): boolean {
    return this.players.size === 0;
  }

  isTokenKicked(sessionToken: string | undefined): boolean {
    return Boolean(sessionToken && this.kickedTokens.has(sessionToken));
  }

  findPlayerBySessionToken(sessionToken: string | undefined): PlayerRecord | undefined {
    if (!sessionToken || sessionToken.length < 16) return undefined;
    for (const player of this.players.values()) {
      if (player.sessionToken === sessionToken) {
        return player;
      }
    }
    return undefined;
  }

  getKickVotesNeeded(): number {
    return Math.max(2, Math.floor(this.connectedPlayerCount / 2) + 1);
  }

  isFull(): boolean {
    return this.players.size >= this.settings.maxPlayers;
  }

  isHost(playerId: string): boolean {
    return this.hostId === playerId;
  }

  getActiveDrawerId(): string | null {
    if (this.phase === 'LOBBY') {
      return this.hostId;
    }
    return this.turnDrawerId;
  }

  /**
   * Drawing is allowed strictly by the host in LOBBY (preview canvas)
   * and strictly by the active turn drawer during DRAWING.
   */
  canDraw(playerId: string): boolean {
    if (this.phase === 'LOBBY') {
      return this.hostId !== null && this.hostId === playerId;
    }
    if (this.phase === 'DRAWING') {
      return this.turnDrawerId !== null && this.turnDrawerId === playerId;
    }
    return false;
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
    } else if (!this.turnOrder.includes(id) && !this.pendingNextRoundPlayers.includes(id)) {
      // Mid-game joiners observe and guess now, and draw starting next round
      this.pendingNextRoundPlayers.push(id);
    }

    return record;
  }

  reconnectPlayer(params: {
    player: PlayerRecord;
    socketId: string;
    name: string;
    avatar: AvatarConfig;
  }): { player: PlayerRecord; previousSocketId: string; wasDisconnected: boolean } {
    const { player } = params;
    const wasDisconnected = !player.connected;
    const previousSocketId = player.socketId;

    this.cancelDisconnectTimer(player.id);
    player.socketId = params.socketId;
    player.connected = true;
    player.name = params.name;
    player.avatar = params.avatar;

    return { player, previousSocketId, wasDisconnected };
  }

  /**
   * Marks a player temporarily disconnected and holds their seat for `reconnectGraceMs`.
   * If they were the active drawer, ends the current turn immediately with 0 drawer points
   * so the rest of the room never stalls.
   */
  disconnectPlayer(playerId: string): { player: PlayerRecord; endedDrawerTurn: boolean } | null {
    const player = this.players.get(playerId);
    if (!player) return null;

    const wasDrawer = this.turnDrawerId === playerId;
    player.connected = false;
    player.socketId = '';

    let endedDrawerTurn = false;
    if (
      wasDrawer &&
      (this.phase === 'CHOOSING_WORD' || this.phase === 'DRAWING')
    ) {
      endedDrawerTurn = true;
      this.callbacks?.onChatToAll(
        this,
        makeChatMessage('system', `${player.name} disconnected. Ending their turn.`),
      );
      this.endTurn('drawer_left');
    } else if (this.phase === 'DRAWING' && this.allNonDrawersGuessed()) {
      this.endTurn('all_guessed');
    }

    this.cancelDisconnectTimer(playerId);
    const timer = setTimeout(() => {
      this.disconnectTimers.delete(playerId);
      const current = this.players.get(playerId);
      if (!current || current.connected) return;
      const { removed, newHostId } = this.removePlayer(playerId);
      if (removed) {
        this.callbacks?.onSeatExpired?.(this, removed, newHostId);
      }
    }, this.timings.reconnectGraceMs);
    timer.unref?.();
    this.disconnectTimers.set(playerId, timer);

    return { player, endedDrawerTurn };
  }

  voteKick(
    voterId: string,
    targetId: string,
  ):
    | { ok: true; kicked: PlayerRecord | null; votes: number; needed: number; newHostId: string | null }
    | { ok: false; error: string } {
    const voter = this.players.get(voterId);
    const target = this.players.get(targetId);
    if (!voter || !target) {
      return { ok: false, error: 'Player not found.' };
    }
    if (!voter.connected) {
      return { ok: false, error: 'You must be connected to vote.' };
    }
    if (voterId === targetId) {
      return { ok: false, error: 'You cannot vote to kick yourself.' };
    }
    if (this.connectedPlayerCount < 3) {
      return { ok: false, error: 'Need at least 3 players to vote kick.' };
    }

    let voters = this.kickVotes.get(targetId);
    if (!voters) {
      voters = new Set<string>();
      this.kickVotes.set(targetId, voters);
    }
    const added = !voters.has(voterId);
    voters.add(voterId);

    const needed = this.getKickVotesNeeded();
    const votes = this.countConnectedVotes(targetId);

    if (votes >= needed) {
      const result = this.kickPlayer(targetId, 'You were kicked from the room by player vote.');
      if (result) {
        this.callbacks?.onChatToAll(
          this,
          makeChatMessage('system', `${target.name} was kicked by vote (${votes}/${needed}).`),
        );
        this.callbacks?.onStateChange(this);
        return { ok: true, kicked: result.removed, votes, needed, newHostId: result.newHostId };
      }
    }

    if (added) {
      this.callbacks?.onChatToAll(
        this,
        makeChatMessage('system', `${voter.name} voted to kick ${target.name} (${votes}/${needed}).`),
      );
      this.callbacks?.onStateChange(this);
    }

    return { ok: true, kicked: null, votes, needed, newHostId: null };
  }

  hostKick(
    actorId: string,
    targetId: string,
  ):
    | { ok: true; kicked: PlayerRecord; newHostId: string | null }
    | { ok: false; error: string } {
    if (!this.isHost(actorId)) {
      return { ok: false, error: 'Only the host can kick players directly.' };
    }
    if (actorId === targetId) {
      return { ok: false, error: 'You cannot kick yourself.' };
    }
    const target = this.players.get(targetId);
    if (!target) {
      return { ok: false, error: 'Player not found.' };
    }

    const result = this.kickPlayer(targetId, 'You were kicked from the room by the host.');
    if (!result) {
      return { ok: false, error: 'Could not kick player.' };
    }

    this.callbacks?.onChatToAll(
      this,
      makeChatMessage('system', `${target.name} was kicked by the host.`),
    );
    this.callbacks?.onStateChange(this);
    return { ok: true, kicked: result.removed, newHostId: result.newHostId };
  }

  private kickPlayer(
    targetId: string,
    reason: string,
  ): { removed: PlayerRecord; newHostId: string | null } | null {
    const target = this.players.get(targetId);
    if (!target) return null;

    this.kickedTokens.add(target.sessionToken);
    const snapshot = { ...target };
    const { removed, newHostId } = this.removePlayer(targetId);
    if (!removed) return null;

    this.callbacks?.onPlayerKicked?.(this, snapshot, reason);
    return { removed, newHostId };
  }

  private countConnectedVotes(targetId: string): number {
    const voters = this.kickVotes.get(targetId);
    if (!voters) return 0;
    let count = 0;
    for (const voterId of voters) {
      const voter = this.players.get(voterId);
      if (voter && voter.connected) count += 1;
    }
    return count;
  }

  private clearVotesFor(playerId: string): void {
    this.kickVotes.delete(playerId);
    for (const voters of this.kickVotes.values()) {
      voters.delete(playerId);
    }
  }

  private cancelDisconnectTimer(playerId: string): void {
    const timer = this.disconnectTimers.get(playerId);
    if (timer) {
      clearTimeout(timer);
      this.disconnectTimers.delete(playerId);
    }
  }

  removePlayer(playerId: string): { removed: PlayerRecord | null; newHostId: string | null } {
    const existing = this.players.get(playerId);
    if (!existing) {
      return { removed: null, newHostId: null };
    }

    this.cancelDisconnectTimer(playerId);
    this.clearVotesFor(playerId);
    this.drawingVotes.delete(playerId);
    const wasDrawer = this.turnDrawerId === playerId;
    this.players.delete(playerId);
    this.pendingNextRoundPlayers = this.pendingNextRoundPlayers.filter((id) => id !== playerId);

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

    // Handle active game interruptions
    if (this.phase !== 'LOBBY') {
      if (this.players.size < GAME_CONFIG.MIN_PLAYERS_TO_START || this.connectedPlayerCount === 0) {
        this.callbacks?.onChatToAll(
          this,
          makeChatMessage('system', 'Not enough players left — returning to the lobby.'),
        );
        this.returnToLobby();
      } else if (wasDrawer && (this.phase === 'CHOOSING_WORD' || this.phase === 'DRAWING')) {
        this.callbacks?.onChatToAll(
          this,
          makeChatMessage('system', `${existing.name} left during their turn. Moving to the next drawer.`),
        );
        this.endTurn('drawer_left');
      } else if (this.phase === 'DRAWING' && this.allNonDrawersGuessed()) {
        this.endTurn('all_guessed');
      }
    }

    return { removed: existing, newHostId };
  }

  getPlayer(playerId: string): PlayerRecord | undefined {
    return this.players.get(playerId);
  }

  getPlayers(): PlayerRecord[] {
    return Array.from(this.players.values());
  }

  updateSettings(actorPlayerId: string, patch: Partial<RoomSettings>): RoomSettings | null {
    if (!this.isHost(actorPlayerId) || this.phase !== 'LOBBY') {
      return null;
    }
    this.settings = mergeAndClampSettings(this.settings, patch, this.players.size);
    return this.settings;
  }

  startGame(actorPlayerId: string): { ok: true } | { ok: false; error: string } {
    if (!this.isHost(actorPlayerId)) {
      return { ok: false, error: 'Only the host can start the game.' };
    }
    if (this.phase !== 'LOBBY') {
      return { ok: false, error: 'Game is already in progress.' };
    }
    if (this.players.size < GAME_CONFIG.MIN_PLAYERS_TO_START) {
      return {
        ok: false,
        error: `Need at least ${GAME_CONFIG.MIN_PLAYERS_TO_START} players to start.`,
      };
    }

    for (const player of this.players.values()) {
      player.score = 0;
      player.hasGuessed = false;
      player.isDrawing = false;
    }

    this.usedWordsNormalized.clear();
    this.turnOrder = Array.from(this.players.keys());
    this.pendingNextRoundPlayers = [];
    this.turnOrderIndex = 0;
    this.round = 1;
    this.turnScores = null;
    this.revealedWord = null;

    this.beginTurn();
    return { ok: true };
  }

  chooseWord(actorPlayerId: string, index: number): { ok: true } | { ok: false; error: string } {
    if (this.phase !== 'CHOOSING_WORD') {
      return { ok: false, error: 'Not choosing a word right now.' };
    }
    if (this.turnDrawerId !== actorPlayerId) {
      return { ok: false, error: 'Only the current drawer can pick a word.' };
    }
    if (!Number.isInteger(index) || index < 0 || index >= this.wordChoices.length) {
      return { ok: false, error: 'Invalid word choice.' };
    }

    const chosen = this.wordChoices[index]!;
    this.startDrawingPhase(chosen);
    return { ok: true };
  }

  handleChat(playerId: string, rawText: string): { ok: true } | { ok: false; error: string } {
    const player = this.players.get(playerId);
    if (!player) {
      return { ok: false, error: 'Player not found.' };
    }

    const text = rawText.replace(/\s+/g, ' ').trim();
    if (!text) {
      return { ok: false, error: 'Message cannot be empty.' };
    }
    if (text.length > GAME_CONFIG.CHAT_MAX_LENGTH) {
      return {
        ok: false,
        error: `Messages must be ${GAME_CONFIG.CHAT_MAX_LENGTH} characters or fewer.`,
      };
    }

    // Outside active drawing, everyone shares the public chat
    if (this.phase !== 'DRAWING' || !this.secretWord) {
      this.callbacks?.onChatToAll(
        this,
        makeChatMessage('chat', text, { id: player.id, name: player.name }),
      );
      return { ok: true };
    }

    const isDrawer = player.id === this.turnDrawerId;
    if (isDrawer || player.hasGuessed) {
      // Private channel visible only to drawer + players who already guessed
      const privilegedSocketIds = Array.from(this.players.values())
        .filter((p) => p.id === this.turnDrawerId || p.hasGuessed)
        .map((p) => p.socketId);
      this.callbacks?.onChatToSockets(
        privilegedSocketIds,
        makeChatMessage('private_chat', text, { id: player.id, name: player.name }),
      );
      return { ok: true };
    }

    const result = evaluateGuess(text, this.secretWord);

    if (result === 'correct') {
      player.hasGuessed = true;
      const now = Date.now();
      const remainingMs = this.phaseEndsAt ? Math.max(0, this.phaseEndsAt - now) : 0;
      const points = calculateGuesserPoints(remainingMs / 1000, this.drawDurationMs / 1000);
      player.score += points;
      this.turnGuesserGains.set(player.id, points);

      this.callbacks?.onChatToAll(
        this,
        makeChatMessage('correct', `${player.name} guessed the word!`),
      );

      // First correct guess drops remaining timer to FIRST_GUESS_CAP_SEC (30s) if higher
      if (!this.firstGuessTriggered && remainingMs > this.timings.firstGuessCapMs) {
        this.firstGuessTriggered = true;
        this.phaseEndsAt = now + this.timings.firstGuessCapMs;
        this.schedulePhaseTimer(this.timings.firstGuessCapMs, () => this.endTurn('timeout'));
      }

      if (this.allNonDrawersGuessed()) {
        this.endTurn('all_guessed');
      } else {
        this.callbacks?.onStateChange(this);
      }
      return { ok: true };
    }

    if (result === 'close') {
      this.callbacks?.onChatToSocket(
        player.socketId,
        makeChatMessage('close', `'${text}' is close!`),
      );
      return { ok: true };
    }

    // Wrong guess -> normal public chat message
    this.callbacks?.onChatToAll(
      this,
      makeChatMessage('chat', text, { id: player.id, name: player.name }),
    );
    return { ok: true };
  }

  voteDrawing(
    playerId: string,
    vote: DrawingVoteValue,
  ): { ok: true } | { ok: false; error: string } {
    const player = this.players.get(playerId);
    if (!player) {
      return { ok: false, error: 'Player not found.' };
    }
    if (this.phase !== 'DRAWING') {
      return { ok: false, error: 'You can only rate drawings while someone is drawing.' };
    }
    if (player.id === this.turnDrawerId) {
      return { ok: false, error: 'You cannot rate your own drawing.' };
    }
    if (vote !== 'like' && vote !== 'dislike') {
      return { ok: false, error: 'Invalid vote.' };
    }

    const previous = this.drawingVotes.get(playerId);
    if (previous === vote) {
      return { ok: true };
    }

    this.drawingVotes.set(playerId, vote);
    this.callbacks?.onChatToAll(
      this,
      makeChatMessage(
        vote,
        vote === 'like'
          ? `${player.name} liked the drawing!`
          : `${player.name} disliked the drawing!`,
      ),
    );
    this.callbacks?.onStateChange(this);
    return { ok: true };
  }

  private getDrawingVoteSummary(): DrawingVoteSummary {
    let likes = 0;
    let dislikes = 0;
    for (const v of this.drawingVotes.values()) {
      if (v === 'like') likes += 1;
      else dislikes += 1;
    }
    return { likes, dislikes };
  }

  returnToLobby(actorPlayerId?: string): { ok: true } | { ok: false; error: string } {
    if (actorPlayerId !== undefined) {
      if (!this.isHost(actorPlayerId)) {
        return { ok: false, error: 'Only the host can return to the lobby.' };
      }
      if (this.phase !== 'GAME_END') {
        return { ok: false, error: 'Can only return early from the game-end screen.' };
      }
    }

    this.clearTimers();
    this.phase = 'LOBBY';
    this.round = 0;
    this.turnOrder = [];
    this.pendingNextRoundPlayers = [];
    this.turnOrderIndex = 0;
    this.wordChoices = [];
    this.secretWord = null;
    this.revealedHintIndices.clear();
    this.phaseEndsAt = null;
    this.drawDurationMs = 0;
    this.firstGuessTriggered = false;
    this.turnGuesserGains.clear();
    this.drawingVotes.clear();
    this.revealedWord = null;
    this.turnScores = null;
    this.turnDrawerId = this.hostId;
    this.drawingLog.reset();

    for (const player of this.players.values()) {
      player.score = 0;
      player.isDrawing = false;
      player.hasGuessed = false;
    }

    this.callbacks?.onCanvasReset(this);
    this.callbacks?.onStateChange(this);
    return { ok: true };
  }

  /**
   * Sends drawer-only state (word choices or secret word) to the given player if applicable.
   * Never reveals the secret word to non-drawers.
   */
  sendPrivateStateTo(player: PlayerRecord): void {
    if (player.id !== this.turnDrawerId) return;
    if (this.phase === 'CHOOSING_WORD' && this.wordChoices.length > 0 && this.phaseEndsAt) {
      this.callbacks?.onWordChoices(player.socketId, [...this.wordChoices], this.phaseEndsAt);
    } else if (this.phase === 'DRAWING' && this.secretWord) {
      this.callbacks?.onSecretWord(player.socketId, this.secretWord);
    }
  }

  getSnapshot(): RoomSnapshot {
    const rawPlayers = Array.from(this.players.values());
    const ranks = computeRankMap(rawPlayers);

    const orderedPlayers =
      this.phase === 'LOBBY'
        ? rawPlayers
        : [...rawPlayers].sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            return a.joinedAt - b.joinedAt;
          });

    const players: PlayerSummary[] = orderedPlayers.map((player) => ({
      id: player.id,
      name: player.name,
      avatar: player.avatar,
      score: player.score,
      rank: ranks.get(player.id) ?? 1,
      isHost: this.hostId === player.id,
      isDrawing: this.phase === 'DRAWING' || this.phase === 'CHOOSING_WORD'
        ? this.turnDrawerId === player.id
        : false,
      hasGuessed: player.hasGuessed,
      connected: player.connected,
    }));

    const wordHint =
      this.phase === 'DRAWING' && this.secretWord
        ? formatWordHint(this.secretWord, this.revealedHintIndices)
        : null;

    return {
      code: this.code,
      phase: this.phase,
      // Never broadcast raw custom words during an active game to prevent DevTools peeking
      settings:
        this.phase === 'LOBBY'
          ? { ...this.settings }
          : { ...this.settings, customWordsRaw: '' },
      players,
      customWordCount: parseCustomWords(this.settings.customWordsRaw).length,
      round: this.round,
      totalRounds: this.settings.rounds,
      turnDrawerId: this.getActiveDrawerId(),
      phaseEndsAt: this.phaseEndsAt,
      wordHint,
      revealedWord: this.phase === 'TURN_END' ? this.revealedWord : null,
      turnScores: this.phase === 'TURN_END' && this.turnScores ? [...this.turnScores] : null,
      firstGuessTriggered: this.firstGuessTriggered,
      kickVotes: Object.fromEntries(
        Array.from(this.kickVotes.keys())
          .map((targetId) => [targetId, this.countConnectedVotes(targetId)] as const)
          .filter(([, count]) => count > 0),
      ),
      kickVotesNeeded: this.getKickVotesNeeded(),
      drawingVotes: this.getDrawingVoteSummary(),
    };
  }

  dispose(): void {
    this.clearTimers();
    for (const timer of this.disconnectTimers.values()) {
      clearTimeout(timer);
    }
    this.disconnectTimers.clear();
  }

  private beginTurn(): void {
    this.clearTimers();

    if (this.players.size < GAME_CONFIG.MIN_PLAYERS_TO_START) {
      this.returnToLobby();
      return;
    }

    // Advance past players who left or are currently disconnected
    let nextDrawer: PlayerRecord | undefined;
    while (!nextDrawer) {
      if (this.turnOrderIndex >= this.turnOrder.length) {
        this.round += 1;
        this.turnOrderIndex = 0;
        if (this.pendingNextRoundPlayers.length > 0) {
          this.turnOrder.push(...this.pendingNextRoundPlayers);
          this.pendingNextRoundPlayers = [];
        }
        if (this.round > this.settings.rounds) {
          this.endGame();
          return;
        }
      }
      const candidateId = this.turnOrder[this.turnOrderIndex]!;
      const candidate = this.players.get(candidateId);
      if (candidate && candidate.connected) {
        nextDrawer = candidate;
      } else {
        this.turnOrderIndex += 1;
        // Guard against looping forever if all players are disconnected
        if (this.connectedPlayerCount === 0) {
          this.returnToLobby();
          return;
        }
      }
    }

    this.turnDrawerId = nextDrawer.id;
    this.secretWord = null;
    this.revealedHintIndices.clear();
    this.turnGuesserGains.clear();
    this.drawingVotes.clear();
    this.firstGuessTriggered = false;
    this.revealedWord = null;
    this.turnScores = null;
    this.drawingLog.reset();

    for (const player of this.players.values()) {
      player.hasGuessed = false;
      player.isDrawing = player.id === nextDrawer.id;
    }

    this.wordChoices = this.wordService.pickChoices({
      count: this.settings.wordChoices,
      customWordsRaw: this.settings.customWordsRaw,
      customWordsOnly: this.settings.customWordsOnly,
      usedNormalized: this.usedWordsNormalized,
    });

    this.phase = 'CHOOSING_WORD';
    this.phaseEndsAt = Date.now() + this.timings.wordChoiceMs;

    this.callbacks?.onCanvasReset(this);
    this.callbacks?.onStateChange(this);
    this.callbacks?.onChatToAll(
      this,
      makeChatMessage('system', `${nextDrawer.name} is choosing a word!`),
    );
    this.callbacks?.onWordChoices(nextDrawer.socketId, [...this.wordChoices], this.phaseEndsAt);

    this.schedulePhaseTimer(this.timings.wordChoiceMs, () => {
      if (this.phase === 'CHOOSING_WORD' && this.wordChoices.length > 0) {
        const autoIndex = randomInt(this.wordChoices.length);
        this.startDrawingPhase(this.wordChoices[autoIndex]!);
      }
    });
  }

  private startDrawingPhase(word: string): void {
    this.clearTimers();

    this.secretWord = word;
    this.usedWordsNormalized.add(normalizeGuess(word));
    this.wordChoices = [];
    this.revealedHintIndices.clear();
    this.turnGuesserGains.clear();
    this.drawingVotes.clear();
    this.firstGuessTriggered = false;
    this.revealedWord = null;
    this.turnScores = null;
    this.drawingLog.reset();

    this.drawDurationMs =
      this.timings.drawTimeOverrideMs ?? this.settings.drawTimeSec * 1000;
    this.phase = 'DRAWING';
    this.phaseEndsAt = Date.now() + this.drawDurationMs;

    const drawer = this.turnDrawerId ? this.players.get(this.turnDrawerId) : undefined;
    this.callbacks?.onCanvasReset(this);
    this.callbacks?.onStateChange(this);

    if (drawer) {
      this.callbacks?.onSecretWord(drawer.socketId, word);
      this.callbacks?.onChatToAll(
        this,
        makeChatMessage('system', `${drawer.name} is drawing now!`),
      );
    }

    this.schedulePhaseTimer(this.drawDurationMs, () => this.endTurn('timeout'));

    const revealTimesSec = computeHintRevealElapsedSec(
      word,
      this.drawDurationMs / 1000,
      this.settings.hints,
    );
    for (const elapsedSec of revealTimesSec) {
      const delayMs = Math.max(20, Math.round(elapsedSec * 1000));
      const timer = setTimeout(() => {
        if (this.phase !== 'DRAWING' || !this.secretWord) return;
        const idx = pickRandomUnrevealedIndex(this.secretWord, this.revealedHintIndices);
        if (idx === null) return;
        this.revealedHintIndices.add(idx);
        this.callbacks?.onStateChange(this);
      }, delayMs);
      timer.unref?.();
      this.hintTimers.push(timer);
    }
  }

  private endTurn(reason: 'timeout' | 'all_guessed' | 'drawer_left'): void {
    if (this.phase !== 'DRAWING' && this.phase !== 'CHOOSING_WORD') return;
    this.clearTimers();

    const drawerId = this.turnDrawerId;
    const drawer = drawerId ? this.players.get(drawerId) : undefined;
    const drawerGain =
      reason === 'drawer_left'
        ? 0
        : calculateDrawerPoints(Array.from(this.turnGuesserGains.values()));

    if (drawer && drawerGain > 0) {
      drawer.score += drawerGain;
    }

    const turnScores: TurnPlayerScore[] = Array.from(this.players.values())
      .map((player) => ({
        playerId: player.id,
        name: player.name,
        gained:
          player.id === drawerId
            ? drawerGain
            : (this.turnGuesserGains.get(player.id) ?? 0),
        total: player.score,
        isDrawer: player.id === drawerId,
      }))
      .sort((a, b) => b.gained - a.gained || b.total - a.total);

    this.revealedWord = this.secretWord;
    this.turnScores = turnScores;
    this.phase = 'TURN_END';
    this.phaseEndsAt = Date.now() + this.timings.turnEndMs;

    this.callbacks?.onStateChange(this);

    if (this.revealedWord) {
      this.callbacks?.onChatToAll(
        this,
        makeChatMessage('system', `The word was: ${this.revealedWord}`),
      );
    }

    this.schedulePhaseTimer(this.timings.turnEndMs, () => {
      this.turnOrderIndex += 1;
      this.beginTurn();
    });
  }

  private endGame(): void {
    this.clearTimers();
    this.phase = 'GAME_END';
    this.turnDrawerId = null;
    this.secretWord = null;
    this.revealedWord = null;
    this.turnScores = null;
    this.wordChoices = [];
    this.phaseEndsAt = Date.now() + this.timings.gameEndMs;

    for (const player of this.players.values()) {
      player.isDrawing = false;
      player.hasGuessed = false;
    }

    this.callbacks?.onChatToAll(
      this,
      makeChatMessage('system', 'Game over! Final standings are in.'),
    );
    this.callbacks?.onStateChange(this);

    this.schedulePhaseTimer(this.timings.gameEndMs, () => {
      this.returnToLobby();
    });
  }

  private allNonDrawersGuessed(): boolean {
    let nonDrawers = 0;
    let guessed = 0;
    for (const player of this.players.values()) {
      if (player.id === this.turnDrawerId) continue;
      if (!player.connected) continue;
      nonDrawers += 1;
      if (player.hasGuessed) guessed += 1;
    }
    return nonDrawers > 0 && guessed >= nonDrawers;
  }

  private schedulePhaseTimer(delayMs: number, fn: () => void): void {
    if (this.phaseTimer) {
      clearTimeout(this.phaseTimer);
    }
    this.phaseTimer = setTimeout(() => {
      this.phaseTimer = null;
      fn();
    }, Math.max(10, delayMs));
    this.phaseTimer.unref?.();
  }

  private clearTimers(): void {
    if (this.phaseTimer) {
      clearTimeout(this.phaseTimer);
      this.phaseTimer = null;
    }
    for (const timer of this.hintTimers) {
      clearTimeout(timer);
    }
    this.hintTimers = [];
  }
}
