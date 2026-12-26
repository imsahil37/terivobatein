/**
 * Central tunable configuration for Terivobatein.
 * Every tunable number and option lives here so adjustments after playtesting
 * happen in a single place.
 */

export const GAME_CONFIG = {
  // Room & lobby
  ROOM_CODE_LENGTH: 5,
  ROOM_CODE_ALPHABET: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
  EMPTY_ROOM_TTL_MS: 60_000,
  RECONNECT_GRACE_MS: 30_000,

  // Player limits & identity
  MIN_PLAYERS_TO_START: 2,
  MIN_MAX_PLAYERS: 2,
  MAX_MAX_PLAYERS_DEFAULT: 6,
  MAX_MAX_PLAYERS_LIMIT: 8,
  DISPLAY_NAME_MIN_LENGTH: 1,
  DISPLAY_NAME_MAX_LENGTH: 20,

  // Host-configurable room settings
  DRAW_TIME_MIN_SEC: 15,
  DRAW_TIME_MAX_SEC: 240,
  DRAW_TIME_DEFAULT_SEC: 80,

  ROUNDS_MIN: 2,
  ROUNDS_MAX: 10,
  ROUNDS_DEFAULT: 3,

  WORD_CHOICES_MIN: 1,
  WORD_CHOICES_MAX: 5,
  WORD_CHOICES_DEFAULT: 3,

  HINTS_MIN: 0,
  HINTS_MAX: 5,
  HINTS_DEFAULT: 2,

  // Custom words
  CUSTOM_WORDS_ONLY_MIN: 10,
  CUSTOM_WORDS_MAX_COUNT: 500,
  CUSTOM_WORD_MAX_LENGTH: 40,
  CUSTOM_WORDS_MAX_RAW_LENGTH: 12_000,

  // Game timing (tune)
  WORD_CHOICE_TIME_SEC: 15,
  FIRST_GUESS_CAP_SEC: 30,
  TURN_END_DURATION_SEC: 5,
  GAME_END_DURATION_SEC: 10,
  COUNTDOWN_TICK_START_SEC: 10,

  // Hints (tune)
  MIN_WORD_LENGTH_FOR_HINTS: 3,

  // Scoring (tune)
  GUESS_MAX_POINTS: 500,
  GUESS_MIN_POINTS: 50,

  // Guessing & chat
  CLOSE_GUESS_MAX_DISTANCE: 1,
  CHAT_MAX_LENGTH: 100,
  CHAT_RATE_LIMIT_WINDOW_MS: 3_000,
  CHAT_RATE_LIMIT_MAX_MESSAGES: 5,
  SETTINGS_RATE_LIMIT_WINDOW_MS: 2_000,
  SETTINGS_RATE_LIMIT_MAX_UPDATES: 20,
  KICK_RATE_LIMIT_WINDOW_MS: 3_000,
  KICK_RATE_LIMIT_MAX_ACTIONS: 5,
  VOTE_RATE_LIMIT_WINDOW_MS: 3_000,
  VOTE_RATE_LIMIT_MAX_ACTIONS: 6,
  VOICE_TOKEN_TTL_SEC: 600,
  VOICE_TOKEN_RATE_LIMIT_WINDOW_MS: 10_000,
  VOICE_TOKEN_RATE_LIMIT_MAX: 6,

  // Canvas & drawing
  CANVAS_WIDTH: 800,
  CANVAS_HEIGHT: 600,
  STROKE_BATCH_INTERVAL_MS: 35,
  MAX_POINTS_PER_STROKE_CHUNK: 250,
  MAX_POINTS_PER_STROKE: 2_000,
  MAX_COMMANDS_PER_TURN: 500,
  MAX_STROKE_ID_LENGTH: 64,
  DRAW_RATE_LIMIT_WINDOW_MS: 1_000,
  DRAW_RATE_LIMIT_MAX_EVENTS: 60,
  TOUCH_STABILIZER_ALPHA: 0.45,
  TOUCH_MIN_POINT_DIST: 3.5,
  MOUSE_STABILIZER_ALPHA: 0.72,
  MOUSE_MIN_POINT_DIST: 1.5,
  FILL_COLOR_TOLERANCE: 32,
  BRUSH_SIZES: [4, 9, 16, 28] as const,
  COLOR_PALETTE: [
    // Row 1: brights & light tones
    '#FFFFFF', '#C7C9D1', '#FF4D4D', '#FF922B', '#FFD43B',
    '#69DB7C', '#38D9A9', '#4DABF7', '#9775FA', '#F783AC',
    // Row 2: darks & deep tones
    '#1F2329', '#5A6270', '#B01E28', '#C2560C', '#B88900',
    '#2B8A3E', '#0B7285', '#1864AB', '#5F3DC4', '#A61E4D',
  ] as const,
} as const;

export const AVATAR_OPTIONS = {
  colors: [
    '#FF6B6B',
    '#FFA94D',
    '#FFD43B',
    '#69DB7C',
    '#38D9A9',
    '#4DABF7',
    '#9775FA',
    '#F783AC',
    '#A9E34B',
    '#66D9E8',
  ] as const,
  eyes: ['dots', 'happy', 'wink', 'wide', 'sleepy'] as const,
  mouths: ['smile', 'grin', 'open', 'flat', 'cat'] as const,
  accessories: ['none', 'hat', 'glasses', 'crown-pin', 'bow', 'headphones'] as const,
} as const;
