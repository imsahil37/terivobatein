import { AVATAR_OPTIONS, GAME_CONFIG } from './config.js';
import type {
  AvatarAccessory,
  AvatarConfig,
  AvatarEyes,
  AvatarMouth,
  RoomSettings,
} from './types.js';

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function createDefaultSettings(): RoomSettings {
  return {
    maxPlayers: GAME_CONFIG.MAX_MAX_PLAYERS_DEFAULT,
    drawTimeSec: GAME_CONFIG.DRAW_TIME_DEFAULT_SEC,
    rounds: GAME_CONFIG.ROUNDS_DEFAULT,
    wordChoices: GAME_CONFIG.WORD_CHOICES_DEFAULT,
    hints: GAME_CONFIG.HINTS_DEFAULT,
    customWordsRaw: '',
    customWordsOnly: false,
    autoMuteDrawer: false,
  };
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, GAME_CONFIG.ROOM_CODE_LENGTH);
}

export function isValidRoomCode(code: string): boolean {
  if (code.length !== GAME_CONFIG.ROOM_CODE_LENGTH) return false;
  for (const ch of code) {
    if (!GAME_CONFIG.ROOM_CODE_ALPHABET.includes(ch)) return false;
  }
  return true;
}

export function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, GAME_CONFIG.DISPLAY_NAME_MAX_LENGTH);
}

export function parseCustomWords(raw: string): string[] {
  const limited = raw.slice(0, GAME_CONFIG.CUSTOM_WORDS_MAX_RAW_LENGTH);
  const parts = limited.split(/[,\n\r]+/);
  const seen = new Set<string>();
  const words: string[] = [];

  for (const part of parts) {
    const cleaned = part.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    const clipped = cleaned.slice(0, GAME_CONFIG.CUSTOM_WORD_MAX_LENGTH);
    const key = clipped.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    words.push(clipped);
    if (words.length >= GAME_CONFIG.CUSTOM_WORDS_MAX_COUNT) break;
  }

  return words;
}

export function mergeAndClampSettings(
  current: RoomSettings,
  patch: Partial<RoomSettings>,
  currentPlayerCount = 0,
): RoomSettings {
  const minPlayers = Math.max(GAME_CONFIG.MIN_MAX_PLAYERS, currentPlayerCount);
  const customWordsRaw =
    typeof patch.customWordsRaw === 'string'
      ? patch.customWordsRaw.slice(0, GAME_CONFIG.CUSTOM_WORDS_MAX_RAW_LENGTH)
      : current.customWordsRaw;

  const parsedCustomWords = parseCustomWords(customWordsRaw);
  const requestedCustomOnly =
    typeof patch.customWordsOnly === 'boolean'
      ? patch.customWordsOnly
      : current.customWordsOnly;

  const customWordsOnly =
    requestedCustomOnly && parsedCustomWords.length >= GAME_CONFIG.CUSTOM_WORDS_ONLY_MIN;

  return {
    maxPlayers: clampInt(
      patch.maxPlayers ?? current.maxPlayers,
      minPlayers,
      GAME_CONFIG.MAX_MAX_PLAYERS_LIMIT,
      current.maxPlayers,
    ),
    drawTimeSec: clampInt(
      patch.drawTimeSec ?? current.drawTimeSec,
      GAME_CONFIG.DRAW_TIME_MIN_SEC,
      GAME_CONFIG.DRAW_TIME_MAX_SEC,
      current.drawTimeSec,
    ),
    rounds: clampInt(
      patch.rounds ?? current.rounds,
      GAME_CONFIG.ROUNDS_MIN,
      GAME_CONFIG.ROUNDS_MAX,
      current.rounds,
    ),
    wordChoices: clampInt(
      patch.wordChoices ?? current.wordChoices,
      GAME_CONFIG.WORD_CHOICES_MIN,
      GAME_CONFIG.WORD_CHOICES_MAX,
      current.wordChoices,
    ),
    hints: clampInt(
      patch.hints ?? current.hints,
      GAME_CONFIG.HINTS_MIN,
      GAME_CONFIG.HINTS_MAX,
      current.hints,
    ),
    customWordsRaw,
    customWordsOnly,
    autoMuteDrawer:
      typeof patch.autoMuteDrawer === 'boolean'
        ? patch.autoMuteDrawer
        : current.autoMuteDrawer,
  };
}

export function randomAvatar(): AvatarConfig {
  const pick = <T,>(items: readonly T[]): T =>
    items[Math.floor(Math.random() * items.length)] as T;
  return {
    color: pick(AVATAR_OPTIONS.colors),
    eyes: pick(AVATAR_OPTIONS.eyes),
    mouth: pick(AVATAR_OPTIONS.mouths),
    accessory: pick(AVATAR_OPTIONS.accessories),
  };
}

export function sanitizeAvatar(raw: unknown): AvatarConfig {
  const fallback = randomAvatar();
  if (!raw || typeof raw !== 'object') return fallback;
  const candidate = raw as Partial<Record<keyof AvatarConfig, unknown>>;

  const color =
    typeof candidate.color === 'string' &&
    (AVATAR_OPTIONS.colors as readonly string[]).includes(candidate.color)
      ? candidate.color
      : fallback.color;

  const eyes: AvatarEyes =
    typeof candidate.eyes === 'string' &&
    (AVATAR_OPTIONS.eyes as readonly string[]).includes(candidate.eyes)
      ? (candidate.eyes as AvatarEyes)
      : fallback.eyes;

  const mouth: AvatarMouth =
    typeof candidate.mouth === 'string' &&
    (AVATAR_OPTIONS.mouths as readonly string[]).includes(candidate.mouth)
      ? (candidate.mouth as AvatarMouth)
      : fallback.mouth;

  const accessory: AvatarAccessory =
    typeof candidate.accessory === 'string' &&
    (AVATAR_OPTIONS.accessories as readonly string[]).includes(candidate.accessory)
      ? (candidate.accessory as AvatarAccessory)
      : fallback.accessory;

  return { color, eyes, mouth, accessory };
}
