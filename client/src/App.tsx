import { useEffect, useMemo, useRef, useState } from 'react';
import {
  EVENTS,
  normalizeRoomCode,
  sanitizeDisplayName,
  type AvatarConfig,
  type RoomSettings,
  type RoomSnapshot,
} from '@terivobatein/shared';
import { HomeView } from './components/HomeView';
import { LobbyView } from './components/LobbyView';
import { createGameSocket, type GameSocket } from './socket';
import {
  getOrCreateSessionToken,
  loadAvatar,
  loadDisplayName,
  saveAvatar,
  saveDisplayName,
  saveSessionToken,
} from './storage';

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
  const [connected, setConnected] = useState(false);
  const [name, setName] = useState(loadDisplayName);
  const [avatar, setAvatar] = useState<AvatarConfig>(loadAvatar);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: 'info' | 'warn' } | null>(null);

  const initialJoinCode = useMemo(() => getInitialRoomCodeFromUrl(), []);

  useEffect(() => {
    const socket = createGameSocket();
    socketRef.current = socket;

    const handleConnect = () => setConnected(true);
    const handleDisconnect = () => setConnected(false);
    const handleRoomState = (snapshot: RoomSnapshot) => {
      setRoom(snapshot);
    };
    const handleNotice = (payload: { message: string; tone?: 'info' | 'warn' }) => {
      setError(null);
      setNotice({ message: payload.message, tone: payload.tone ?? 'info' });
    };
    const handleError = (payload: { message: string }) => {
      setError(payload.message);
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on(EVENTS.ROOM_STATE, handleRoomState);
    socket.on(EVENTS.ROOM_NOTICE, handleNotice);
    socket.on(EVENTS.ROOM_ERROR, handleError);

    setConnected(socket.connected);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off(EVENTS.ROOM_STATE, handleRoomState);
      socket.off(EVENTS.ROOM_NOTICE, handleNotice);
      socket.off(EVENTS.ROOM_ERROR, handleError);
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
        setPlayerId(res.data.playerId);
        setRoom(res.data.room);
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
        setPlayerId(res.data.playerId);
        setRoom(res.data.room);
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
    socket.emit(EVENTS.GAME_START, (res) => {
      if (!res.ok) {
        if (res.code === 'NOT_IMPLEMENTED') {
          setNotice({ message: res.error, tone: 'info' });
        } else {
          setError(res.error);
        }
      }
    });
  }

  function handleLeaveRoom() {
    const socket = socketRef.current;
    socket?.emit(EVENTS.ROOM_LEAVE);
    setRoom(null);
    setPlayerId(null);
    setError(null);
    setNotice(null);
    setUrlRoomCode(null);
  }

  if (room && playerId) {
    return (
      <LobbyView
        room={room}
        playerId={playerId}
        notice={notice}
        error={error}
        onUpdateSettings={handleUpdateSettings}
        onStartGame={handleStartGame}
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
