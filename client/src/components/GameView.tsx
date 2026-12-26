import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  GAME_CONFIG,
  type ChatMessage,
  type DrawingCommand,
  type DrawingVoteValue,
  type FillPayload,
  type RoomSnapshot,
  type StrokeChunkPayload,
  type WordChoicesPayload,
} from '@terivobatein/shared';
import { soundEngine } from '../sound';
import { AvatarSvg, CrownIcon, PencilIcon } from './AvatarSvg';
import { ChatPanel } from './ChatPanel';
import { DrawingBoard, type DrawingBoardHandle } from './DrawingBoard';
import { MuteButton } from './MuteButton';
import { VoiceControls } from './VoiceControls';
import type { VoiceConnectionState, VoiceParticipantState } from '../voice/VoiceProvider';

interface GameViewProps {
  room: RoomSnapshot;
  playerId: string;
  messages: ChatMessage[];
  secretWord: string | null;
  wordChoices: WordChoicesPayload | null;
  muted: boolean;
  error: string | null;
  drawingBoardRef: RefObject<DrawingBoardHandle | null>;
  initialDrawingCommands: DrawingCommand[];
  onStrokeChunk: (chunk: StrokeChunkPayload) => void;
  onDrawFill: (payload: FillPayload) => void;
  onDrawClear: () => void;
  onDrawUndo: () => void;
  onChooseWord: (index: number) => void;
  onReturnLobby: () => void;
  onSendChat: (text: string) => void;
  onVoteKick: (targetId: string) => void;
  onHostKick: (targetId: string) => void;
  onToggleMute: () => void;
  myDrawingVote: DrawingVoteValue | null;
  onDrawingVote: (vote: DrawingVoteValue) => void;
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

function useSecondsRemaining(endsAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!endsAt) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [endsAt]);

  if (!endsAt) return 0;
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

function formatWordLengths(hint: string): string {
  return hint
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((part) => part.length)
    .join(', ');
}

