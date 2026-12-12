import { useCallback } from "react";

import { buildBoardLoadNavigation, pgnLineIndexForPrefix } from "../lib/analysis/boardLoading";
import { boardLineAnnotationNavigation } from "../lib/analysis/boardState";
import {
  formatSolutionMove,
  prunePgnLinesFromMove,
  sameSolutionMove,
  serializeSanLinesToPgn,
  splitSolutionMove,
} from "../lib/chess/pgn";
import { synchronizeTranspositions } from "../lib/chess/transpositions";
import type { BoardLineRef, SolutionNavigation } from "../types/chessboard";

const editedLineNavigation = (
  fen: string,
  lines: string[][],
  retainedMoves: string[],
): SolutionNavigation => {
  const pgn = serializeSanLinesToPgn(fen, lines);
  return buildBoardLoadNavigation({
    fen,
    pgn,
    line: pgnLineIndexForPrefix(fen, pgn, retainedMoves),
    ply: retainedMoves.length,
  });
};

export const useBoardMoveEditing = ({
  fen,
  lines,
  lineTargets,
  onNavigate,
  disabled = false,
}: {
  fen: string;
  lines: string[][];
  lineTargets: BoardLineRef[];
  onNavigate: (navigation: SolutionNavigation) => void;
  disabled?: boolean;
}) => {
  const onAnnotate = useCallback(
    (lineIndex: number | undefined, moveIndex: number, annotation: string) => {
      const target =
        lineIndex === undefined ? { source: "history" as const } : lineTargets[lineIndex];
      if (!target) return;
      if (target.source === "solution" && lineIndex !== undefined) {
        const next = lines.map((line, index) =>
          index === lineIndex
            ? line.map((move, ply) =>
                ply === moveIndex
                  ? formatSolutionMove(splitSolutionMove(move).san, annotation)
                  : move,
              )
            : line,
        );
        onNavigate(editedLineNavigation(fen, next, next[lineIndex]?.slice(0, moveIndex + 1) ?? []));
        return;
      }
      const navigation = boardLineAnnotationNavigation(target, moveIndex + 1, annotation);
      if (navigation) onNavigate(navigation);
    },
    [fen, lines, lineTargets, onNavigate],
  );
  const onDelete = useCallback(
    (lineIndex: number, moveIndex: number) => {
      const pruned = prunePgnLinesFromMove(lines, lineIndex, moveIndex, sameSolutionMove);
      if (!pruned.changed) return;
      const retainedMoves = pruned.lines[pruned.lineIndex]?.slice(0, pruned.ply) ?? [];
      const next = synchronizeTranspositions(fen, pruned.lines, lines);
      onNavigate(editedLineNavigation(fen, next, retainedMoves));
    },
    [fen, lines, onNavigate],
  );
  return {
    onAnnotate: disabled ? undefined : onAnnotate,
    onDelete: disabled ? undefined : onDelete,
  };
};
