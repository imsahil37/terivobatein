import type { VoiceConnectionState } from '../voice/VoiceProvider';

interface VoiceControlsProps {
  state: VoiceConnectionState;
  muted: boolean;
  autoMuted: boolean;
  error: string | null;
  onJoin: () => void;
  onLeave: () => void;
  onToggleMute: () => void;
}

export function VoiceControls({
  state,
  muted,
  autoMuted,
  error,
  onJoin,
  onLeave,
  onToggleMute,
}: VoiceControlsProps) {
  return (
    <div className="voice-controls" data-testid="voice-controls">
      {state === 'idle' || state === 'error' ? (
        <button
          type="button"
          className="btn btn-secondary btn-sm voice-join-btn"
          data-testid="voice-join-btn"
          onClick={onJoin}
        >
          Join voice
        </button>
      ) : state === 'connecting' ? (
        <button type="button" className="btn btn-subtle btn-sm" disabled>
          Joining voice...
        </button>
      ) : (
        <div className="voice-active-group">
          <button
            type="button"
            className={`btn btn-sm ${muted ? 'btn-voice-muted' : 'btn-primary'}`}
            data-testid="voice-mute-btn"
            onClick={onToggleMute}
          >
            {muted ? (autoMuted ? 'Muted (drawing)' : 'Mic Off') : 'Mic On'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            data-testid="voice-leave-btn"
            onClick={onLeave}
          >
            Leave voice
          </button>
        </div>
      )}
      {error && (
        <span className="voice-error-text" role="alert" data-testid="voice-error">
          {error}
        </span>
      )}
    </div>
  );
}
