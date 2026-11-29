export const formatConnectFourEvaluation = (score: number, ply: number): string => {
  if (score === 0) return "Draw";
  // The solver subtracts the winner's final disc count from 22.
  const winnerDiscs = score > 0 ? Math.floor(ply / 2) : Math.ceil(ply / 2);
  const distance = 22 - Math.abs(score) - winnerDiscs;
  return score > 0 ? `Mate in ${distance}` : `Mated in ${distance}`;
};
