import { describe, expect, it } from 'vitest';
import {
  createDefaultSettings,
  GAME_CONFIG,
  isValidRoomCode,
  mergeAndClampSettings,
  normalizeRoomCode,
  parseCustomWords,
  sanitizeAvatar,
  sanitizeDisplayName,
} from './index.js';

describe('shared validation helpers', () => {
  it('normalizes and validates room codes', () => {
    expect(normalizeRoomCode('ab-23k9')).toBe('AB23K');
    expect(isValidRoomCode('AB23K')).toBe(true);
    expect(isValidRoomCode('AB0IK')).toBe(false); // O/0/I excluded
    expect(isValidRoomCode('AB2')).toBe(false);
  });

  it('sanitizes display names', () => {
    expect(sanitizeDisplayName('  Alice   Wonder  ')).toBe('Alice Wonder');
    expect(sanitizeDisplayName('x'.repeat(50)).length).toBe(GAME_CONFIG.DISPLAY_NAME_MAX_LENGTH);
    expect(sanitizeDisplayName(123)).toBe('');
  });

  it('parses, trims, and deduplicates custom words', () => {
    const raw = 'apple, Banana\napple\r\n  ice   cream , , MANGO';
    expect(parseCustomWords(raw)).toEqual(['apple', 'Banana', 'ice cream', 'MANGO']);
  });

  it('clamps settings within config bounds and enforces custom word minimum', () => {
    const defaults = createDefaultSettings();
    const clamped = mergeAndClampSettings(
      defaults,
      {
        maxPlayers: 2,
        drawTimeSec: 999,
        rounds: 0,
        wordChoices: 99,
        hints: -4,
        customWordsRaw: 'one, two, three',
        customWordsOnly: true,
        autoMuteDrawer: true,
      },
      4,
    );

    expect(clamped.maxPlayers).toBe(4); // cannot drop below current players
    expect(clamped.drawTimeSec).toBe(GAME_CONFIG.DRAW_TIME_MAX_SEC);
    expect(clamped.rounds).toBe(GAME_CONFIG.ROUNDS_MIN);
    expect(clamped.wordChoices).toBe(GAME_CONFIG.WORD_CHOICES_MAX);
    expect(clamped.hints).toBe(GAME_CONFIG.HINTS_MIN);
    expect(clamped.customWordsOnly).toBe(false); // fewer than 10 words
    expect(clamped.autoMuteDrawer).toBe(true);

    const tenWords = Array.from({ length: 10 }, (_, i) => `word${i}`).join(', ');
    const withEnough = mergeAndClampSettings(clamped, {
      customWordsRaw: tenWords,
      customWordsOnly: true,
    });
    expect(withEnough.customWordsOnly).toBe(true);
  });

  it('falls back safely when sanitizing invalid avatars', () => {
    const sanitized = sanitizeAvatar({
      color: '#000000',
      eyes: 'laser',
      mouth: 'smile',
      accessory: 'cape',
    });
    expect(sanitized.mouth).toBe('smile');
    expect(sanitized.color).not.toBe('#000000');
  });
});
