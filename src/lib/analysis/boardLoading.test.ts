import { describe, expect, it } from "vitest";

import { buildBoardLoadNavigation, gamePlyFromHash, puzzlePrefillPgn } from "./boardLoading";
import { fenAfterAtomicMove, parseSolutionUciLines } from "../chess/pgn";
import { openingBoardDocument } from "./openingBoard";

const STARTING_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("analysis board loading", () => {
  it("normalizes archived moves and PGN handoffs into the same navigation command", () => {
    expect(
      buildBoardLoadNavigation({
        fen: STARTING_FEN,
        moves: ["e2e4", "e7e5"],
        ply: 2,
      }),
    ).toMatchObject({
      type: "loadPgn",
      fen: STARTING_FEN,
      pgn: "1. e4 e5",
      ply: 2,
    });
    expect(
      buildBoardLoadNavigation({
        fen: STARTING_FEN,
        pgn: "1. Nf3 f6",
        line: 1,
        ply: 1,
      }),
    ).toEqual({
      type: "loadPgn",
      fen: STARTING_FEN,
      pgn: "1. Nf3 f6",
      line: 1,
      ply: 1,
    });
  });

  it("resets plain positions and resolves game hashes without board-specific state", () => {
    expect(buildBoardLoadNavigation({ fen: STARTING_FEN })).toEqual({
      type: "reset",
      fen: STARTING_FEN,
    });
    expect(gamePlyFromHash("", 20)).toBe(0);
    expect(gamePlyFromHash("#3", 20)).toBe(3);
    expect(gamePlyFromHash("#30", 20)).toBe(20);
    expect(gamePlyFromHash("#bad", 20)).toBeNull();
    expect(gamePlyFromHash("", 20, 6)).toBe(6);
    expect(gamePlyFromHash("", 4, 6)).toBe(4);
    expect(gamePlyFromHash("#0", 20, 6)).toBe(0);
    expect(gamePlyFromHash("#2", 20, 6)).toBe(2);
    expect(gamePlyFromHash("#ply-3", 20, 6)).toBeNull();
  });

  it("adds the catalog route to the PGN and selects it without dropping an annotated line", () => {
    const opening = {
      id: "2n",
      name: "Two Knights",
      fen: STARTING_FEN,
      moves: ["g1f3", "f7f6", "b1c3"],
      san: ["Nf3", "f6", "Nc3"],
      games: 1,
    };
    const document = openingBoardDocument(STARTING_FEN, [["e4 {keep this}", "e5"]], opening);
    expect(document?.pgn).toContain("{keep this}");
    expect(document?.ply).toBe(3);
    const lines = parseSolutionUciLines(STARTING_FEN, document?.pgn ?? "");
    expect(lines[document?.line ?? -1]?.map(({ uci }) => uci)).toEqual(opening.moves);
    expect(lines.some((line) => line.map(({ uci }) => uci).join(" ") === "e2e4 e7e5")).toBe(true);
    const afterNf3 = fenAfterAtomicMove(STARTING_FEN, "g1f3")!;
    expect(openingBoardDocument(afterNf3, [["d5"]], opening)?.pgn).toContain("Nf3 d5");
  });
});

describe("puzzle PGN prefill", () => {
  const options = {
    rootFen: STARTING_FEN,
    fen: STARTING_FEN,
    lineMoves: ["d4", "d5", "Nf3"],
    currentMoves: [] as string[],
    moveCount: 1,
  };

  it("prefers the original game and counts a move from each side", () => {
    expect(
      puzzlePrefillPgn({
        ...options,
        gameMoves: ["e2e4", "e7e5", "g1f3"],
      }),
    ).toBe("1. e4 e5");
  });

  it("uses entered PGN when game moves are absent and keeps a short continuation", () => {
    expect(
      puzzlePrefillPgn({
        ...options,
        gameMoves: [],
        fen: "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1",
        currentMoves: ["d4"],
        moveCount: 10,
      }),
    ).toBe("1... d5 2. Nf3");
  });

  it("does not copy unrelated game moves into a diverging position", () => {
    expect(
      puzzlePrefillPgn({
        ...options,
        gameMoves: ["e2e4", "e7e5"],
        currentMoves: ["d4"],
      }),
    ).toBe("");
  });
});
