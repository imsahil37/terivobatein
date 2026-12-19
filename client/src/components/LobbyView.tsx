import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  GAME_CONFIG,
  parseCustomWords,
  type DrawingCommand,
  type FillPayload,
  type RoomSettings,
  type RoomSnapshot,
  type StrokeChunkPayload,
} from '@terivobatein/shared';
import { AvatarSvg, CrownIcon, PencilIcon } from './AvatarSvg';
import { DrawingBoard, type DrawingBoardHandle } from './DrawingBoard';
import { MuteButton } from './MuteButton';
import { VoiceControls } from './VoiceControls';
import type { VoiceConnectionState, VoiceParticipantState } from '../voice/VoiceProvider';

interface LobbyViewProps {
  room: RoomSnapshot;
  playerId: string;
  notice: { message: string; tone: 'info' | 'warn' } | null;
  muted: boolean;
  error: string | null;
  drawingBoardRef: RefObject<DrawingBoardHandle | null>;
  initialDrawingCommands: DrawingCommand[];
  onStrokeChunk: (chunk: StrokeChunkPayload) => void;
  onFill: (payload: FillPayload) => void;
  onDrawClear: () => void;
  onDrawUndo: () => void;
  onUpdateSettings: (patch: Partial<RoomSettings>) => void;
  onStartGame: () => void;
  onVoteKick: (targetId: string) => void;
  onHostKick: (targetId: string) => void;
  onToggleMute: () => void;
  voiceState: VoiceConnectionState;
  voiceMuted: boolean;
  voiceAutoMuted: boolean;
  voiceError: string | null;
  speakingIds: ReadonlySet<string>;
  voiceParticipants: VoiceParticipantState[];
  onJoinVoice: () => void;
  onLeaveVoice: () => void;
  onToggleVoiceMute: () => void;
  onSetParticipantVolume: (identity: string, volume: number) => void;
  onLeaveRoom: () => void;
}

