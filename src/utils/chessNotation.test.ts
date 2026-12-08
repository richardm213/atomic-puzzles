import { describe, expect, it } from "vitest";

import {
  numberedSanLineFromUci,
  sanFromUci,
  sanLineFromUci,
  threatFenFromFen,
} from "./chessNotation";

const STARTING_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

describe("chess notation", () => {
  it("converts a sequential atomic UCI principal variation to SAN", () => {
    expect(sanLineFromUci(STARTING_FEN, ["g1f3", "f7f6", "e2e3", "d7d5", "f3g5"])).toEqual([
      "Nf3",
      "f6",
      "e3",
      "d5",
      "Ng5",
    ]);
  });

  it("stops before an invalid continuation instead of showing a false line", () => {
    expect(sanLineFromUci(STARTING_FEN, ["g1f3", "g1h3", "e2e3"])).toEqual(["Nf3"]);
  });

  it("only shows a promotion piece for a non-capturing promotion", () => {
    const fen = "7r/6P1/k7/8/8/8/8/K7 w - - 0 1";
    expect(sanLineFromUci(fen, ["g7h8n", "a6a5"])).toEqual(["gxh8", "Ka5"]);
    expect(sanFromUci(fen, "g7g8n")).toBe("g8=N");
  });

  it("numbers a five-ply line from White's current fullmove", () => {
    expect(
      numberedSanLineFromUci(STARTING_FEN, ["g1f3", "f7f6", "e2e3", "d7d5", "f3g5"])
        .map((token) => token.value)
        .join(" "),
    ).toBe("1. Nf3 f6 2. e3 d5 3. Ng5");
  });

  it("uses an ellipsis when a line starts with Black to move", () => {
    const blackToMove = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 12";
    expect(
      numberedSanLineFromUci(blackToMove, ["f7f6", "g1f3", "d7d5"])
        .map((token) => token.value)
        .join(" "),
    ).toBe("12... f6 13. Nf3 d5");
  });

  it("builds a null-move FEN for threat analysis", () => {
    expect(threatFenFromFen(STARTING_FEN)).toBe(
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 1 1",
    );
    expect(threatFenFromFen("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 12")).toBe(
      "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 1 13",
    );
  });

  it("does not offer a null move while the side to move is in check", () => {
    expect(threatFenFromFen("7k/8/8/8/8/8/7R/K7 b - - 0 1")).toBeNull();
  });
});
