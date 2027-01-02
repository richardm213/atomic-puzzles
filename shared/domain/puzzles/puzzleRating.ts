import { z } from "zod";

export const PUZZLE_LEVEL_RATINGS = [1500, 1800, 2100, 2400, 2700, 2765] as const;

export type PuzzleLevel = 1 | 2 | 3 | 4 | 5 | 6;
export type PuzzleRatingSource = "system" | "ai" | "human";

export const isPuzzleLevel = (value: unknown): value is PuzzleLevel =>
  Number.isInteger(value) && Number(value) >= 1 && Number(value) <= PUZZLE_LEVEL_RATINGS.length;

export const normalizePuzzleLevel = (value: unknown): PuzzleLevel => {
  const parsed = Number(value);
  return isPuzzleLevel(parsed) ? parsed : 3;
};

export const normalizePuzzleRatingSource = (value: unknown): PuzzleRatingSource => {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  if (normalized === "human" || normalized === "ai") return normalized;
  return "system";
};

export const puzzleLevelLabel = (level: PuzzleLevel): `V${PuzzleLevel}` => `V${level}`;

export const puzzleRatingForLevel = (level: PuzzleLevel): number =>
  PUZZLE_LEVEL_RATINGS[level - 1] ?? PUZZLE_LEVEL_RATINGS[2];

export const puzzleRatingEventResponseSchema = z.object({
  username: z.string(),
  puzzleId: z.string(),
  attemptedAt: z.string(),
  puzzleCorrect: z.boolean(),
  userRatingBefore: z.number(),
  userRatingAfter: z.number(),
  userRatingDeviationBefore: z.number(),
  userRatingDeviationAfter: z.number(),
  puzzleRatingBefore: z.number(),
  puzzleRatingAfter: z.number(),
});
