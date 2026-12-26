import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EVENTS,
  GAME_CONFIG,
  normalizeRoomCode,
  sanitizeDisplayName,
  type AvatarConfig,
  type ChatMessage,
  type ClearCommand,
  type DrawingCommand,
  type DrawingVoteValue,
  type DrawSyncPayload,
  type FillCommand,
  type FillPayload,
  type RoomSettings,
  type RoomSnapshot,
  type SecretWordPayload,
  type StrokeChunkPayload,
  type WordChoicesPayload,
} from '@terivobatein/shared';
import type { DrawingBoardHandle } from './components/DrawingBoard';
import { GameView } from './components/GameView';
import { HomeView } from './components/HomeView';
import { LobbyView } from './components/LobbyView';
import { MuteButton } from './components/MuteButton';
import { createGameSocket, type GameSocket } from './socket';
import { soundEngine } from './sound';
import { LiveKitVoiceProvider } from './voice/LiveKitVoiceProvider';
import type {
  VoiceConnectionState,
  VoiceParticipantState,
  VoiceProvider,
} from './voice/VoiceProvider';
import {
  clearActiveRoomCode,
  getOrCreateSessionToken,
  loadActiveRoomCode,
  loadAvatar,
  loadDisplayName,
  loadMuted,
  saveActiveRoomCode,
  saveAvatar,
  saveDisplayName,
  saveMuted,
  saveSessionToken,
} from './storage';

const MAX_CHAT_HISTORY = 200;

function getInitialRoomCodeFromUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room') ?? '';
  return normalizeRoomCode(raw);
}

function setUrlRoomCode(code: string | null): void {
  const url = new URL(window.location.href);
  if (code) {
    url.searchParams.set('room', code);
  } else {
    url.searchParams.delete('room');
  }
  window.history.replaceState({}, '', url.toString());
}

