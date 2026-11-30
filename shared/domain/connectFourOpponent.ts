export const connectFourStyles = {
  focused: { label: "Focused", ranks: [80, 15, 5] },
  balanced: { label: "Balanced", ranks: [55, 30, 15] },
  varied: { label: "Varied", ranks: [40, 30, 30] },
} as const;

export type ConnectFourStyle = keyof typeof connectFourStyles;

export const connectFourStrengths = [
  // Best, alternative, mistake, blunder.
  [15, 25, 30, 30],
  [22, 28, 29, 21],
  [31, 29, 26, 14],
  [41, 29, 21, 9],
  [52, 27, 16, 5],
  [63, 24, 10, 3],
  [73, 20, 6, 1],
  [83, 14, 3, 0],
  [93, 6, 1, 0],
  [100, 0, 0, 0],
] as const;

export const connectFourMoveQuality = ["Best", "Alternative", "Mistake", "Blunder"] as const;

const moveQuality = (score: number, best: number): number => {
  if (score === best) return 0;
  if (score < 0 && best >= 0) return 3; // Give the opponent a forced win.
  if (Math.sign(score) === Math.sign(best) && best - score === 1) return 1;
  if (score < 0 && best - score >= 5) return 3; // Lose much sooner in an already lost position.
  return 2;
};

export const connectFourMoveDistribution = (
  scores: readonly (number | null)[],
  level: number,
  style: ConnectFourStyle,
): { file: number; probability: number }[] => {
  const legal = scores.flatMap((score, file) => (score === null ? [] : [{ file, score }]));
  if (!legal.length) return [];

  const best = Math.max(...legal.map(({ score }) => score));
  const pools = Array.from(
    { length: connectFourMoveQuality.length },
    () => new Map<number, number[]>(),
  );
  for (const { file, score } of legal) {
    const pool = pools[moveQuality(score, best)]!;
    const ties = pool.get(score);
    if (ties) ties.push(file);
    else pool.set(score, [file]);
  }

  const weights = connectFourStrengths[level - 1] ?? connectFourStrengths[4];
  const ranks = connectFourStyles[style].ranks;
  const masses = pools.map(() => 0);
  let safest = 0;
  for (const [quality, pool] of pools.entries()) {
    if (pool.size) safest = quality;
    masses[safest]! += weights[quality]!;
  }

  return pools.flatMap((pool, quality) => {
    const mass = masses[quality]!;
    if (!mass) return [];
    const groups = [...pool.entries()].sort(([left], [right]) => right - left);
    // A missing rank falls back to the previous rank. The third rank shares its
    // allocation across any remaining scores, and every exact-score tie is uniform.
    return groups.flatMap(([, files], index) => {
      const weight =
        index === 0 && groups.length === 1
          ? 100
          : index === 0
            ? ranks[0]
            : index === 1
              ? ranks[1] + (groups.length === 2 ? ranks[2] : 0)
              : ranks[2] / (groups.length - 2);
      return files.map((file) => ({ file, probability: (mass * weight) / 10_000 / files.length }));
    });
  });
};

export const pickConnectFourMove = (
  scores: readonly (number | null)[],
  level: number,
  style: ConnectFourStyle,
  random: () => number = Math.random,
): number | undefined => {
  const moves = connectFourMoveDistribution(scores, level, style);
  let roll = random();
  for (const { file, probability } of moves) {
    roll -= probability;
    if (roll < 0) return file;
  }
  return moves.at(-1)?.file;
};
