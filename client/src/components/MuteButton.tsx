interface MuteButtonProps {
  muted: boolean;
  onToggle: () => void;
}

export function MuteButton({ muted, onToggle }: MuteButtonProps) {
  return (
    <button
      type="button"
      className={`btn btn-ghost btn-sm mute-btn ${muted ? 'is-muted' : ''}`}
      data-testid="mute-toggle"
      title={muted ? 'Unmute sounds' : 'Mute sounds'}
      aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
      aria-pressed={muted}
      onClick={onToggle}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M4 9 H8 L13 4 V20 L8 15 H4 Z"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {muted ? (
          <>
            <line x1="16.5" y1="8.5" x2="21.5" y2="15.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            <line x1="21.5" y1="8.5" x2="16.5" y2="15.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </>
        ) : (
          <>
            <path d="M16.5 8.5 Q19.5 12 16.5 15.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            <path d="M19 6 Q23.5 12 19 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </>
        )}
      </svg>
    </button>
  );
}
