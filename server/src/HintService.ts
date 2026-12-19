import { randomInt } from 'node:crypto';
import { GAME_CONFIG } from '@terivobatein/shared';

function isLiteralSeparator(ch: string): boolean {
  return ch === ' ' || ch === '-' || ch === '_';
}

export function getRevealableIndices(word: string): number[] {
  const indices: number[] = [];
  for (let i = 0; i < word.length; i += 1) {
    if (!isLiteralSeparator(word[i]!)) {
      indices.push(i);
    }
  }
  return indices;
}

export function getMaxHintsForWord(word: string, hintLimit: number): number {
  const revealableCount = getRevealableIndices(word).length;
  if (hintLimit <= 0 || revealableCount < GAME_CONFIG.MIN_WORD_LENGTH_FOR_HINTS) {
    return 0;
  }
  // Always keep blanks remaining (at most floor((letters - 1) / 2) reveals)
  const capByLength = Math.floor((revealableCount - 1) / 2);
  return Math.max(0, Math.min(hintLimit, capByLength));
}

/**
 * Returns elapsed seconds into the drawing phase at which each hint should reveal.
 */
export function computeHintRevealElapsedSec(
  word: string,
  totalDrawTimeSec: number,
  hintLimit: number,
): number[] {
  const count = getMaxHintsForWord(word, hintLimit);
  if (count <= 0 || totalDrawTimeSec <= 0) return [];

  const times: number[] = [];
  for (let i = 1; i <= count; i += 1) {
    times.push((totalDrawTimeSec * i) / (count + 1));
  }
  return times;
}

export function formatWordHint(word: string, revealedIndices: ReadonlySet<number>): string {
  let out = '';
  for (let i = 0; i < word.length; i += 1) {
    const ch = word[i]!;
    if (isLiteralSeparator(ch)) {
      out += ch;
    } else if (revealedIndices.has(i)) {
      out += ch;
    } else {
      out += '_';
    }
  }
  return out;
}

export function pickRandomUnrevealedIndex(
  word: string,
  revealedIndices: ReadonlySet<number>,
): number | null {
  const candidates = getRevealableIndices(word).filter((idx) => !revealedIndices.has(idx));
  if (candidates.length === 0) return null;
  return candidates[randomInt(candidates.length)]!;
}
