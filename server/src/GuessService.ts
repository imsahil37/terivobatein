import { GAME_CONFIG } from '@terivobatein/shared';

export type GuessResult = 'correct' | 'close' | 'miss';

export function normalizeGuess(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);

  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j]! + 1;
      const ins = curr[j - 1]! + 1;
      const sub = prev[j - 1]! + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[n]!;
}

export function evaluateGuess(guessRaw: string, secretWord: string): GuessResult {
  const guess = normalizeGuess(guessRaw);
  const target = normalizeGuess(secretWord);
  if (!guess || !target) return 'miss';
  if (guess === target) return 'correct';

  const dist = levenshteinDistance(guess, target);
  if (dist <= GAME_CONFIG.CLOSE_GUESS_MAX_DISTANCE) {
    return 'close';
  }
  return 'miss';
}
