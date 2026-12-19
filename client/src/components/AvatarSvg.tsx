import type { AvatarConfig } from '@terivobatein/shared';

interface AvatarSvgProps {
  avatar: AvatarConfig;
  size?: number;
  className?: string;
}

export function AvatarSvg({ avatar, size = 48, className }: AvatarSvgProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="Player avatar"
    >
      {/* Head base */}
      <circle
        cx="32"
        cy="34"
        r="22"
        fill={avatar.color}
        stroke="#1F2329"
        strokeWidth="3"
      />
      {/* Subtle cheek shine */}
      <ellipse cx="22" cy="26" rx="5" ry="3" fill="rgba(255,255,255,0.35)" transform="rotate(-22 22 26)" />

      {/* Eyes */}
      {avatar.eyes === 'dots' && (
        <>
          <circle cx="24" cy="31" r="3.2" fill="#1F2329" />
          <circle cx="40" cy="31" r="3.2" fill="#1F2329" />
          <circle cx="25" cy="30" r="1" fill="#FFFFFF" />
          <circle cx="41" cy="30" r="1" fill="#FFFFFF" />
        </>
      )}
      {avatar.eyes === 'happy' && (
        <>
          <path d="M19 32 Q24 26 29 32" fill="none" stroke="#1F2329" strokeWidth="3" strokeLinecap="round" />
          <path d="M35 32 Q40 26 45 32" fill="none" stroke="#1F2329" strokeWidth="3" strokeLinecap="round" />
        </>
      )}
      {avatar.eyes === 'wink' && (
        <>
          <circle cx="24" cy="31" r="3.2" fill="#1F2329" />
          <circle cx="25" cy="30" r="1" fill="#FFFFFF" />
          <path d="M35 31 Q40 27 45 31" fill="none" stroke="#1F2329" strokeWidth="3" strokeLinecap="round" />
        </>
      )}
      {avatar.eyes === 'wide' && (
        <>
          <circle cx="24" cy="31" r="5" fill="#FFFFFF" stroke="#1F2329" strokeWidth="2.4" />
          <circle cx="40" cy="31" r="5" fill="#FFFFFF" stroke="#1F2329" strokeWidth="2.4" />
          <circle cx="24" cy="31" r="2.2" fill="#1F2329" />
          <circle cx="40" cy="31" r="2.2" fill="#1F2329" />
        </>
      )}
      {avatar.eyes === 'sleepy' && (
        <>
          <path d="M19 31 Q24 35 29 31" fill="none" stroke="#1F2329" strokeWidth="3" strokeLinecap="round" />
          <path d="M35 31 Q40 35 45 31" fill="none" stroke="#1F2329" strokeWidth="3" strokeLinecap="round" />
        </>
      )}

      {/* Mouth */}
      {avatar.mouth === 'smile' && (
        <path d="M23 41 Q32 49 41 41" fill="none" stroke="#1F2329" strokeWidth="3" strokeLinecap="round" />
      )}
      {avatar.mouth === 'grin' && (
        <>
          <path d="M21 40 Q32 51 43 40 Z" fill="#FFFFFF" stroke="#1F2329" strokeWidth="2.5" strokeLinejoin="round" />
        </>
      )}
      {avatar.mouth === 'open' && (
        <ellipse cx="32" cy="43" rx="5" ry="4.5" fill="#1F2329" />
      )}
      {avatar.mouth === 'flat' && (
        <line x1="25" y1="43" x2="39" y2="43" stroke="#1F2329" strokeWidth="3" strokeLinecap="round" />
      )}
      {avatar.mouth === 'cat' && (
        <path d="M22 42 Q27 47 32 41 Q37 47 42 42" fill="none" stroke="#1F2329" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      )}

      {/* Accessory */}
      {avatar.accessory === 'hat' && (
        <g>
          <path d="M14 19 Q32 6 50 19 Z" fill="#2B3242" stroke="#1F2329" strokeWidth="2.5" strokeLinejoin="round" />
          <rect x="9" y="17" width="46" height="5" rx="2.5" fill="#4C6EF5" stroke="#1F2329" strokeWidth="2.2" />
        </g>
      )}
      {avatar.accessory === 'glasses' && (
        <g>
          <rect x="15" y="25" width="15" height="11" rx="4" fill="rgba(255,255,255,0.22)" stroke="#1F2329" strokeWidth="2.5" />
          <rect x="34" y="25" width="15" height="11" rx="4" fill="rgba(255,255,255,0.22)" stroke="#1F2329" strokeWidth="2.5" />
          <line x1="30" y1="30" x2="34" y2="30" stroke="#1F2329" strokeWidth="2.5" />
        </g>
      )}
      {avatar.accessory === 'crown-pin' && (
        <path
          d="M22 14 L25 6 L32 12 L39 6 L42 14 Z"
          fill="#FFD43B"
          stroke="#1F2329"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      )}
      {avatar.accessory === 'bow' && (
        <g transform="translate(42 14) rotate(18)">
          <path d="M0 0 L-9 -6 L-9 6 Z" fill="#FF6B9E" stroke="#1F2329" strokeWidth="2" strokeLinejoin="round" />
          <path d="M0 0 L9 -6 L9 6 Z" fill="#FF6B9E" stroke="#1F2329" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="0" cy="0" r="3" fill="#FFD43B" stroke="#1F2329" strokeWidth="2" />
        </g>
      )}
      {avatar.accessory === 'headphones' && (
        <g>
          <path d="M11 33 C11 10 53 10 53 33" fill="none" stroke="#1F2329" strokeWidth="4" />
          <rect x="6" y="27" width="8" height="15" rx="4" fill="#4C6EF5" stroke="#1F2329" strokeWidth="2.2" />
          <rect x="50" y="27" width="8" height="15" rx="4" fill="#4C6EF5" stroke="#1F2329" strokeWidth="2.2" />
        </g>
      )}
    </svg>
  );
}

export function CrownIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-label="Room host"
      role="img"
      className="crown-icon"
    >
      <path
        d="M3 18 L5 7 L10 12 L12 5 L14 12 L19 7 L21 18 Z"
        fill="#FFD43B"
        stroke="#8C6200"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <rect x="4" y="18" width="16" height="2.6" rx="1" fill="#FCC419" stroke="#8C6200" strokeWidth="1.5" />
    </svg>
  );
}

export function PencilIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-label="Drawing"
      role="img"
      className="pencil-icon"
    >
      <path
        d="M4 17 L15 6 L19 10 L8 21 L3 22 Z"
        fill="#4DABF7"
        stroke="#1F2329"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M13 8 L17 12" stroke="#1F2329" strokeWidth="1.6" />
      <path d="M3 22 L4 17 L8 21 Z" fill="#FFD43B" stroke="#1F2329" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
