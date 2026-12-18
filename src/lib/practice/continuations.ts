import { makeFen } from "chessops/fen";
import { makeUci } from "chessops/util";

import {
  atomicLegalMoveUcis,
  canonicalAtomicMoveUci,
  createAtomicPosition,
  parseAtomicMove,
  splitSolutionMove,
} from "../chess/pgn";

const positionKey = (fen: string) => fen.split(/\s+/).slice(0, 4).join(" ");

// Read every PGN branch, including transpositions and moves entered manually.
export const practiceUnplayedMoves = (rootFen: string, lines: readonly string[][], fen: string) => {
  const root = createAtomicPosition(rootFen);
  const target = createAtomicPosition(fen);
  const key = positionKey(makeFen(target.toSetup()));
  const played = new Set<string>();
  for (const line of lines) {
    const position = root.clone();
    for (const san of line) {
      const move = parseAtomicMove(position, splitSolutionMove(san).san);
      if (!move) break;
      if (positionKey(makeFen(position.toSetup())) === key) {
        played.add(canonicalAtomicMoveUci(position, makeUci(move)) ?? makeUci(move));
      }
      position.play(move);
    }
  }
  return {
    played,
    remaining: atomicLegalMoveUcis(target).filter((uci) => !played.has(uci)),
  };
};

export const excludePracticeMoves = <T extends { uci: string }>(
  fen: string,
  moves: readonly T[],
  excluded?: ReadonlySet<string>,
): T[] => {
  if (!excluded?.size) return [...moves];
  const position = createAtomicPosition(fen);
  return moves.filter(
    (move) => !excluded.has(canonicalAtomicMoveUci(position, move.uci) ?? move.uci),
  );
};