export function GameView({
  room,
  playerId,
  messages,
  secretWord,
  wordChoices,
  muted,
  error,
  drawingBoardRef,
  initialDrawingCommands,
  onStrokeChunk,
  onDrawFill,
  onDrawClear,
  onDrawUndo,
  onChooseWord,
  onReturnLobby,
  onSendChat,
  onVoteKick,
  onHostKick,
  onToggleMute,
  myDrawingVote,
  onDrawingVote,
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
}: GameViewProps) {
  const me = room.players.find((p) => p.id === playerId);
  const isHost = Boolean(me?.isHost);
  const isDrawer = room.turnDrawerId !== null && room.turnDrawerId === playerId;
  const activeDrawer = room.players.find((p) => p.id === room.turnDrawerId);
  const canDraw = room.phase === 'DRAWING' && isDrawer;
  const secondsLeft = useSecondsRemaining(room.phaseEndsAt);
  const isUrgent =
    room.phase === 'DRAWING' && secondsLeft <= GAME_CONFIG.COUNTDOWN_TICK_START_SEC;

  // Countdown tick sound in the final 10 s of drawing
  const lastTickSecRef = useRef<number | null>(null);
  useEffect(() => {
    if (
      room.phase === 'DRAWING' &&
      secondsLeft > 0 &&
      secondsLeft <= GAME_CONFIG.COUNTDOWN_TICK_START_SEC
    ) {
      if (lastTickSecRef.current !== secondsLeft) {
        lastTickSecRef.current = secondsLeft;
        soundEngine.play('tick');
      }
    } else {
      lastTickSecRef.current = null;
    }
  }, [room.phase, secondsLeft]);

  // Mobile tabbed panel & unread indicator
  const [mobileTab, setMobileTab] = useState<'chat' | 'players'>('chat');
  const [unreadChat, setUnreadChat] = useState(0);
  const seenMsgCountRef = useRef(messages.length);
  useEffect(() => {
    if (mobileTab === 'chat') {
      seenMsgCountRef.current = messages.length;
      setUnreadChat(0);
    } else if (messages.length > seenMsgCountRef.current) {
      setUnreadChat(messages.length - seenMsgCountRef.current);
    }
  }, [messages.length, mobileTab]);

  // On-screen keyboard detection via visualViewport + focus so canvas & word bar stay pinned
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [vpHeight, setVpHeight] = useState<number | null>(null);
  const [vpOffsetTop, setVpOffsetTop] = useState(0);
  const [chatFocused, setChatFocused] = useState(false);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const handleViewport = () => {
      const isNarrow = window.matchMedia('(max-width: 960px)').matches;
      const isKb = isNarrow && vv.height < window.innerHeight * 0.82;
      setKeyboardOpen(isKb);
      setVpHeight(Math.round(vv.height));
      setVpOffsetTop(Math.round(vv.offsetTop));
      if (isKb && window.scrollY > 0) {
        window.scrollTo(0, 0);
      }
    };
    handleViewport();
    vv.addEventListener('resize', handleViewport);
    vv.addEventListener('scroll', handleViewport);
    return () => {
      vv.removeEventListener('resize', handleViewport);
      vv.removeEventListener('scroll', handleViewport);
    };
  }, []);

  const mobileTypingMode =
    keyboardOpen || (chatFocused && window.matchMedia('(max-width: 960px)').matches);

  const privateChatActive =
    room.phase === 'DRAWING' && (isDrawer || Boolean(me?.hasGuessed));

  const chatPlaceholder = privateChatActive
    ? 'Private chat with drawer & guessers...'
    : room.phase === 'DRAWING'
      ? 'Type your guess here...'
      : 'Chat with the room...';

  const podium = room.players.slice(0, 3);
  const podiumOrder = [podium[1], podium[0], podium[2]]; // 2nd, 1st, 3rd visual layout

  return (
    <main
      className={`game-page ${mobileTypingMode ? 'is-keyboard-open' : ''}`}
      style={
        mobileTypingMode && vpHeight
          ? {
              height: `${vpHeight}px`,
              maxHeight: `${vpHeight}px`,
              top: `${vpOffsetTop}px`,
            }
          : undefined
      }
    >
      <header className="game-topbar card">
        <div className="topbar-left">
          <div className={`timer-badge ${isUrgent ? 'is-urgent' : ''}`} data-testid="game-timer">
            {secondsLeft}
          </div>
          <div className="round-badge" data-testid="game-round">
            Round {room.round} / {room.totalRounds}
          </div>
        </div>

        <div className="word-banner" data-testid="word-banner">
          {room.phase === 'CHOOSING_WORD' && (
            <span className="word-status-text">
              {isDrawer
                ? 'Choose a word to draw!'
                : `${activeDrawer?.name ?? 'Player'} is choosing a word...`}
            </span>
          )}
          {room.phase === 'DRAWING' && isDrawer && secretWord && (
            <div className="secret-word-wrap">
              <span className="draw-this-label">Draw this:</span>
              <strong className="secret-word-text" data-testid="secret-word">
                {secretWord}
              </strong>
            </div>
          )}
          {room.phase === 'DRAWING' && !isDrawer && room.wordHint && (
            <div className="hint-wrap">
              <span className="hint-label">Guess this:</span>
              <span className="word-hint-tiles" data-testid="word-hint">
                {Array.from(room.wordHint).map((ch, idx) =>
                  ch === ' ' ? (
                    <span key={idx} className="hint-space" />
                  ) : ch === '-' ? (
                    <span key={idx} className="hint-hyphen">-</span>
                  ) : (
                    <span key={idx} className={`hint-char ${ch === '_' ? 'is-blank' : 'is-revealed'}`}>
                      {ch}
                    </span>
                  ),
                )}
              </span>
              <span className="hint-len">({formatWordLengths(room.wordHint)})</span>
            </div>
          )}
          {room.phase === 'TURN_END' && room.revealedWord && (
            <div className="secret-word-wrap">
              <span className="draw-this-label">The word was:</span>
              <strong className="secret-word-text" data-testid="revealed-word">
                {room.revealedWord}
              </strong>
            </div>
          )}
          {room.phase === 'GAME_END' && (
            <span className="word-status-text">Game Over — Final Standings!</span>
          )}
        </div>

        <div className="topbar-right">
          <span className="room-code-mini">{room.code}</span>
          <MuteButton muted={muted} onToggle={onToggleMute} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLeaveRoom}>
            Leave
          </button>
        </div>
      </header>

      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      <div className="game-grid" data-mobile-tab={mobileTab}>
        {/* Mobile tab switcher (hidden on desktop) */}
        <div className="mobile-tab-bar" role="tablist" aria-label="Game panels">
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'chat'}
            className={`mobile-tab-btn ${mobileTab === 'chat' ? 'is-active' : ''}`}
            data-testid="mobile-tab-chat"
            onClick={() => setMobileTab('chat')}
          >
            Chat
            {unreadChat > 0 && <span className="tab-unread">{unreadChat}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === 'players'}
            className={`mobile-tab-btn ${mobileTab === 'players' ? 'is-active' : ''}`}
            data-testid="mobile-tab-players"
            onClick={() => setMobileTab('players')}
          >
            Players ({room.players.length})
          </button>
        </div>

        {/* Players column */}
        <section className="card game-players-panel">
          <div className="panel-header">
            <h2>Players</h2>
            <span className="count-badge">{room.players.length}</span>
          </div>
          <div className="players-voice-bar">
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
          <ul className="player-list" data-testid="game-player-list">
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
                    player.hasGuessed && room.phase === 'DRAWING' ? 'is-guessed' : ''
                  } ${!player.connected ? 'is-offline' : ''}`}
                  data-testid={`player-row-${player.id}`}
                >
                  <div className="player-row-main">
                    <span className="player-rank">#{player.rank}</span>
                    <span className={`avatar-ring ${isSpeaking ? 'is-speaking' : ''}`}>
                      <AvatarSvg avatar={player.avatar} size={38} />
                    </span>
                    <div className="player-meta">
                      <span className="player-name">
                        {player.name}
                        {player.id === playerId && <span className="you-tag"> (you)</span>}
                      </span>
                      <span className="player-score">
                        {!player.connected ? 'Reconnecting...' : `${player.score} pts`}
                        {voiceInfo && (
                          <span className={`voice-mini-tag ${voiceInfo.isMuted ? 'is-muted' : ''}`}>
                            {voiceInfo.isMuted ? ' · muted' : ' · voice'}
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="player-badges">
                      {player.isDrawing && (
                        <span className="drawer-pencil" title="Drawing">
                          <PencilIcon size={17} />
                        </span>
                      )}
                      {player.isHost && (
                        <span className="host-crown" title="Host">
                          <CrownIcon size={18} />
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
                          ✕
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
                          {votes > 0 ? `${votes}/${room.kickVotesNeeded}` : '⚑'}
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
          </ul>
        </section>

        {/* Center canvas + overlays */}
        <section className="card game-canvas-panel">
          <div className="canvas-overlay-wrap">
            <DrawingBoard
              key={`${room.code}-${room.round}-${room.turnDrawerId ?? 'none'}`}
              ref={drawingBoardRef}
              canDraw={canDraw}
              drawerName={activeDrawer?.name ?? 'drawer'}
              initialCommands={initialDrawingCommands}
              onStrokeChunk={onStrokeChunk}
              onFill={onDrawFill}
              onClear={onDrawClear}
              onUndo={onDrawUndo}
            />

            {room.phase === 'DRAWING' && !isDrawer && (
              <div className="drawing-vote-bar" data-testid="drawing-vote-bar">
                <button
                  type="button"
                  className={`vote-icon-btn is-like ${myDrawingVote === 'like' ? 'is-active' : ''}`}
                  data-testid="drawing-like-btn"
                  title="Like this drawing"
                  aria-label="Like this drawing"
                  aria-pressed={myDrawingVote === 'like'}
                  onClick={() => onDrawingVote('like')}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14z" />
                    <path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
                  </svg>
                  {room.drawingVotes.likes > 0 && <span>{room.drawingVotes.likes}</span>}
                </button>
                <button
                  type="button"
                  className={`vote-icon-btn is-dislike ${myDrawingVote === 'dislike' ? 'is-active' : ''}`}
                  data-testid="drawing-dislike-btn"
                  title="Dislike this drawing"
                  aria-label="Dislike this drawing"
                  aria-pressed={myDrawingVote === 'dislike'}
                  onClick={() => onDrawingVote('dislike')}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3H10z" />
                    <path d="M17 2h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3" />
                  </svg>
                  {room.drawingVotes.dislikes > 0 && <span>{room.drawingVotes.dislikes}</span>}
                </button>
              </div>
            )}

            {room.phase === 'DRAWING' &&
              isDrawer &&
              (room.drawingVotes.likes > 0 || room.drawingVotes.dislikes > 0) && (
                <div className="drawing-vote-tally" data-testid="drawing-vote-tally" aria-label="Drawing ratings">
                  <span className="tally-item is-like">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3H14z" />
                      <path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
                    </svg>
                    {room.drawingVotes.likes}
                  </span>
                  <span className="tally-item is-dislike">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3H10z" />
                      <path d="M17 2h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3" />
                    </svg>
                    {room.drawingVotes.dislikes}
                  </span>
                </div>
              )}

            {room.phase === 'CHOOSING_WORD' && (
              <div className="canvas-overlay" data-testid="overlay-choosing-word">
                {isDrawer && wordChoices ? (
                  <div className="overlay-card">
                    <h3>Choose a word ({secondsLeft}s)</h3>
                    <div className="word-choice-list">
                      {wordChoices.words.map((word, idx) => (
                        <button
                          key={word}
                          type="button"
                          className="btn btn-secondary word-choice-btn"
                          data-testid={`word-choice-${idx}`}
                          onClick={() => onChooseWord(idx)}
                        >
                          {word}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="overlay-card">
                    {activeDrawer && <AvatarSvg avatar={activeDrawer.avatar} size={64} />}
                    <h3>{activeDrawer?.name ?? 'Player'} is choosing a word...</h3>
                  </div>
                )}
              </div>
            )}

            {room.phase === 'TURN_END' && (
              <div className="canvas-overlay" data-testid="overlay-turn-end">
                <div className="overlay-card">
                  <p className="overlay-eyebrow">The word was</p>
                  <h3 className="overlay-word">{room.revealedWord ?? '—'}</h3>
                  <ul className="turn-scores-list">
                    {(room.turnScores ?? []).map((entry) => (
                      <li key={entry.playerId} className="turn-score-row">
                        <span>
                          {entry.name}
                          {entry.isDrawer && <small className="drawer-tag"> (drawer)</small>}
                        </span>
                        <strong className={entry.gained > 0 ? 'gain-pos' : 'gain-zero'}>
                          +{entry.gained}
                        </strong>
                      </li>
                    ))}
                  </ul>
                  <p className="overlay-sub">Next turn in {secondsLeft}s...</p>
                </div>
              </div>
            )}

            {room.phase === 'GAME_END' && (
              <div className="canvas-overlay" data-testid="overlay-game-end">
                <div className="overlay-card podium-card">
                  <h3>Game Over!</h3>
                  <div className="podium-row">
                    {podiumOrder.map((player, visualIdx) => {
                      if (!player) return <div key={`slot-${visualIdx}`} className="podium-slot is-empty" />;
                      const place = visualIdx === 1 ? 1 : visualIdx === 0 ? 2 : 3;
                      return (
                        <div key={player.id} className={`podium-slot place-${place}`}>
                          <AvatarSvg avatar={player.avatar} size={place === 1 ? 56 : 46} />
                          <span className="podium-name">{player.name}</span>
                          <span className="podium-score">{player.score} pts</span>
                          <div className="podium-block">#{player.rank}</div>
                        </div>
                      );
                    })}
                  </div>

                  {room.players.length > 3 && (
                    <ul className="turn-scores-list">
                      {room.players.slice(3).map((p) => (
                        <li key={p.id} className="turn-score-row">
                          <span>#{p.rank} {p.name}</span>
                          <strong>{p.score} pts</strong>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="game-end-actions">
                    <span className="overlay-sub">Returning to lobby in {secondsLeft}s...</span>
                    {isHost && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        data-testid="return-lobby-btn"
                        onClick={onReturnLobby}
                      >
                        Return to Lobby Now
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right chat panel */}
        <ChatPanel
          messages={messages}
          placeholder={chatPlaceholder}
          privateMode={privateChatActive}
          onSend={onSendChat}
          onInputFocus={() => setChatFocused(true)}
          onInputBlur={() => setChatFocused(false)}
        />
      </div>
    </main>
  );
}
