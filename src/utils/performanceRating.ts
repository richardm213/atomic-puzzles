export const performanceFromScore = (
  averageOpponentRating: number | null,
  score: number,
  games: number,
): number | null => {
  if (!averageOpponentRating || games <= 0) return null;

  const scoreRate = Math.min(0.99, Math.max(0.01, score / games));
  const ratingDiff = -400 * Math.log10(1 / scoreRate - 1);
  return Math.round(averageOpponentRating + ratingDiff);
};