export function LobbyView({
  room,
  playerId,
  notice,
  muted,
  error,
  drawingBoardRef,
  initialDrawingCommands,
  onStrokeChunk,
  onFill,
  onDrawClear,
  onDrawUndo,
  onUpdateSettings,
  onStartGame,
  onVoteKick,
  onHostKick,
  onToggleMute,
  voiceState,
  voiceMuted,
  voiceAutoMuted,
  voiceError,
  speakingIds,
  voiceParticipants,
  onJoinVoice,
  onLeaveVoice,
  onToggleVoiceMute,
  onSetParticipantVolume,
  onLeaveRoom,
}: LobbyViewProps) {
  const me = room.players.find((p) => p.id === playerId);
  const isHost = Boolean(me?.isHost);
  const canDraw = room.turnDrawerId !== null && room.turnDrawerId === playerId;
  const activeDrawer = room.players.find((p) => p.id === room.turnDrawerId);
  const canStart = room.players.length >= GAME_CONFIG.MIN_PLAYERS_TO_START;

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [localCustomWords, setLocalCustomWords] = useState(room.settings.customWordsRaw);
  const wordsDirtyRef = useRef(false);
  const debounceRef = useRef<number | null>(null);

  // Sync incoming server changes into the textarea unless host is actively typing
  useEffect(() => {
    if (!isHost || !wordsDirtyRef.current) {
      setLocalCustomWords(room.settings.customWordsRaw);
    }
  }, [room.settings.customWordsRaw, isHost]);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const parsedCustomCount = parseCustomWords(
    isHost ? localCustomWords : room.settings.customWordsRaw,
  ).length;

  const inviteUrl = `${window.location.origin}/?room=${room.code}`;

  async function copyText(text: string, which: 'code' | 'link') {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    if (which === 'code') {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } else {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    }
  }

  function handleCustomWordsChange(value: string) {
    setLocalCustomWords(value);
    wordsDirtyRef.current = true;
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      wordsDirtyRef.current = false;
      onUpdateSettings({ customWordsRaw: value });
    }, 250);
  }

  const emptySlots = Math.max(0, room.settings.maxPlayers - room.players.length);

  return (
    <main className="lobby-page">
      <header className="lobby-topbar card">
        <div className="lobby-brand">
          <span className="brand-title-sm">Terivobatein</span>
          <span className="phase-badge">Lobby</span>
        </div>

        <div className="lobby-header-actions">
          <MuteButton muted={muted} onToggle={onToggleMute} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLeaveRoom}>
            Leave
          </button>
        </div>

        <div className="room-code-bar">
          <span className="code-label">Room</span>
          <strong className="room-code-pill" data-testid="room-code">
            {room.code}
          </strong>
          <button
            type="button"
            className="btn btn-subtle btn-sm"
            onClick={() => void copyText(room.code, 'code')}
          >
            {copiedCode ? 'Copied!' : 'Copy Code'}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void copyText(inviteUrl, 'link')}
          >
            {copiedLink ? 'Link Copied!' : 'Copy Link'}
          </button>
        </div>

        <div className="lobby-voice-slot">
          <VoiceControls
            state={voiceState}
            muted={voiceMuted}
            autoMuted={voiceAutoMuted}
            error={voiceError}
            onJoin={onJoinVoice}
            onLeave={onLeaveVoice}
            onToggleMute={onToggleVoiceMute}
          />
        </div>
      </header>

      {(notice || error) && (
        <div
          className={`banner ${error ? 'error-banner' : notice?.tone === 'warn' ? 'warn-banner' : 'info-banner'}`}
          role="status"
        >
          {error ?? notice?.message}
        </div>
      )}

      <section className="card canvas-panel">
        <div className="panel-header">
          <h2>Shared Canvas</h2>
          <span className={`role-badge ${canDraw ? 'is-host' : ''}`}>
            {canDraw ? 'Your brush (host preview)' : `Watching ${activeDrawer?.name ?? 'host'}`}
          </span>
        </div>
        <DrawingBoard
          key={room.code}
          ref={drawingBoardRef}
          canDraw={canDraw}
          drawerName={activeDrawer?.name ?? 'the host'}
          initialCommands={initialDrawingCommands}
          onStrokeChunk={onStrokeChunk}
          onFill={onFill}
          onClear={onDrawClear}
          onUndo={onDrawUndo}
        />
      </section>

      <div className="lobby-grid">
        <section className="card players-panel">
          <div className="panel-header">
            <h2>Players</h2>
            <span className="count-badge" data-testid="player-count">
              {room.players.length} / {room.settings.maxPlayers}
            </span>
          </div>

          <ul className="player-list" data-testid="player-list">
            {room.players.map((player) => {
              const votes = room.kickVotes[player.id] ?? 0;
              const canVoteKick =
                !isHost && player.id !== playerId && room.players.filter((p) => p.connected).length >= 3;
              const canHostKick = isHost && player.id !== playerId;
              const isSpeaking = speakingIds.has(player.id);
              const voiceInfo = voiceParticipants.find((vp) => vp.identity === player.id);
              return (
                <li
                  key={player.id}
                  className={`player-row ${player.id === playerId ? 'is-me' : ''} ${
                    !player.connected ? 'is-offline' : ''
                  }`}
                >
                  <div className="player-row-main">
                    <span className={`avatar-ring ${isSpeaking ? 'is-speaking' : ''}`}>
                      <AvatarSvg avatar={player.avatar} size={42} />
                    </span>
                    <div className="player-meta">
                      <span className="player-name">
                        {player.name}
                        {player.id === playerId && <span className="you-tag"> (you)</span>}
                      </span>
                      <span className="player-sub">
                        {!player.connected
                          ? 'Reconnecting...'
                          : player.isHost
                            ? 'Host'
                            : 'Player'}
                        {voiceInfo && (
                          <span className={`voice-mini-tag ${voiceInfo.isMuted ? 'is-muted' : ''}`}>
                            {voiceInfo.isMuted ? ' · muted' : ' · in voice'}
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="player-badges">
                      {player.id === room.turnDrawerId && (
                        <span className="drawer-pencil" title="Active drawer">
                          <PencilIcon size={18} />
                        </span>
                      )}
                      {player.isHost && (
                        <span className="host-crown" title="Host">
                          <CrownIcon size={20} />
                        </span>
                      )}
                      {canHostKick && (
                        <button
                          type="button"
                          className="kick-btn"
                          title={`Kick ${player.name}`}
                          data-testid={`kick-btn-${player.id}`}
                          onClick={() => onHostKick(player.id)}
                        >
                          Kick
                        </button>
                      )}
                      {canVoteKick && (
                        <button
                          type="button"
                          className="kick-btn is-vote"
                          title={`Vote to kick ${player.name}`}
                          data-testid={`votekick-btn-${player.id}`}
                          onClick={() => onVoteKick(player.id)}
                        >
                          {votes > 0 ? `${votes}/${room.kickVotesNeeded}` : 'Vote'}
                        </button>
                      )}
                    </div>
                  </div>
                  {voiceInfo && !voiceInfo.isLocal && (
                    <label className="volume-slider-row">
                      <span>Vol {Math.round(voiceInfo.volume * 100)}%</span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={voiceInfo.volume}
                        aria-label={`Volume for ${player.name}`}
                        onChange={(e) => onSetParticipantVolume(player.id, Number(e.target.value))}
                      />
                    </label>
                  )}
                </li>
              );
            })}

            {Array.from({ length: emptySlots }).map((_, index) => (
              <li key={`empty-${index}`} className="player-row is-empty">
                <div className="empty-avatar" />
                <span className="empty-seat-label">Waiting for player...</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card settings-panel">
          <div className="panel-header">
            <h2>Room Settings</h2>
            <span className={`role-badge ${isHost ? 'is-host' : ''}`}>
              {isHost ? 'You are the host' : 'Read-only (host controls)'}
            </span>
          </div>

          <div className="settings-grid">
            <label className="setting-row">
              <span>Max Players</span>
              <select
                value={room.settings.maxPlayers}
                disabled={!isHost}
                data-testid="setting-max-players"
                onChange={(e) => onUpdateSettings({ maxPlayers: Number(e.target.value) })}
              >
                {Array.from(
                  { length: GAME_CONFIG.MAX_MAX_PLAYERS_LIMIT - GAME_CONFIG.MIN_MAX_PLAYERS + 1 },
                  (_, i) => GAME_CONFIG.MIN_MAX_PLAYERS + i,
                ).map((count) => (
                  <option
                    key={count}
                    value={count}
                    disabled={count < room.players.length}
                  >
                    {count}
                  </option>
                ))}
              </select>
            </label>

            <label className="setting-row">
              <span>Draw Time (sec)</span>
              <input
                type="number"
                className="number-input"
                min={GAME_CONFIG.DRAW_TIME_MIN_SEC}
                max={GAME_CONFIG.DRAW_TIME_MAX_SEC}
                step={5}
                value={room.settings.drawTimeSec}
                disabled={!isHost}
                data-testid="setting-draw-time"
                onChange={(e) => onUpdateSettings({ drawTimeSec: Number(e.target.value) })}
              />
            </label>

            <label className="setting-row">
              <span>Rounds</span>
              <select
                value={room.settings.rounds}
                disabled={!isHost}
                data-testid="setting-rounds"
                onChange={(e) => onUpdateSettings({ rounds: Number(e.target.value) })}
              >
                {Array.from(
                  { length: GAME_CONFIG.ROUNDS_MAX - GAME_CONFIG.ROUNDS_MIN + 1 },
                  (_, i) => GAME_CONFIG.ROUNDS_MIN + i,
                ).map((rounds) => (
                  <option key={rounds} value={rounds}>
                    {rounds}
                  </option>
                ))}
              </select>
            </label>

            <label className="setting-row">
              <span>Word Choices</span>
              <select
                value={room.settings.wordChoices}
                disabled={!isHost}
                data-testid="setting-word-choices"
                onChange={(e) => onUpdateSettings({ wordChoices: Number(e.target.value) })}
              >
                {Array.from(
                  { length: GAME_CONFIG.WORD_CHOICES_MAX - GAME_CONFIG.WORD_CHOICES_MIN + 1 },
                  (_, i) => GAME_CONFIG.WORD_CHOICES_MIN + i,
                ).map((choices) => (
                  <option key={choices} value={choices}>
                    {choices}
                  </option>
                ))}
              </select>
            </label>

            <label className="setting-row">
              <span>Hints</span>
              <select
                value={room.settings.hints}
                disabled={!isHost}
                data-testid="setting-hints"
                onChange={(e) => onUpdateSettings({ hints: Number(e.target.value) })}
              >
                {Array.from(
                  { length: GAME_CONFIG.HINTS_MAX - GAME_CONFIG.HINTS_MIN + 1 },
                  (_, i) => GAME_CONFIG.HINTS_MIN + i,
                ).map((hints) => (
                  <option key={hints} value={hints}>
                    {hints}
                  </option>
                ))}
              </select>
            </label>

            <label className="setting-row setting-checkbox">
              <span>Auto-mute drawer in voice</span>
              <input
                type="checkbox"
                checked={room.settings.autoMuteDrawer}
                disabled={!isHost}
                data-testid="setting-auto-mute"
                onChange={(e) => onUpdateSettings({ autoMuteDrawer: e.target.checked })}
              />
            </label>
          </div>

          <label className="field custom-words-field">
            <div className="field-label-row">
              <span className="field-label">Custom Words</span>
              <span className="word-count-hint" data-testid="custom-word-count">
                {parsedCustomCount} word{parsedCustomCount === 1 ? '' : 's'}
              </span>
            </div>
            <textarea
              className="textarea-input"
              rows={4}
              placeholder="Comma or newline separated (e.g. mango, bicycle, campfire)"
              value={isHost ? localCustomWords : room.settings.customWordsRaw}
              readOnly={!isHost}
              data-testid="setting-custom-words"
              onChange={(e) => handleCustomWordsChange(e.target.value)}
            />
          </label>

          <label className="setting-row setting-checkbox">
            <span>
              Use custom words only
              {parsedCustomCount < GAME_CONFIG.CUSTOM_WORDS_ONLY_MIN && (
                <small className="inline-hint">
                  {' '}(needs at least {GAME_CONFIG.CUSTOM_WORDS_ONLY_MIN} words)
                </small>
              )}
            </span>
            <input
              type="checkbox"
              checked={room.settings.customWordsOnly}
              disabled={
                !isHost ||
                parsedCustomCount < GAME_CONFIG.CUSTOM_WORDS_ONLY_MIN
              }
              data-testid="setting-custom-only"
              onChange={(e) => onUpdateSettings({ customWordsOnly: e.target.checked })}
            />
          </label>

          <div className="invite-box">
            <span className="invite-label">Invite link:</span>
            <code className="invite-url">{inviteUrl}</code>
          </div>

          <div className="lobby-footer">
            {isHost ? (
              <>
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  disabled={!canStart}
                  data-testid="start-game-btn"
                  onClick={onStartGame}
                >
                  Start Game
                </button>
                {!canStart && (
                  <p className="footer-hint">
                    Share the link above — need at least {GAME_CONFIG.MIN_PLAYERS_TO_START} players to start.
                  </p>
                )}
              </>
            ) : (
              <p className="footer-hint waiting-host">
                Waiting for the host to start the game...
              </p>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
