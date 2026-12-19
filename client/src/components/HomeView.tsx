import { useState, type FormEvent } from 'react';
import {
  GAME_CONFIG,
  normalizeRoomCode,
  type AvatarConfig,
} from '@terivobatein/shared';
import { AvatarBuilder } from './AvatarBuilder';
import { MuteButton } from './MuteButton';

interface HomeViewProps {
  name: string;
  avatar: AvatarConfig;
  initialJoinCode: string;
  connected: boolean;
  wakingUp: boolean;
  reconnectAttempt: number;
  muted: boolean;
  busy: boolean;
  error: string | null;
  onNameChange: (name: string) => void;
  onAvatarChange: (avatar: AvatarConfig) => void;
  onToggleMute: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
}

export function HomeView({
  name,
  avatar,
  initialJoinCode,
  connected,
  wakingUp,
  reconnectAttempt,
  muted,
  busy,
  error,
  onNameChange,
  onAvatarChange,
  onToggleMute,
  onCreateRoom,
  onJoinRoom,
}: HomeViewProps) {
  const [joinCode, setJoinCode] = useState(initialJoinCode);

  function handleJoinSubmit(e: FormEvent) {
    e.preventDefault();
    onJoinRoom(joinCode);
  }

  return (
    <main className="home-page">
      <header className="brand-header">
        <h1 className="brand-title">Terivobatein</h1>
        <p className="brand-subtitle">Private drawing, guessing &amp; voice rooms for friends</p>
      </header>

      <section className="card home-card">
        <div className="connection-pill-row">
          <span className={`connection-pill ${connected ? 'is-online' : 'is-connecting'}`}>
            <span className="status-dot" />
            {connected
              ? 'Connected'
              : wakingUp
                ? `Waking up the server${reconnectAttempt > 0 ? ` (try ${reconnectAttempt})` : '...'}`
                : 'Connecting to server...'}
          </span>
          <MuteButton muted={muted} onToggle={onToggleMute} />
        </div>

        {!connected && wakingUp && (
          <div className="waking-banner" role="status" data-testid="waking-banner">
            <span className="spinner-ring" aria-hidden="true" />
            <div>
              <strong>Waking up the server...</strong>
              <p>Free hosting sleeps when idle — hang tight, retrying automatically.</p>
            </div>
          </div>
        )}

        <label className="field">
          <span className="field-label">Your Name</span>
          <input
            type="text"
            className="text-input"
            placeholder="Enter display name"
            value={name}
            maxLength={GAME_CONFIG.DISPLAY_NAME_MAX_LENGTH}
            onChange={(e) => onNameChange(e.target.value)}
            autoFocus
          />
        </label>

        <AvatarBuilder avatar={avatar} onChange={onAvatarChange} />

        {error && <div className="error-banner" role="alert">{error}</div>}

        <div className="home-actions">
          <form className="join-form" onSubmit={handleJoinSubmit}>
            <input
              type="text"
              className="text-input code-input"
              placeholder="ROOM CODE"
              aria-label="Room code"
              value={joinCode}
              maxLength={GAME_CONFIG.ROOM_CODE_LENGTH}
              onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
            />
            <button
              type="submit"
              className={`btn ${initialJoinCode ? 'btn-primary' : 'btn-secondary'}`}
              disabled={busy || !connected || joinCode.length !== GAME_CONFIG.ROOM_CODE_LENGTH}
            >
              Join Room
            </button>
          </form>

          <div className="divider"><span>or</span></div>

          <button
            type="button"
            className={`btn ${initialJoinCode ? 'btn-secondary' : 'btn-primary'} btn-lg`}
            disabled={busy || !connected}
            onClick={onCreateRoom}
          >
            Create Private Room
          </button>
        </div>
      </section>
    </main>
  );
}
