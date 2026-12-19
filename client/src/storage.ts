import { randomAvatar, sanitizeAvatar, sanitizeDisplayName, type AvatarConfig } from '@terivobatein/shared';

const KEYS = {
  displayName: 'terivobatein:name',
  avatar: 'terivobatein:avatar',
  sessionToken: 'terivobatein:session',
  activeRoom: 'terivobatein:active_room',
} as const;

export function loadDisplayName(): string {
  try {
    return sanitizeDisplayName(localStorage.getItem(KEYS.displayName) ?? '');
  } catch {
    return '';
  }
}

export function saveDisplayName(name: string): void {
  try {
    localStorage.setItem(KEYS.displayName, sanitizeDisplayName(name));
  } catch {
    // ignore storage errors
  }
}

export function loadAvatar(): AvatarConfig {
  try {
    const raw = localStorage.getItem(KEYS.avatar);
    if (!raw) return randomAvatar();
    return sanitizeAvatar(JSON.parse(raw));
  } catch {
    return randomAvatar();
  }
}

export function saveAvatar(avatar: AvatarConfig): void {
  try {
    localStorage.setItem(KEYS.avatar, JSON.stringify(avatar));
  } catch {
    // ignore storage errors
  }
}

export function getOrCreateSessionToken(): string {
  try {
    const existing = localStorage.getItem(KEYS.sessionToken);
    if (existing && existing.length >= 16) {
      return existing;
    }
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(KEYS.sessionToken, created);
    return created;
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
}

export function saveSessionToken(token: string): void {
  try {
    localStorage.setItem(KEYS.sessionToken, token);
  } catch {
    // ignore storage errors
  }
}

export function loadActiveRoomCode(): string | null {
  try {
    const raw = sessionStorage.getItem(KEYS.activeRoom);
    return raw && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

export function saveActiveRoomCode(code: string): void {
  try {
    sessionStorage.setItem(KEYS.activeRoom, code);
  } catch {
    // ignore storage errors
  }
}

export function clearActiveRoomCode(): void {
  try {
    sessionStorage.removeItem(KEYS.activeRoom);
  } catch {
    // ignore storage errors
  }
}

const MUTE_KEY = 'terivobatein:muted';

export function loadMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}
