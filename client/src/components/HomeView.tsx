import { useState, type FormEvent } from 'react';
import {
  AVATAR_OPTIONS,
  GAME_CONFIG,
  normalizeRoomCode,
  randomAvatar,
  type AvatarConfig,
} from '@terivobatein/shared';
import { AvatarSvg } from './AvatarSvg';

interface HomeViewProps {
  name: string;
  avatar: AvatarConfig;
  initialJoinCode: string;
  connected: boolean;
  busy: boolean;
  error: string | null;
  onNameChange: (name: string) => void;
  onAvatarChange: (avatar: AvatarConfig) => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
}

export function HomeView({
  name,
  avatar,
  initialJoinCode,
  connected,
  busy,
  error,
  onNameChange,
  onAvatarChange,
  onCreateRoom,
  onJoinRoom,
}: HomeViewProps) {
  const [joinCode, setJoinCode] = useState(initialJoinCode);

  function cycleOption<T>(items: readonly T[], current: T, delta: number): T {
    const idx = items.indexOf(current);
    const next = (idx + delta + items.length) % items.length;
    return items[next] as T;
  }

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
            {connected ? 'Connected' : 'Connecting to server...'}
          </span>
        </div>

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

        <div className="avatar-picker">
          <div className="avatar-preview-wrap">
            <AvatarSvg avatar={avatar} size={88} />
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              onClick={() => onAvatarChange(randomAvatar())}
            >
              Random
            </button>
          </div>
          <div className="avatar-controls">
            <div className="color-swatches" role="group" aria-label="Avatar color">
              {AVATAR_OPTIONS.colors.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`swatch ${avatar.color === color ? 'is-active' : ''}`}
                  style={{ backgroundColor: color }}
                  aria-label={`Select color ${color}`}
                  onClick={() => onAvatarChange({ ...avatar, color })}
                />
              ))}
            </div>
            <div className="part-row">
              <button
                type="button"
                className="btn btn-subtle btn-xs"
                onClick={() =>
                  onAvatarChange({
                    ...avatar,
                    eyes: cycleOption(AVATAR_OPTIONS.eyes, avatar.eyes, 1),
                  })
                }
              >
                Eyes: {avatar.eyes}
              </button>
              <button
                type="button"
                className="btn btn-subtle btn-xs"
                onClick={() =>
                  onAvatarChange({
                    ...avatar,
                    mouth: cycleOption(AVATAR_OPTIONS.mouths, avatar.mouth, 1),
                  })
                }
              >
                Mouth: {avatar.mouth}
              </button>
              <button
                type="button"
                className="btn btn-subtle btn-xs"
                onClick={() =>
                  onAvatarChange({
                    ...avatar,
                    accessory: cycleOption(AVATAR_OPTIONS.accessories, avatar.accessory, 1),
                  })
                }
              >
                Gear: {avatar.accessory}
              </button>
            </div>
          </div>
        </div>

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
