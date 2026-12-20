import { Castles, Position } from "chessops/chess";
import { makeFen, parseFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import type { Setup } from "chessops/setup";
import { Atomic } from "chessops/variant";

import {
  type BoardRules,
  createAtomicPosition,
  createBoardPosition,
  formatSolutionMove,
  moveFromUci,
  type UciSolutionLine,
} from "../../lib/chess/pgn";
import { appendBoardMove, type BoardHistory, createBoardHistory } from "./boardHistory";

export type TrainingState = {
  candidates: UciSolutionLine[];
  progress: number;
  solved: boolean;
};

export type TrainingMoveEvaluation = "accepted" | "retry" | "wrong";

export type TrainingMoveResult = TrainingState & {
  evaluation: TrainingMoveEvaluation;
  acceptedState: TrainingState | null;
};

export const hasAcceptedMoveAt = (lines: UciSolutionLine[], progress: number): boolean =>
  lines.some((line) => {
    const entry = line[progress];
    return entry !== undefined && !entry.retry;
  });

export const isSolutionCompleteAt = (lines: UciSolutionLine[], progress: number): boolean =>
  lines.some((line) => line.length === progress) && !hasAcceptedMoveAt(lines, progress);

const createKinglessIntro = (setup: Setup): Atomic => {
  const position = Atomic.default();
  position.board = setup.board.clone();
  position.turn = setup.turn;
  position.halfmoves = setup.halfmoves;
  position.fullmoves = setup.fullmoves;
  position.castles = Castles.empty();
  position.epSquare = setup.epSquare;
  // Keep Atomic captures while allowing pieces to move on an illustrated board without kings.
  position.variantOutcome = () => undefined;
  position.dests = Position.prototype.dests.bind(position);
  position.clone = () => createKinglessIntro(position.toSetup());
  return position;
};

export const tryCreateAtomicPosition = (
  fen: string,
  allowKinglessIntro = false,
): { position: Atomic | null; error: string } => {
  try {
    return {
      position: createAtomicPosition(fen),
      error: "",
    };
  } catch (error) {
    if (allowKinglessIntro) {
      const parsed = parseFen(fen);
      if (
        parsed.isOk &&
        parsed.value.board.king.isEmpty() &&
        parsed.value.board.occupied.nonEmpty()
      ) {
        return { position: createKinglessIntro(parsed.value), error: "" };
      }
    }
    return {
      position: null,
      error: getErrorMessage(error, "Invalid position"),
    };
  }
};

export const tryCreateBoardPosition = (
  fen: string,
  rules: BoardRules,
  allowKinglessIntro = false,
): { position: Position | null; error: string } => {
  if (rules === "atomic") return tryCreateAtomicPosition(fen, allowKinglessIntro);
  try {
    return { position: createBoardPosition(fen, rules), error: "" };
  } catch (error) {
    return { position: null, error: getErrorMessage(error, "Invalid position") };
  }
};

export const recomputeTrainingState = ({
  isTrainingEnabled,
  isAnalysisMode,
  playedMoveKeys,
  solutionLines,
}: {
  isTrainingEnabled: boolean;
  isAnalysisMode: boolean;
  playedMoveKeys: string[];
  solutionLines: UciSolutionLine[];
}): TrainingState => {
  if (!isTrainingEnabled || isAnalysisMode) {
    return {
      candidates: [],
      progress: 0,
      solved: false,
    };
  }

  let candidates = solutionLines;
  let progress = 0;
  let solved = false;

  for (const moveKey of playedMoveKeys) {
    if (solved) break;

    const matching = candidates.filter((line) => line[progress]?.key === moveKey);
    if (matching.length === 0) break;

    candidates = matching;
    progress += 1;
    solved = isSolutionCompleteAt(candidates, progress);
  }

  return { candidates, progress, solved };
};

export const evaluateTrainingMove = ({
  solutionLines,
  playedMoveKeys,
  moveKey,
}: {
  solutionLines: UciSolutionLine[];
  playedMoveKeys: string[];
  moveKey: string;
}): TrainingMoveResult => {
  const state = recomputeTrainingState({
    isTrainingEnabled: true,
    isAnalysisMode: false,
    playedMoveKeys,
    solutionLines,
  });
  const matchingMoves = state.candidates
    .map((line) => line[state.progress])
    .flatMap((entry) => (entry?.key === moveKey ? [entry] : []));

  if (matchingMoves.some((entry) => !entry.retry)) {
    const acceptedCandidates = state.candidates.filter(
      (line) => line[state.progress]?.key === moveKey,
    );
    const acceptedProgress = state.progress + 1;
    return {
      ...state,
      evaluation: "accepted",
      acceptedState: {
        candidates: acceptedCandidates,
        progress: acceptedProgress,
        solved: isSolutionCompleteAt(acceptedCandidates, acceptedProgress),
      },
    };
  }
  if (matchingMoves.length > 0) {
    return { ...state, evaluation: "retry", acceptedState: null };
  }
  return { ...state, evaluation: "wrong", acceptedState: null };
};

export const buildSolutionHistory = (
  initialFen: string,
  line: UciSolutionLine,
  rules: BoardRules = "atomic",
): BoardHistory | null => {
  const { position } = tryCreateBoardPosition(initialFen, rules);
  if (!position) return null;

  const history = createBoardHistory(initialFen);

  for (const entry of line) {
    const uci = entry.uci;
    const move = moveFromUci(position, uci);
    if (!move) return null;

    const san = formatSolutionMove(makeSan(position, move), entry.annotation);
    position.play(move);
    appendBoardMove(history, {
      fen: makeFen(position.toSetup()),
      lastMove: [uci.slice(0, 2) as Key, uci.slice(2, 4) as Key],
      uci,
      key: entry.key,
      san,
    });
  }

  return history;
};
import type { Key } from "@lichess-org/chessground/types";

import { getErrorMessage } from "../../utils/errors";
