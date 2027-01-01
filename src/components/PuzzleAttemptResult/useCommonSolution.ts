import { useQuery } from "@tanstack/react-query";

import { getSupabaseClient } from "../../lib/supabase/client";
import { fetchAllSupabaseRows } from "../../lib/supabase/rows";
import type { PuzzleProgressWithUsernameRow } from "../../lib/supabase/types";

type Solve = Pick<PuzzleProgressWithUsernameRow, "puzzle_correct" | "solved_move" | "correct_move">;

const recordedMove = (row: Solve) =>
  row.solved_move?.trim() || (row.puzzle_correct ? row.correct_move?.trim() : null);

const mostCommonMove = (rows: Solve[]) => {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const move = recordedMove(row);
    if (move) counts.set(move, (counts.get(move) ?? 0) + 1);
  }
  let best: string | undefined;
  let highest = 0;
  for (const [move, count] of counts) {
    if (count > highest) {
      best = move;
      highest = count;
    }
  }
  return best;
};

export const useCommonSolution = (rows: PuzzleProgressWithUsernameRow[], limit: number) => {
  const puzzleId = rows.find(
    (row) => row.puzzle_correct && (row.attempt_color ?? "green") === "green" && !recordedMove(row),
  )?.puzzle_id;
  const allSolves = useQuery({
    queryKey: ["common-puzzle-solution", puzzleId],
    enabled: Boolean(puzzleId) && rows.length >= limit,
    staleTime: 30_000,
    queryFn: async () => {
      if (!puzzleId) return null;
      const solves = await fetchAllSupabaseRows("puzzle_progress", () =>
        getSupabaseClient()
          .from("puzzle_progress")
          .select("puzzle_correct,correct_move,solved_move")
          .eq("puzzle_id", puzzleId)
          .eq("has_solved", true)
          .order("first_attempt_at", { ascending: false })
          .order("username"),
      );
      return mostCommonMove(solves) ?? null;
    },
  });
  if (!puzzleId) return undefined;
  return rows.length < limit ? mostCommonMove(rows) : allSolves.data;
};
