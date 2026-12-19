import type { VoiceConnectionState } from '../voice/VoiceProvider';

interface VoiceControlsProps {
  state: VoiceConnectionState;
  muted: boolean;
  autoMuted: boolean;
  error: string | null;
  prominent?: boolean;
  participantCount?: number;
  onJoin: () => void;
  onLeave: () => void;
  onToggleMute: () => void;
}

export function MicIcon({ muted = false, size = 16 }: { muted?: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="17" x2="12" y2="21" />
      <line x1="8" y1="21" x2="16" y2="21" />
      {muted && <line x1="3" y1="3" x2="21" y2="21" strokeWidth="2.3" />}
    </svg>
  );
}

function PhoneOffIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10.7 13.3a15.9 15.9 0 0 0 6.6 3.7l2.2-2.2a1 1 0 0 1 1-.2c1.1.4 2.3.6 3.5.6a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.2.2 2.4.6 3.5a1 1 0 0 1-.2 1z" />
      <line x1="3" y1="3" x2="21" y2="21" strokeWidth="2.3" />
    </svg>
  );
}

export function VoiceControls({
  state,
  muted,
  autoMuted,
  error,
  prominent = false,
  participantCount = 0,
  onJoin,
  onLeave,
  onToggleMute,
}: VoiceControlsProps) {
  if (prominent) {
    return (
      <div
        className={`voice-banner card ${state === 'connected' ? 'is-connected' : ''}`}
        data-testid="voice-controls"
      >
        <div className="voice-banner-info">
          <span className={`voice-banner-icon ${state === 'connected' ? (muted ? 'is-muted' : 'is-live') : ''}`}>
            <MicIcon muted={state === 'connected' && muted} size={22} />
          </span>
          <div className="voice-banner-text">
            <strong>
              {state === 'connected'
                ? `Voice Chat Active${participantCount > 0 ? ` (${participantCount} joined)` : ''}`
                : 'Voice Chat'}
            </strong>
            <span>
              {state === 'connected'
                ? muted
                  ? autoMuted
                    ? 'Auto-muted while drawing'
                    : 'Your microphone is muted'
                  : 'Echo cancellation on — headphones help best'
                : 'Talk live with friends while you draw & guess'}
            </span>
          </div>
        </div>

        <div className="voice-banner-actions">
          {state === 'idle' || state === 'error' ? (
            <button
              type="button"
              className="btn btn-primary voice-join-btn icon-btn"
              data-testid="voice-join-btn"
              onClick={onJoin}
            >
              <MicIcon size={17} />
              <span>Join Voice</span>
            </button>
          ) : state === 'connecting' ? (
            <button type="button" className="btn btn-subtle icon-btn" disabled>
              <MicIcon size={17} />
              <span>Joining...</span>
            </button>
          ) : (
            <div className="voice-active-group">
              <button
                type="button"
                className={`btn icon-btn ${muted ? 'btn-voice-muted' : 'btn-primary'}`}
                data-testid="voice-mute-btn"
                onClick={onToggleMute}
              >
                <MicIcon muted={muted} size={17} />
                <span>{muted ? (autoMuted ? 'Muted (drawing)' : 'Mic Off') : 'Mic On'}</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost icon-btn"
                data-testid="voice-leave-btn"
                onClick={onLeave}
              >
                <PhoneOffIcon size={16} />
                <span>Leave</span>
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="voice-error-text voice-banner-error" role="alert" data-testid="voice-error">
            {error}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="voice-controls" data-testid="voice-controls">
      {state === 'idle' || state === 'error' ? (
        <button
          type="button"
          className="btn btn-secondary btn-sm voice-join-btn icon-btn"
          data-testid="voice-join-btn"
          onClick={onJoin}
        >
          <MicIcon size={15} />
          <span>Join voice</span>
        </button>
      ) : state === 'connecting' ? (
        <button type="button" className="btn btn-subtle btn-sm icon-btn" disabled>
          <MicIcon size={15} />
          <span>Joining...</span>
        </button>
      ) : (
        <div className="voice-active-group">
          <button
            type="button"
            className={`btn btn-sm icon-btn ${muted ? 'btn-voice-muted' : 'btn-primary'}`}
            data-testid="voice-mute-btn"
            onClick={onToggleMute}
          >
            <MicIcon muted={muted} size={15} />
            <span>{muted ? (autoMuted ? 'Muted (drawing)' : 'Mic Off') : 'Mic On'}</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm icon-btn"
            data-testid="voice-leave-btn"
            onClick={onLeave}
            title="Leave voice"
          >
            <PhoneOffIcon size={15} />
            <span>Leave</span>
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
