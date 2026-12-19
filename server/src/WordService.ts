import { randomInt } from 'node:crypto';
import { GAME_CONFIG, parseCustomWords } from '@terivobatein/shared';
import { normalizeGuess } from './GuessService.js';
import { BUILTIN_WORDS } from './words.js';

export class WordService {
  private readonly builtIn: readonly string[];

  constructor(builtInWords: readonly string[] = BUILTIN_WORDS) {
    this.builtIn = builtInWords;
  }

  get builtInCount(): number {
    return this.builtIn.length;
  }

  buildPool(customWordsRaw: string, customWordsOnly: boolean): string[] {
    const customWords = parseCustomWords(customWordsRaw);
    if (customWordsOnly && customWords.length >= GAME_CONFIG.CUSTOM_WORDS_ONLY_MIN) {
      return customWords;
    }

    const seen = new Set<string>();
    const combined: string[] = [];

    for (const word of [...customWords, ...this.builtIn]) {
      const key = normalizeGuess(word);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      combined.push(word);
    }

    return combined;
  }

  pickChoices(params: {
    count: number;
    customWordsRaw: string;
    customWordsOnly: boolean;
    usedNormalized: Set<string>;
  }): string[] {
    const pool = this.buildPool(params.customWordsRaw, params.customWordsOnly);
    if (pool.length === 0) return ['apple'];

    let available = pool.filter((w) => !params.usedNormalized.has(normalizeGuess(w)));
    if (available.length < params.count) {
      // Only ever happens if a very small custom-only pool is exhausted mid-game
      if (available.length === 0) {
        available = [...pool];
      }
    }

    const chosen: string[] = [];
    const mutable = [...available];
    const targetCount = Math.min(params.count, mutable.length);

    while (chosen.length < targetCount && mutable.length > 0) {
      const idx = randomInt(mutable.length);
      const [word] = mutable.splice(idx, 1);
      if (word) {
        chosen.push(word);
      }
    }

    return chosen;
  }
}
