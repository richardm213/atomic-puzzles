import { INITIAL_FEN } from "chessops/fen";
import { expect, it } from "vitest";

import { practiceUnplayedMoves } from "./continuations";

it("excludes continuations from transposed PGN branches", () => {
  const fen = "rnbqkb1r/ppp1pppp/5n2/3p4/3P4/5N2/PPP1PPPP/RNBQKB1R w KQkq - 2 3";
  const choices = practiceUnplayedMoves(
    INITIAL_FEN,
    [
      ["Nf3", "d5", "d4", "Nf6", "c4"],
      ["d4", "Nf6", "Nf3", "d5", "e3"],
    ],
    fen,
  );
  expect(choices.played).toEqual(new Set(["c2c4", "e2e3"]));
  expect(choices.remaining).not.toContain("c2c4");
  expect(choices.remaining).not.toContain("e2e3");
  expect(choices.remaining).toContain("b1c3");
});
