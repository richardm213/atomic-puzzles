import { describe, expect, it } from "vitest";

import { connectFourPosition } from "../../shared/domain/connectFour";

describe("Connect Four positions", () => {
  it("records the landing square under gravity and rejects a full column", () => {
    const position = connectFourPosition("411141");
    expect(position?.moves).toEqual(["d1", "a1", "a2", "a3", "d2", "a4"]);
    expect(position?.columns[0]).toEqual(["Yellow", "Red", "Yellow", "Yellow"]);
    expect(connectFourPosition("1111111")).toBeNull();
  });

  it("marks intersecting winning lines and rejects moves after a win", () => {
    const line = "1223433347474";
    const position = connectFourPosition(line);
    expect(position?.outcome).toBe("Red");
    expect(position?.winningCells).toEqual(new Set(["a1", "b2", "c3", "d4", "d1", "d2", "d3"]));
    expect(connectFourPosition(`${line}7`)).toBeNull();
  });

  it("ends a full board with no four in a row as a draw", () => {
    const position = connectFourPosition("163562764331342516751472532263144564512777");
    expect(position?.outcome).toBe("Draw");
    expect(position?.winningCells.size).toBe(0);
  });
});
