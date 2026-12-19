import { describe, expect, it } from "vitest";
import { parseSquare } from "chessops/util";

import { createAtomicPosition, createBoardPosition } from "../../lib/chess/pgn";
import {
  createPendingPromotion,
  getPromotionChoices,
  getPromotionSquareStyle,
} from "./promotionHelpers";

describe("getPromotionChoices", () => {
  it("returns nothing when the moving piece is not a pawn", () => {
    const position = createAtomicPosition(
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    );
    expect(
      getPromotionChoices({
        position,
        from: 12, // e2
        to: 28, // e4
        piece: { color: "white", role: "pawn", promoted: false } as never,
      }),
    ).toEqual([]);
  });

  it("returns nothing when the destination is not a back rank", () => {
    const position = createAtomicPosition(
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    );
    expect(
      getPromotionChoices({
        position,
        from: 12,
        to: 28,
        piece: { color: "white", role: "pawn", promoted: false } as never,
      }),
    ).toEqual([]);
  });

  it("keeps the four promotion choices when a pawn advances without capturing", () => {
    const fen = "8/4P3/8/8/8/8/8/4K2k w - - 0 1";
    const position = createAtomicPosition(fen);
    const piece = position.board.get(52) ?? undefined; // e7
    const choices = getPromotionChoices({
      position,
      from: 52,
      to: 60,
      piece,
    });
    expect(choices).toEqual(["queen", "knight", "rook", "bishop"]);
  });

  it("allows all four roles for a standard-chess capture promotion", () => {
    const position = createBoardPosition("1r5k/P7/8/8/8/8/8/7K w - - 0 1", "chess");
    const from = parseSquare("a7")!;
    const to = parseSquare("b8")!;
    expect(getPromotionChoices({ position, from, to, piece: position.board.get(from) })).toEqual([
      "queen",
      "knight",
      "rook",
      "bishop",
    ]);
  });

  it("selects only the queen encoding for an exploding black pawn capture", () => {
    const position = createAtomicPosition("K7/8/8/8/8/k7/6p1/7R b - - 0 1");
    const from = parseSquare("g2")!;
    const to = parseSquare("h1")!;
    expect(getPromotionChoices({ position, from, to, piece: position.board.get(from) })).toEqual([
      "queen",
    ]);
  });
});

describe("createPendingPromotion", () => {
  it("orients the picker toward the player who is promoting", () => {
    const pending = createPendingPromotion({
      orig: "e7",
      dest: "e8",
      color: "white",
      orientation: "white",
      choices: ["queen", "knight"],
    });
    expect(pending.vertical).toBe("top");
    expect(pending.choices).toEqual(["queen", "knight"]);
  });

  it("flips to bottom when the promoting color is the opponent", () => {
    const pending = createPendingPromotion({
      orig: "a2",
      dest: "a1",
      color: "black",
      orientation: "white",
      choices: ["queen"],
    });
    expect(pending.vertical).toBe("bottom");
  });
});

describe("getPromotionSquareStyle", () => {
  const pending = createPendingPromotion({
    orig: "e7",
    dest: "e8",
    color: "white",
    orientation: "white",
    choices: ["queen"],
  });

  it("returns CSS percentages for placement", () => {
    const style = getPromotionSquareStyle(pending, 0, "white");
    expect(style).toMatchObject({
      left: expect.stringMatching(/%$/),
      top: expect.stringMatching(/%$/),
    });
  });

  it("returns {} when destination square is unparseable", () => {
    expect(getPromotionSquareStyle({ ...pending, dest: "??" }, 0, "white")).toEqual({});
  });
});
