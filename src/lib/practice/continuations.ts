import { makeFen } from "chessops/fen";
import { makeUci } from "chessops/util";

import {
  type BoardRules,
  canonicalAtomicMoveUci,
  createBoardPosition,
  legalMoveUcis,
  parseBoardMove,
  splitSolutionMove,
} from "../chess/pgn";

const positionKey = (fen: string) => fen.split(/\s+/).slice(0, 4).join(" ");

// Read every PGN branch, including transpositions and moves entered manually.
export const practiceUnplayedMoves = (
  rootFen: string,
  lines: readonly string[][],
  fen: string,
  rules: BoardRules = "atomic",
) => {
  const root = createBoardPosition(rootFen, rules);
  const target = createBoardPosition(fen, rules);
  const key = positionKey(makeFen(target.toSetup()));
  const played = new Set<string>();
  for (const line of lines) {
    const position = root.clone();
    for (const san of line) {
      const move = parseBoardMove(position, splitSolutionMove(san).san);
      if (!move) break;
      if (positionKey(makeFen(position.toSetup())) === key) {
        played.add(canonicalAtomicMoveUci(position, makeUci(move)) ?? makeUci(move));
      }
      position.play(move);
    }
  }
  return {
    played,
    remaining: legalMoveUcis(target).filter((uci) => !played.has(uci)),
  };
};

export const excludePracticeMoves = <T extends { uci: string }>(
  fen: string,
  moves: readonly T[],
  excluded?: ReadonlySet<string>,
  rules: BoardRules = "atomic",
): T[] => {
  if (!excluded?.size) return [...moves];
  const position = createBoardPosition(fen, rules);
  return moves.filter(
    (move) => !excluded.has(canonicalAtomicMoveUci(position, move.uci) ?? move.uci),
  );
};
