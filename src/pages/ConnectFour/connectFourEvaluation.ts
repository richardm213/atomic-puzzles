import { formatMateScore } from "../../utils/formatters";

export const formatConnectFourEvaluation = (score: number, ply: number): string => {
  if (score === 0) return "Draw";
  // The solver subtracts the winner's final disc count from 22.
  const winnerDiscs = score > 0 ? Math.floor(ply / 2) : Math.ceil(ply / 2);
  const distance = 22 - Math.abs(score) - winnerDiscs;
  const redWins = score > 0 === (ply % 2 === 0);
  return formatMateScore(redWins ? distance : -distance);
};
