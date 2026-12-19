import { GAME_CONFIG } from '@terivobatein/shared';

export function calculateGuesserPoints(
  timeRemainingSec: number,
  totalDrawTimeSec: number,
): number {
  if (totalDrawTimeSec <= 0) return GAME_CONFIG.GUESS_MIN_POINTS;
  const fraction = Math.min(1, Math.max(0, timeRemainingSec / totalDrawTimeSec));
  const span = GAME_CONFIG.GUESS_MAX_POINTS - GAME_CONFIG.GUESS_MIN_POINTS;
  return Math.round(GAME_CONFIG.GUESS_MIN_POINTS + span * fraction);
}

export function calculateDrawerPoints(guesserPoints: readonly number[]): number {
  if (guesserPoints.length === 0) return 0;
  let total = 0;
  for (const pts of guesserPoints) {
    total += pts;
  }
  return Math.round(total / guesserPoints.length);
}

/**
 * Computes standard competition ranks (ties share rank: 1, 1, 3).
 */
export function computeRankMap(
  entries: readonly { id: string; score: number }[],
): Map<string, number> {
  const sorted = [...entries].sort((a, b) => b.score - a.score);
  const ranks = new Map<string, number>();

  let prevScore: number | null = null;
  let currentRank = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    const entry = sorted[i]!;
    if (prevScore === null || entry.score < prevScore) {
      currentRank = i + 1;
      prevScore = entry.score;
    }
    ranks.set(entry.id, currentRank);
  }

  return ranks;
}
