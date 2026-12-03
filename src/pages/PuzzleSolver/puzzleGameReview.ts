import {
  matchPuzzleGameHistory,
  type PuzzleLeadIn,
} from "../../../shared/domain/puzzles/gameHistory";
import { pgnLineIndexForPrefix } from "../../lib/analysis/boardLoading";
import { snapshotBoardAnalysis } from "../../lib/analysis/boardState";
import {
  convertUciLineToSan,
  parsePgnUciLines,
  sameSolutionMove,
  serializeSanLinesToPgn,
} from "../../lib/chess/pgn";
import { boardPly, type BoardView, type ChessboardState } from "../../types/chessboard";

export const buildPuzzleGameReview = (fen: string, solution: string, leadIn: PuzzleLeadIn) => {
  const history = matchPuzzleGameHistory(fen, leadIn.moves, leadIn.beforeFen, true);
  const lines = parsePgnUciLines(fen, solution);
  if (!history?.leadIn || !lines) return null;

  const { beforeFen, moves } = history.leadIn;
  const puzzleLines = lines.map((line) => [...moves, ...convertUciLineToSan(fen, line)]);
  return {
    fen: beforeFen,
    pgn: serializeSanLinesToPgn(beforeFen, puzzleLines.length ? puzzleLines : [moves]),
    moves,
  };
};

type Review = NonNullable<ReturnType<typeof buildPuzzleGameReview>>;
type MoveDocument = { fen: string; pgn: string };

const reviewSnapshot = (
  board: ChessboardState,
  target: MoveDocument,
  position: BoardView["position"],
  selectedMoves: string[] | null,
  customLines: string[][],
) => {
  const customIndex =
    selectedMoves && board.view.line.source === "custom" && selectedMoves.length
      ? customLines.findIndex(
          (line) =>
            line.length === selectedMoves.length &&
            line.every((move, index) => move === selectedMoves[index]),
        )
      : -1;
  const line: BoardView["line"] =
    selectedMoves && board.view.line.source === "solution"
      ? { source: "solution", index: pgnLineIndexForPrefix(target.fen, target.pgn, selectedMoves) }
      : customIndex >= 0
        ? { source: "custom", index: customIndex }
        : { source: "history" };
  return snapshotBoardAnalysis(target.fen, {
    ...board,
    customLines,
    lineMoves: selectedMoves ?? [],
    view: { line, position },
  });
};

export const enterGameReview = (
  board: ChessboardState,
  review: Review,
  gameOnlyLines: string[][],
) => {
  const withLeadIn = (line: string[]) => [...review.moves, ...line];
  const position =
    review.moves.length + (board.view.position === "beforeIntro" ? -1 : boardPly(board));
  return reviewSnapshot(board, review, position, withLeadIn(board.lineMoves ?? []), [
    ...(board.customLines ?? []).map(withLeadIn),
    ...gameOnlyLines,
  ]);
};

export const leaveGameReview = (
  board: ChessboardState,
  review: Review,
  puzzle: MoveDocument & { hasIntro: boolean },
) => {
  const start = review.moves.length;
  const matchesLeadIn = (line: string[], through = start) =>
    through <= line.length &&
    review.moves.slice(0, through).every((move, index) => sameSolutionMove(move, line[index]));
  const customLines: string[][] = [];
  const gameOnlyLines: string[][] = [];
  for (const line of board.customLines ?? []) {
    if (line.length > start && matchesLeadIn(line)) customLines.push(line.slice(start));
    else gameOnlyLines.push(line);
  }

  const line = board.lineMoves ?? [];
  const ply = boardPly(board);
  const selectedMoves = matchesLeadIn(line) ? line.slice(start) : null;
  const position =
    puzzle.hasIntro && ply < start && matchesLeadIn(line, start - 1)
      ? "beforeIntro"
      : selectedMoves
        ? Math.max(0, ply - start)
        : 0;
  return {
    snapshot: reviewSnapshot(board, puzzle, position, selectedMoves, customLines),
    gameOnlyLines,
  };
};
