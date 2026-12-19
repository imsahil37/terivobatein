import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '@terivobatein/shared';
import { evaluateGuess, levenshteinDistance, normalizeGuess } from './GuessService.js';
import {
  computeHintRevealElapsedSec,
  formatWordHint,
  getMaxHintsForWord,
  pickRandomUnrevealedIndex,
} from './HintService.js';
import {
  calculateDrawerPoints,
  calculateGuesserPoints,
  computeRankMap,
} from './ScoreService.js';
import { WordService } from './WordService.js';

describe('Game services (Milestone 4)', () => {
  describe('WordService', () => {
    it('loads at least 1,500 unique original built-in words', () => {
      const ws = new WordService();
      expect(ws.builtInCount).toBeGreaterThanOrEqual(1500);
    });

    it('merges custom words, supports custom-only mode, and avoids repeats', () => {
      const ws = new WordService(['alpha', 'beta', 'gamma']);
      const custom10 = Array.from({ length: 10 }, (_, i) => `custom${i}`).join(', ');
      const used = new Set<string>();

      const customOnly = ws.pickChoices({
        count: 5,
        customWordsRaw: custom10,
        customWordsOnly: true,
        usedNormalized: used,
      });
      expect(customOnly).toHaveLength(5);
      for (const word of customOnly) {
        expect(word.startsWith('custom')).toBe(true);
        used.add(normalizeGuess(word));
      }

      const next5 = ws.pickChoices({
        count: 5,
        customWordsRaw: custom10,
        customWordsOnly: true,
        usedNormalized: used,
      });
      expect(next5).toHaveLength(5);
      for (const word of next5) {
        expect(used.has(normalizeGuess(word))).toBe(false);
      }

      // Fewer than 10 custom words falls back to merged pool
      const merged = ws.buildPool('Mango, alpha', false);
      expect(merged.map((w) => w.toLowerCase())).toContain('mango');
      expect(merged.map((w) => w.toLowerCase())).toContain('alpha');
      expect(merged.map((w) => w.toLowerCase())).toContain('beta');
    });
  });

  describe('GuessService', () => {
    it('normalizes case, whitespace, Unicode, and diacritics', () => {
      expect(normalizeGuess('  Café   Crème ')).toBe('cafe creme');
      expect(evaluateGuess('CAFÉ', 'cafe')).toBe('correct');
      expect(evaluateGuess('  ice   cream ', 'ice cream')).toBe('correct');
    });

    it('detects close guesses at edit distance 1 only', () => {
      expect(levenshteinDistance('apple', 'aple')).toBe(1);
      expect(levenshteinDistance('apple', 'apples')).toBe(1);
      expect(levenshteinDistance('apple', 'ample')).toBe(1);
      expect(levenshteinDistance('apple', 'apxxe')).toBe(2);

      expect(evaluateGuess('aple', 'apple')).toBe('close');
      expect(evaluateGuess('apples', 'apple')).toBe('close');
      expect(evaluateGuess('apxxe', 'apple')).toBe('miss');
      expect(evaluateGuess('', 'apple')).toBe('miss');
    });
  });

  describe('ScoreService', () => {
    it('scales guesser points, averages drawer points, and ties share rank', () => {
      expect(calculateGuesserPoints(80, 80)).toBe(GAME_CONFIG.GUESS_MAX_POINTS);
      expect(calculateGuesserPoints(0, 80)).toBe(GAME_CONFIG.GUESS_MIN_POINTS);
      expect(calculateGuesserPoints(40, 80)).toBe(
        Math.round((GAME_CONFIG.GUESS_MAX_POINTS + GAME_CONFIG.GUESS_MIN_POINTS) / 2),
      );

      expect(calculateDrawerPoints([])).toBe(0);
      expect(calculateDrawerPoints([400, 200])).toBe(300);

      const ranks = computeRankMap([
        { id: 'a', score: 500 },
        { id: 'b', score: 500 },
        { id: 'c', score: 300 },
        { id: 'd', score: 100 },
      ]);
      expect(ranks.get('a')).toBe(1);
      expect(ranks.get('b')).toBe(1);
      expect(ranks.get('c')).toBe(3);
      expect(ranks.get('d')).toBe(4);
    });
  });

  describe('HintService', () => {
    it('preserves spaces and hyphens as literal separators and skips short words', () => {
      expect(formatWordHint('ice cream', new Set([4]))).toBe('___ c____');
      expect(formatWordHint('t-shirt', new Set([2]))).toBe('_-s____');

      expect(getMaxHintsForWord('hi', 3)).toBe(0);
      expect(getMaxHintsForWord('cat', 3)).toBe(1);
      expect(getMaxHintsForWord('umbrella', 2)).toBe(2);
      expect(getMaxHintsForWord('umbrella', 5)).toBe(3); // keeps blanks remaining

      expect(computeHintRevealElapsedSec('umbrella', 90, 2)).toEqual([30, 60]);
      expect(computeHintRevealElapsedSec('hi', 90, 2)).toEqual([]);

      const revealed = new Set<number>([0, 1, 2, 3, 4]);
      const next = pickRandomUnrevealedIndex('abcdef', revealed);
      expect(next).toBe(5);
      revealed.add(5);
      expect(pickRandomUnrevealedIndex('abcdef', revealed)).toBeNull();
    });
  });
});
