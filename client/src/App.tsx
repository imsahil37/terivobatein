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
import { createGameSocket, type GameSocket } from './socket';
import {
  clearActiveRoomCode,
  getOrCreateSessionToken,
  loadActiveRoomCode,
  loadAvatar,
  loadDisplayName,
  saveActiveRoomCode,
  saveAvatar,
  saveDisplayName,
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

  const [connected, setConnected] = useState(false);
  const [name, setName] = useState(loadDisplayName);
  const [avatar, setAvatar] = useState<AvatarConfig>(loadAvatar);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [initialDrawingCommands, setInitialDrawingCommands] = useState<DrawingCommand[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [secretWord, setSecretWord] = useState<string | null>(null);
  const [wordChoices, setWordChoices] = useState<WordChoicesPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: 'info' | 'warn' } | null>(null);

  const initialJoinCode = useMemo(() => getInitialRoomCodeFromUrl(), []);

  useEffect(() => {
    roomCodeRef.current = room?.code ?? null;
  }, [room?.code]);

  useEffect(() => {
    const socket = createGameSocket();
    socketRef.current = socket;

    const handleConnect = () => {
      setConnected(true);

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

    const handleDisconnect = () => setConnected(false);
    const handleRoomState = (snapshot: RoomSnapshot) => {
      setRoom(snapshot);
      if (snapshot.phase !== 'CHOOSING_WORD') {
        setWordChoices(null);
      }
      if (snapshot.phase !== 'DRAWING') {
        setSecretWord(null);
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
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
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

  function handleLeaveRoom() {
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

  if (room && playerId) {
    if (room.phase !== 'LOBBY') {
      return (
        <GameView
          room={room}
          playerId={playerId}
          messages={messages}
          secretWord={secretWord}
          wordChoices={wordChoices}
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
          onLeaveRoom={handleLeaveRoom}
        />
      );
    }

    return (
      <LobbyView
        room={room}
        playerId={playerId}
        notice={notice}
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
        onLeaveRoom={handleLeaveRoom}
      />
    );
  }

  return (
    <HomeView
      name={name}
      avatar={avatar}
      initialJoinCode={initialJoinCode}
      connected={connected}
      busy={busy}
      error={error}
      onNameChange={handleNameChange}
      onAvatarChange={handleAvatarChange}
      onCreateRoom={handleCreateRoom}
      onJoinRoom={handleJoinRoom}
    />
  );
}
