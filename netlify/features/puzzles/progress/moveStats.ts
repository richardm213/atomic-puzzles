import { makeFen } from "chessops/fen";
import { makeSan } from "chessops/san";

import {
  createAtomicPosition,
  moveFromUci,
  parsePgnUciLines,
} from "../../../../shared/domain/chess/pgn";
import { PUZZLE_ADMIN_USERNAME } from "../../../../shared/domain/puzzles/puzzleAdmin";
import type { createServerSupabase } from "../../../platform/environment";
import { HttpError } from "../../../platform/errors";

type Attempt = { username: string; pgn: string };

export const countPuzzleMoves = (fen: string, attempts: Attempt[]) => {
  const positions = new Map<string, Map<string, Set<string>>>();
  const initial = createAtomicPosition(fen);
  for (const { username, pgn } of attempts) {
    const lines = parsePgnUciLines(fen, pgn);
    if (!lines) continue;
    for (const line of lines) {
      const board = initial.clone();
      for (const { uci } of line) {
        const move = moveFromUci(board, uci);
        if (!move) break;
        if (board.turn === initial.turn) {
          const key = makeFen(board.toSetup(), { epd: true });
          const moves = positions.get(key) ?? new Map<string, Set<string>>();
          const san = makeSan(board, move);
          const players = moves.get(san) ?? new Set<string>();
          players.add(username);
          moves.set(san, players);
          positions.set(key, moves);
        }
        board.play(move);
      }
    }
  }
  return Object.fromEntries(
    Array.from(positions, ([key, moves]) => [
      key,
      Array.from(moves, ([move, players]) => ({ move, count: players.size })).sort(
        (a, b) => b.count - a.count || a.move.localeCompare(b.move),
      ),
    ]),
  );
};

export const loadPuzzleMoveStats = async (
  db: ReturnType<typeof createServerSupabase>,
  username: string,
  puzzleId: string,
) => {
  const [puzzle, grading] = await Promise.all([
    db.from("puzzles").select("fen").eq("id", puzzleId).is("deleted_at", null).maybeSingle(),
    db.rpc("get_puzzle_grading_state", { p_username: username, p_puzzle_id: puzzleId }),
  ]);
  if (puzzle.error || grading.error) throw new Error("Unable to verify access to move statistics.");
  if (!puzzle.data) throw new HttpError(404, "Puzzle not found.");
  if (
    username !== PUZZLE_ADMIN_USERNAME &&
    !grading.data?.hasAttempted &&
    grading.data?.graded !== false
  ) {
    throw new HttpError(403, "Attempt this puzzle before viewing move statistics.");
  }
  const attempts: Attempt[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db
      .from("puzzle_attempt_move_logs")
      .select("username,pgn")
      .eq("puzzle_id", puzzleId)
      .in("outcome", ["correct", "incorrect"])
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error("Unable to load puzzle attempts.");
    attempts.push(...data);
    if (data.length < pageSize) break;
  }
  return countPuzzleMoves(puzzle.data.fen, attempts);
};
