import {
  type BoardAnalysisSnapshot,
  type BoardLineRef,
  boardPly,
  type ChessboardState,
  type SolutionNavigation,
} from "../../types/chessboard";
import { sameSolutionMove, serializeSanLinesToPgn } from "../chess/pgn";
import { buildBoardLoadNavigation, pgnLineIndexForPrefix } from "./boardLoading";

export type DisplayedBoardLine = {
  moves: string[];
  target: BoardLineRef;
};

export const snapshotBoardAnalysis = (
  fen: string,
  board: ChessboardState,
): BoardAnalysisSnapshot => {
  const { line, position } = board.view;
  const customPgn = serializeSanLinesToPgn(fen, board.customLines);
  return {
    fen,
    view: {
      line:
        line.source === "custom"
          ? {
              ...line,
              index: pgnLineIndexForPrefix(fen, customPgn, board.customLines?.[line.index] ?? []),
            }
          : line,
      position,
    },
    customPgn,
    historyPgn:
      line.source === "history" && board.lineMoves?.length
        ? serializeSanLinesToPgn(fen, [board.lineMoves])
        : "",
  };
};

type BoardLineStateOptions = {
  activeSolutionLineIndex?: number;
};

const sameLine = (left: string[], right: string[]): boolean =>
  left.length === right.length && left.every((move, index) => sameSolutionMove(move, right[index]));

const startsWithLine = (line: string[], prefix: string[]): boolean =>
  prefix.length <= line.length &&
  prefix.every((move, index) => sameSolutionMove(move, line[index]));

export const boardLineNavigation = (target: BoardLineRef, ply: number): SolutionNavigation => {
  if (target.source === "solution") return { type: "solution", line: target.index, ply };
  if (target.source === "custom") return { type: "custom", line: target.index, ply };
  return { type: "history", ply };
};

export const boardVariationNavigation = (
  targets: BoardLineRef[],
  lineIndex: number,
  moveIndex: number,
): SolutionNavigation | null => {
  const target = targets[lineIndex];
  return target ? boardLineNavigation(target, moveIndex + 1) : null;
};

export const boardLineAnnotationNavigation = (
  target: BoardLineRef,
  ply: number,
  annotation: string,
): SolutionNavigation | null => {
  if (target.source === "solution") return null;
  return {
    type: "annotate",
    source: target.source,
    ...(target.source === "custom" ? { line: target.index } : {}),
    ply,
    annotation,
  };
};

export const getBoardLineState = (
  boardState: ChessboardState | null,
  { activeSolutionLineIndex }: BoardLineStateOptions = {},
) => {
  const moveList = boardState?.lineMoves ?? [];
  const currentPly = Math.max(0, Math.min(boardPly(boardState), moveList.length));
  const solutionLines = boardState?.solutionLines ?? [];
  const customLines = boardState?.customLines ?? [];
  const displayedLines: DisplayedBoardLine[] = [];
  const solutionDisplayIndexes: number[] = [];
  const customDisplayIndexes: number[] = [];

  const addLine = (moves: string[], target: BoardLineRef): number => {
    const existingIndex = displayedLines.findIndex((line) => sameLine(line.moves, moves));
    if (existingIndex >= 0) return existingIndex;
    displayedLines.push({ moves, target });
    return displayedLines.length - 1;
  };

  solutionLines.forEach((moves, index) => {
    solutionDisplayIndexes[index] = addLine(moves, { source: "solution", index });
  });
  customLines.forEach((moves, index) => {
    customDisplayIndexes[index] = addLine(moves, { source: "custom", index });
  });

  const matchingHistoryIndex = displayedLines.findIndex((line) =>
    startsWithLine(line.moves, moveList),
  );
  const historyDisplayIndex = moveList.length
    ? matchingHistoryIndex >= 0
      ? matchingHistoryIndex
      : addLine(moveList, { source: "history" })
    : displayedLines.length
      ? 0
      : -1;
  const activeLine =
    activeSolutionLineIndex === undefined
      ? (boardState?.view.line ?? { source: "history" })
      : ({ source: "solution", index: activeSolutionLineIndex } satisfies BoardLineRef);
  const activeLineIndex = (() => {
    if (activeLine.source === "solution") {
      return solutionDisplayIndexes[activeLine.index] ?? historyDisplayIndex;
    }
    if (activeLine.source === "custom") {
      return customDisplayIndexes[activeLine.index] ?? historyDisplayIndex;
    }
    return historyDisplayIndex;
  })();

  return {
    activeLine,
    activeLineIndex: Math.max(0, activeLineIndex),
    currentMoves: moveList.slice(0, currentPly),
    currentPly,
    beforeIntro: boardState?.view.position === "beforeIntro",
    customLines,
    displayedLines,
    lineTargets: displayedLines.map((line) => line.target),
    lines: displayedLines.map((line) => line.moves),
    moveList,
    solutionLines,
  } as const;
};

export const getBoardMoveState = (boardState: ChessboardState | null, fallbackFen: string) => {
  const lineState = getBoardLineState(boardState);

  return {
    ...lineState,
    currentFen: boardState?.fen || fallbackFen,
    terminalOutcome: boardState?.winner ?? (boardState?.status === "Draw" ? "draw" : null),
    canStepBack:
      boardState?.playback?.previous ?? (!lineState.beforeIntro && lineState.currentPly > 0),
    canStepForward:
      boardState?.playback?.next ??
      (lineState.beforeIntro || lineState.currentPly < lineState.moveList.length),
  } as const;
};

// Browse an existing line without reloading it; new paths extend the session's PGN.
export const boardPrefixNavigation = (
  boardState: ChessboardState | null,
  fen: string,
  prefix: string[],
): SolutionNavigation => {
  const { displayedLines, activeLineIndex, lines } = getBoardLineState(boardState);
  const active = displayedLines[activeLineIndex];
  const existing =
    active && startsWithLine(active.moves, prefix)
      ? active
      : displayedLines.find((line) => startsWithLine(line.moves, prefix));
  if (existing) return boardLineNavigation(existing.target, prefix.length);

  const pgn = serializeSanLinesToPgn(fen, [...lines, prefix]);
  return buildBoardLoadNavigation({
    fen,
    pgn,
    line: pgnLineIndexForPrefix(fen, pgn, prefix),
    ply: prefix.length,
  });
};