export function App() {
  const socketRef = useRef<GameSocket | null>(null);
  const drawingBoardRef = useRef<DrawingBoardHandle | null>(null);
  const roomCodeRef = useRef<string | null>(null);
  const prevRoomMetaRef = useRef<{ code: string; phase: string; playerCount: number } | null>(null);

  const [connected, setConnected] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [muted, setMuted] = useState<boolean>(() => {
    const initial = loadMuted();
    soundEngine.setMuted(initial);
    return initial;
  });

  // Voice chat state (via swappable VoiceProvider)
  const voiceRef = useRef<VoiceProvider | null>(null);
  if (!voiceRef.current) {
    voiceRef.current = new LiveKitVoiceProvider();
  }
  const autoMutedRef = useRef(false);
  const [voiceState, setVoiceState] = useState<VoiceConnectionState>('idle');
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceAutoMuted, setVoiceAutoMuted] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakingIds, setSpeakingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [voiceParticipants, setVoiceParticipants] = useState<VoiceParticipantState[]>([]);
  const [name, setName] = useState(loadDisplayName);
  const [avatar, setAvatar] = useState<AvatarConfig>(loadAvatar);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [initialDrawingCommands, setInitialDrawingCommands] = useState<DrawingCommand[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [secretWord, setSecretWord] = useState<string | null>(null);
  const [wordChoices, setWordChoices] = useState<WordChoicesPayload | null>(null);
  const [myDrawingVote, setMyDrawingVote] = useState<DrawingVoteValue | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: 'info' | 'warn' } | null>(null);

  const initialJoinCode = useMemo(() => getInitialRoomCodeFromUrl(), []);

  useEffect(() => {
    roomCodeRef.current = room?.code ?? null;
  }, [room?.code]);

  useEffect(() => {
    const voice = voiceRef.current!;
    const unsubState = voice.onStateChanged((next) => setVoiceState(next));
    const unsubSpeak = voice.onSpeakingChanged((ids) => setSpeakingIds(new Set(ids)));
    const unsubParts = voice.onParticipantsChanged((list) => setVoiceParticipants(list));
    const unsubErr = voice.onError((msg) => setVoiceError(msg));
    return () => {
      unsubState();
      unsubSpeak();
      unsubParts();
      unsubErr();
      void voice.leave();
    };
  }, []);

  // Room setting: auto-mute the drawer during their own turn
  useEffect(() => {
    const voice = voiceRef.current!;
    if (voiceState !== 'connected' || !room || !playerId) {
      if (autoMutedRef.current) {
        autoMutedRef.current = false;
        setVoiceAutoMuted(false);
      }
      return;
    }

    const shouldAutoMute =
      room.settings.autoMuteDrawer &&
      room.phase === 'DRAWING' &&
      room.turnDrawerId === playerId;

    if (shouldAutoMute && !voice.isMuted()) {
      autoMutedRef.current = true;
      setVoiceAutoMuted(true);
      setVoiceMuted(true);
      void voice.setMuted(true);
    } else if (!shouldAutoMute && autoMutedRef.current) {
      autoMutedRef.current = false;
      setVoiceAutoMuted(false);
      setVoiceMuted(false);
      void voice.setMuted(false);
    }
  }, [voiceState, room?.settings.autoMuteDrawer, room?.phase, room?.turnDrawerId, playerId]);

  useEffect(() => {
    const unlock = () => soundEngine.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    const socket = createGameSocket();
    socketRef.current = socket;

    let wakingTimer: number | null = window.setTimeout(() => {
      if (!socket.connected) setWakingUp(true);
    }, 1500);

    const clearWakingTimer = () => {
      if (wakingTimer !== null) {
        window.clearTimeout(wakingTimer);
        wakingTimer = null;
      }
    };

    const handleConnect = () => {
      clearWakingTimer();
      setConnected(true);
      setWakingUp(false);
      setReconnectAttempt(0);

      // Auto-rejoin active room after a page refresh or brief socket drop
      const savedRoom = roomCodeRef.current ?? loadActiveRoomCode();
      const urlRoom = getInitialRoomCodeFromUrl();
      const savedName = loadDisplayName();
      const shouldRejoin =
        savedRoom &&
        savedRoom.length === GAME_CONFIG.ROOM_CODE_LENGTH &&
        savedName.length >= GAME_CONFIG.DISPLAY_NAME_MIN_LENGTH &&
        (roomCodeRef.current !== null || !urlRoom || urlRoom === savedRoom);

      if (shouldRejoin) {
        socket.emit(
          EVENTS.ROOM_JOIN,
          {
            code: savedRoom,
            name: savedName,
            avatar: loadAvatar(),
            sessionToken: getOrCreateSessionToken(),
          },
          (res) => {
            if (!res.ok) {
              clearActiveRoomCode();
              if (roomCodeRef.current) {
                setRoom(null);
                setPlayerId(null);
                setError(res.error);
              }
              return;
            }
            saveSessionToken(res.data.sessionToken);
            saveActiveRoomCode(res.data.room.code);
            setPlayerId(res.data.playerId);
            setRoom(res.data.room);
            setInitialDrawingCommands(res.data.drawingCommands);
            setUrlRoomCode(res.data.room.code);
          },
        );
      }
    };

    const handleDisconnect = () => {
      setConnected(false);
      clearWakingTimer();
      wakingTimer = window.setTimeout(() => setWakingUp(true), 1200);
    };
    const handleConnectError = () => {
      clearWakingTimer();
      setWakingUp(true);
      setReconnectAttempt((prev) => prev + 1);
    };
    const handleReconnectAttempt = (attempt: number) => {
      setWakingUp(true);
      setReconnectAttempt(attempt);
    };
    const handleRoomState = (snapshot: RoomSnapshot) => {
      const prev = prevRoomMetaRef.current;
      if (prev && prev.code === snapshot.code) {
        if (snapshot.players.length > prev.playerCount) {
          soundEngine.play('join');
        } else if (snapshot.players.length < prev.playerCount) {
          soundEngine.play('leave');
        }
        if (snapshot.phase !== prev.phase) {
          if (snapshot.phase === 'CHOOSING_WORD' || (snapshot.phase === 'DRAWING' && prev.phase !== 'CHOOSING_WORD')) {
            soundEngine.play('turnStart');
          } else if (snapshot.phase === 'GAME_END') {
            soundEngine.play('gameOver');
          }
        }
      }
      prevRoomMetaRef.current = {
        code: snapshot.code,
        phase: snapshot.phase,
        playerCount: snapshot.players.length,
      };

      setRoom(snapshot);
      if (snapshot.phase !== 'CHOOSING_WORD') {
        setWordChoices(null);
      }
      if (snapshot.phase !== 'DRAWING') {
        setSecretWord(null);
        setMyDrawingVote(null);
      } else if (prev && prev.phase !== 'DRAWING') {
        setMyDrawingVote(null);
      }
    };
    const handleNotice = (payload: { message: string; tone?: 'info' | 'warn' }) => {
      setError(null);
      setNotice({ message: payload.message, tone: payload.tone ?? 'info' });
    };
    const handleError = (payload: { message: string }) => {
      setError(payload.message);
    };
    const handleKicked = (payload: { reason: string }) => {
      void voiceRef.current?.leave();
      clearActiveRoomCode();
      setRoom(null);
      setPlayerId(null);
      setInitialDrawingCommands([]);
      setSecretWord(null);
      setWordChoices(null);
      setUrlRoomCode(null);
      setError(payload.reason);
    };
    const handleWordChoices = (payload: WordChoicesPayload) => {
      setWordChoices(payload);
    };
    const handleSecretWord = (payload: SecretWordPayload) => {
      setSecretWord(payload.word);
    };
    const handleChatMessage = (message: ChatMessage) => {
      if (message.kind === 'correct') {
        soundEngine.play('correct');
      }
      setMessages((prev) => {
        const next = [...prev, message];
        return next.length > MAX_CHAT_HISTORY ? next.slice(-MAX_CHAT_HISTORY) : next;
      });
    };
    const handleDrawSync = (payload: DrawSyncPayload) => {
      setInitialDrawingCommands(payload.commands);
      drawingBoardRef.current?.syncCommands(payload.commands);
    };
    const handleDrawChunk = (chunk: StrokeChunkPayload) => {
      drawingBoardRef.current?.applyRemoteChunk(chunk);
    };
    const handleDrawFill = (cmd: FillCommand) => {
      drawingBoardRef.current?.applyRemoteFill(cmd);
    };
    const handleDrawClear = (cmd: ClearCommand) => {
      drawingBoardRef.current?.applyRemoteClear(cmd);
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.io.on('reconnect_attempt', handleReconnectAttempt);
    socket.on(EVENTS.ROOM_STATE, handleRoomState);
    socket.on(EVENTS.ROOM_NOTICE, handleNotice);
    socket.on(EVENTS.ROOM_ERROR, handleError);
    socket.on(EVENTS.ROOM_KICKED, handleKicked);
    socket.on(EVENTS.GAME_WORD_CHOICES, handleWordChoices);
    socket.on(EVENTS.GAME_SECRET_WORD, handleSecretWord);
    socket.on(EVENTS.CHAT_MESSAGE, handleChatMessage);
    socket.on(EVENTS.DRAW_SYNC, handleDrawSync);
    socket.on(EVENTS.DRAW_STROKE_CHUNK, handleDrawChunk);
    socket.on(EVENTS.DRAW_FILL, handleDrawFill);
    socket.on(EVENTS.DRAW_CLEAR, handleDrawClear);

    setConnected(socket.connected);

    return () => {
      clearWakingTimer();
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.io.off('reconnect_attempt', handleReconnectAttempt);
      socket.off(EVENTS.ROOM_STATE, handleRoomState);
      socket.off(EVENTS.ROOM_NOTICE, handleNotice);
      socket.off(EVENTS.ROOM_ERROR, handleError);
      socket.off(EVENTS.ROOM_KICKED, handleKicked);
      socket.off(EVENTS.GAME_WORD_CHOICES, handleWordChoices);
      socket.off(EVENTS.GAME_SECRET_WORD, handleSecretWord);
      socket.off(EVENTS.CHAT_MESSAGE, handleChatMessage);
      socket.off(EVENTS.DRAW_SYNC, handleDrawSync);
      socket.off(EVENTS.DRAW_STROKE_CHUNK, handleDrawChunk);
      socket.off(EVENTS.DRAW_FILL, handleDrawFill);
      socket.off(EVENTS.DRAW_CLEAR, handleDrawClear);
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  function handleNameChange(next: string) {
    setName(next);
    saveDisplayName(next);
    setError(null);
  }

  function handleAvatarChange(next: AvatarConfig) {
    setAvatar(next);
    saveAvatar(next);
  }

  function handleCreateRoom() {
    const socket = socketRef.current;
    const cleanedName = sanitizeDisplayName(name);
    if (!cleanedName) {
      setError('Please enter a display name first.');
      return;
    }
    if (!socket) return;

    setBusy(true);
    setError(null);
    setNotice(null);
    setMessages([]);
    setSecretWord(null);
    setWordChoices(null);

    socket.emit(
      EVENTS.ROOM_CREATE,
      {
        name: cleanedName,
        avatar,
        sessionToken: getOrCreateSessionToken(),
      },
      (res) => {
        setBusy(false);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        saveDisplayName(cleanedName);
        saveSessionToken(res.data.sessionToken);
        saveActiveRoomCode(res.data.room.code);
        setPlayerId(res.data.playerId);
        setRoom(res.data.room);
        setInitialDrawingCommands(res.data.drawingCommands);
        setUrlRoomCode(res.data.room.code);
      },
    );
  }

  function handleJoinRoom(rawCode: string) {
    const socket = socketRef.current;
    const cleanedName = sanitizeDisplayName(name);
    const code = normalizeRoomCode(rawCode);
    if (!cleanedName) {
      setError('Please enter a display name first.');
      return;
    }
    if (!socket) return;

    setBusy(true);
    setError(null);
    setNotice(null);
    setMessages([]);
    setSecretWord(null);
    setWordChoices(null);

    socket.emit(
      EVENTS.ROOM_JOIN,
      {
        code,
        name: cleanedName,
        avatar,
        sessionToken: getOrCreateSessionToken(),
      },
      (res) => {
        setBusy(false);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        saveDisplayName(cleanedName);
        saveSessionToken(res.data.sessionToken);
        saveActiveRoomCode(res.data.room.code);
        setPlayerId(res.data.playerId);
        setRoom(res.data.room);
        setInitialDrawingCommands(res.data.drawingCommands);
        setUrlRoomCode(res.data.room.code);
      },
    );
  }

  function handleUpdateSettings(patch: Partial<RoomSettings>) {
    const socket = socketRef.current;
    if (!socket) return;
    setError(null);
    socket.emit(EVENTS.ROOM_UPDATE_SETTINGS, patch, (res) => {
      if (!res.ok) {
        setError(res.error);
      }
    });
  }

  function handleStartGame() {
    const socket = socketRef.current;
    if (!socket) return;
    setError(null);
    setMessages([]);
    socket.emit(EVENTS.GAME_START, (res) => {
      if (res && !res.ok) {
        setError(res.error);
      }
    });
  }

  function handleChooseWord(index: number) {
    const socket = socketRef.current;
    if (!socket) return;
    socket.emit(EVENTS.GAME_CHOOSE_WORD, { index }, (res) => {
      if (res && !res.ok) {
        setError(res.error);
      }
    });
  }

  function handleReturnLobby() {
    const socket = socketRef.current;
    if (!socket) return;
    socket.emit(EVENTS.GAME_RETURN_LOBBY, (res) => {
      if (res && !res.ok) {
        setError(res.error);
      }
    });
  }

  const handleSendChat = useCallback((text: string) => {
    socketRef.current?.emit(EVENTS.CHAT_SEND, { text }, (res) => {
      if (res && !res.ok) {
        setError(res.error);
      }
    });
  }, []);

  const handleVoteKick = useCallback((targetId: string) => {
    socketRef.current?.emit(EVENTS.ROOM_VOTE_KICK, { targetId }, (res) => {
      if (res && !res.ok) {
        setError(res.error);
      }
    });
  }, []);

  const handleHostKick = useCallback((targetId: string) => {
    socketRef.current?.emit(EVENTS.ROOM_HOST_KICK, { targetId }, (res) => {
      if (res && !res.ok) {
        setError(res.error);
      }
    });
  }, []);

  const handleDrawingVote = useCallback((vote: DrawingVoteValue) => {
    socketRef.current?.emit(EVENTS.DRAWING_VOTE, { vote }, (res) => {
      if (res && !res.ok) {
        setError(res.error);
        return;
      }
      setMyDrawingVote(vote);
    });
  }, []);

  const handleLeaveRoom = () => {
    void voiceRef.current?.leave();
    const socket = socketRef.current;
    socket?.emit(EVENTS.ROOM_LEAVE);
    clearActiveRoomCode();
    setRoom(null);
    setPlayerId(null);
    setInitialDrawingCommands([]);
    setMessages([]);
    setSecretWord(null);
    setWordChoices(null);
    setError(null);
    setNotice(null);
    setUrlRoomCode(null);
  }

  const handleStrokeChunk = useCallback((chunk: StrokeChunkPayload) => {
    socketRef.current?.emit(EVENTS.DRAW_STROKE_CHUNK, chunk);
  }, []);

  const handleDrawFill = useCallback((payload: FillPayload) => {
    socketRef.current?.emit(EVENTS.DRAW_FILL, payload);
  }, []);

  const handleDrawClear = useCallback(() => {
    socketRef.current?.emit(EVENTS.DRAW_CLEAR, (res) => {
      if (res && !res.ok) {
        setError(res.error);
      }
    });
  }, []);

  const handleDrawUndo = useCallback(() => {
    socketRef.current?.emit(EVENTS.DRAW_UNDO, (res) => {
      if (res && !res.ok) {
        setError(res.error);
      }
    });
  }, []);

  const handleJoinVoice = useCallback(() => {
    if (!room) return;
    setVoiceError(null);
    void voiceRef.current?.join(room.code, getOrCreateSessionToken());
  }, [room]);

  const handleLeaveVoice = useCallback(() => {
    autoMutedRef.current = false;
    setVoiceAutoMuted(false);
    setVoiceMuted(false);
    void voiceRef.current?.leave();
  }, []);

  const handleToggleVoiceMute = useCallback(() => {
    const voice = voiceRef.current;
    if (!voice) return;
    const nextMuted = !voice.isMuted();
    autoMutedRef.current = false;
    setVoiceAutoMuted(false);
    setVoiceMuted(nextMuted);
    void voice.setMuted(nextMuted);
  }, []);

  const handleSetParticipantVolume = useCallback((identity: string, volume: number) => {
    voiceRef.current?.setParticipantVolume(identity, volume);
  }, []);

  const handleToggleMute = useCallback(() => {
    soundEngine.unlock();
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      saveMuted(next);
      return next;
    });
  }, []);

  if (room && playerId) {
    const wakingBar = !connected && (
      <div className="reconnecting-bar" role="status" data-testid="reconnecting-bar">
        <span className="spinner-ring is-sm" aria-hidden="true" />
        {wakingUp
          ? `Waking up the server${reconnectAttempt > 0 ? ` (attempt ${reconnectAttempt})` : '...'} — reconnecting automatically`
          : 'Reconnecting to server...'}
      </div>
    );

    if (room.phase !== 'LOBBY') {
      return (
        <>
          {wakingBar}
          <GameView
            room={room}
            playerId={playerId}
            messages={messages}
            secretWord={secretWord}
            wordChoices={wordChoices}
            muted={muted}
            error={error}
            drawingBoardRef={drawingBoardRef}
            initialDrawingCommands={initialDrawingCommands}
            onStrokeChunk={handleStrokeChunk}
            onDrawFill={handleDrawFill}
            onDrawClear={handleDrawClear}
            onDrawUndo={handleDrawUndo}
            onChooseWord={handleChooseWord}
            onReturnLobby={handleReturnLobby}
            onSendChat={handleSendChat}
            onVoteKick={handleVoteKick}
            onHostKick={handleHostKick}
            onToggleMute={handleToggleMute}
            myDrawingVote={myDrawingVote}
            onDrawingVote={handleDrawingVote}
            voiceState={voiceState}
            voiceMuted={voiceMuted}
            voiceAutoMuted={voiceAutoMuted}
            voiceError={voiceError}
            speakingIds={speakingIds}
            voiceParticipants={voiceParticipants}
            onJoinVoice={handleJoinVoice}
            onLeaveVoice={handleLeaveVoice}
            onToggleVoiceMute={handleToggleVoiceMute}
            onSetParticipantVolume={handleSetParticipantVolume}
            onLeaveRoom={handleLeaveRoom}
          />
        </>
      );
    }

    return (
      <>
        {wakingBar}
        <LobbyView
          room={room}
          playerId={playerId}
          notice={notice}
          muted={muted}
          error={error}
          drawingBoardRef={drawingBoardRef}
          initialDrawingCommands={initialDrawingCommands}
          onStrokeChunk={handleStrokeChunk}
          onFill={handleDrawFill}
          onDrawClear={handleDrawClear}
          onDrawUndo={handleDrawUndo}
          onUpdateSettings={handleUpdateSettings}
          onStartGame={handleStartGame}
          onVoteKick={handleVoteKick}
          onHostKick={handleHostKick}
          onToggleMute={handleToggleMute}
          voiceState={voiceState}
          voiceMuted={voiceMuted}
          voiceAutoMuted={voiceAutoMuted}
          voiceError={voiceError}
          speakingIds={speakingIds}
          voiceParticipants={voiceParticipants}
          onJoinVoice={handleJoinVoice}
          onLeaveVoice={handleLeaveVoice}
          onToggleVoiceMute={handleToggleVoiceMute}
          onSetParticipantVolume={handleSetParticipantVolume}
          onLeaveRoom={handleLeaveRoom}
        />
      </>
    );
  }

  return (
    <HomeView
      name={name}
      avatar={avatar}
      initialJoinCode={initialJoinCode}
      connected={connected}
      wakingUp={wakingUp}
      reconnectAttempt={reconnectAttempt}
      muted={muted}
      busy={busy}
      error={error}
      onNameChange={handleNameChange}
      onAvatarChange={handleAvatarChange}
      onToggleMute={handleToggleMute}
      onCreateRoom={handleCreateRoom}
      onJoinRoom={handleJoinRoom}
    />
  );
}
