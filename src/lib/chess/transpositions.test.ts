import { INITIAL_FEN } from "chessops/fen";

import { validatePuzzleSubmission } from "../puzzles/puzzleSubmission";
import fixtures from "./fixtures/transpositionPuzzles.json";
import {
  convertUciLineToSan,
  parseSolutionUciLines,
  prunePgnLinesFromMove,
  sameSolutionMove,
  serializeSanLinesToPgn,
} from "./pgn";
import {
  buildTranspositionMoveTree,
  synchronizePuzzleTranspositions,
  synchronizeTranspositions,
  type TranspositionMoveNode,
} from "./transpositions";

const linesFromPgn = (fen: string, pgn: string): string[][] =>
  parseSolutionUciLines(fen, pgn).map((line) => convertUciLineToSan(fen, line));

const suppliedPuzzle = fixtures.find((puzzle) => puzzle.id === "supplied")!;

const jumpsIn = (node: TranspositionMoveNode): TranspositionMoveNode[] =>
  node.transposition ? [node] : [...node.children.values()].flatMap(jumpsIn);

describe("puzzle transpositions", () => {
  it("stores and edits a transposed retry in both PGN branches", () => {
    const fen = "rn1qk1nr/ppp3p1/5p2/1N2p2p/1b1P1B2/2P4N/PPb2PPP/R2QKB1R w KQkq - 5 10";
    const solution = "10. Qc1 Bd1 11. Bc4 (11. Bd3 exd4 12. Qe3+) exd4 12. Qe3+ (12. Nd6+?)";
    const saved = validatePuzzleSubmission({ fen, solution, explanation: "", event: "" });
    const lines = linesFromPgn(fen, saved.solution);
    const retries = lines.filter((line) => line.at(-1) === "Nd6+?");
    expect(retries.map((line) => line[2]).sort()).toEqual(["Bc4", "Bd3"]);
    expect(synchronizePuzzleTranspositions(fen, lines)).toEqual(lines);

    const edited = lines.map((line) =>
      line[2] === "Bd3" && line.at(-1) === "Nd6+?" ? [...line.slice(0, -1), "Nd6+"] : line,
    );
    const updated = synchronizePuzzleTranspositions(fen, edited, lines);
    expect(
      updated
        .filter((line) => line.at(-1) === "Nd6+")
        .map((line) => line[2])
        .sort(),
    ).toEqual(["Bc4", "Bd3"]);
    expect(updated.some((line) => line.includes("Nd6+?"))).toBe(false);

    const marked = updated.map((line) =>
      line[2] === "Bc4" && line.at(-1) === "Nd6+" ? [...line.slice(0, -1), "Nd6+?"] : line,
    );
    expect(
      new Set(synchronizePuzzleTranspositions(fen, marked, updated).map((line) => line.join(" "))),
    ).toEqual(new Set(lines.map((line) => line.join(" "))));
  });
  it("materializes the supplied puzzle's shared continuation and saves complete legal PGN", () => {
    const { fen, solution } = suppliedPuzzle;
    const lines = linesFromPgn(fen, solution);
    const shortened = [lines[0]!, lines[1]!.slice(0, 3)];
    const synchronized = synchronizeTranspositions(fen, shortened);
    expect(synchronized).toEqual(lines);
    const saved = validatePuzzleSubmission({
      fen,
      solution: serializeSanLinesToPgn(fen, shortened),
      explanation: "",
      event: "",
    });
    expect(linesFromPgn(fen, saved.solution)).toEqual(lines);
    expect(jumpsIn(buildTranspositionMoveTree(fen, synchronized))).toHaveLength(1);
  });

  it("handles multiple and nested transpositions in existing archive puzzles", () => {
    for (const fixture of fixtures) {
      const lines = linesFromPgn(fixture.fen, fixture.solution);
      const synchronized = synchronizeTranspositions(fixture.fen, lines);
      expect(
        jumpsIn(buildTranspositionMoveTree(fixture.fen, synchronized)).length,
        `puzzle ${fixture.id}`,
      ).toBeGreaterThanOrEqual(fixture.transpositions);
      expect(synchronizeTranspositions(fixture.fen, synchronized)).toEqual(synchronized);
      // Standard PGN must contain all copies; arrows are strictly a rendering concern.
      const restored = linesFromPgn(fixture.fen, serializeSanLinesToPgn(fixture.fen, synchronized));
      expect(new Set(restored.map((line) => line.join(" ")))).toEqual(
        new Set(synchronized.map((line) => line.join(" "))),
      );
    }
  });

  it("propagates additions, annotations and deletions from non-original occurrences", () => {
    const fixture = fixtures.find((puzzle) => puzzle.id === 1209)!;
    const lines = linesFromPgn(fixture.fen, fixture.solution);
    const truncated = lines.map((line) => line.slice(0, -1));
    const extended = truncated.map((line, index) => (index === 1 ? [...line, "Rf2"] : line));
    const synchronized = synchronizeTranspositions(fixture.fen, extended, truncated);
    expect(synchronized).toHaveLength(4);
    expect(synchronized.every((line) => line.at(-1) === "Rf2")).toBe(true);
    const annotated = synchronized.map((line, index) =>
      index === 1 ? [...line.slice(0, -1), "Rf2!"] : line,
    );
    const updated = synchronizeTranspositions(fixture.fen, annotated, synchronized);
    expect(updated.every((line) => line.at(-1) === "Rf2!")).toBe(true);
    const pruned = prunePgnLinesFromMove(updated, 1, 4, sameSolutionMove);
    const deleted = synchronizeTranspositions(fixture.fen, pruned.lines, updated);
    expect(deleted.every((line) => line.length === 4)).toBe(true);
    expect(deleted).toHaveLength(4);
  });

  it("keeps other accepted move orders complete when one continuation is marked as a retry", () => {
    const fixture = fixtures.find((puzzle) => puzzle.id === 1209)!;
    const lines = linesFromPgn(fixture.fen, fixture.solution);
    const edited = [[...lines[0]!.slice(0, -1), "Rf2?"], ...lines.slice(1)];
    const synchronized = synchronizeTranspositions(fixture.fen, edited, lines);

    expect(new Set(synchronized.map((line) => line.join(" ")))).toEqual(
      new Set(edited.map((line) => line.join(" "))),
    );
    expect(synchronizeTranspositions(fixture.fen, synchronized)).toEqual(synchronized);
  });

  it("links a shared tail after preserving distinct underpromotion annotations", () => {
    const fen = "8/4P2k/8/3n4/8/8/2p3R1/7K b - - 0 45";
    const pgn = `45... Nxe7
      (45... Nc7 46. e8=Q Nxe8 47. Kh2 Kh6 48. Rg1 c1=Q (48... c1=R) 49. Rg6+ Kh5 50. Rg5+ Kh4)
      46. Kh2 Kh6 47. Rg1 c1=Q (47... c1=R?) 48. Rg6+ Kh5 49. Rg5+ Kh4`;
    const tree = buildTranspositionMoveTree(fen, linesFromPgn(fen, pgn));
    const alternate = tree.children.get("Nc7")?.children.get("e8=Q")?.children.get("Nxe8");
    expect(alternate?.transposition).toEqual({
      lineIndex: 0,
      moveIndex: 0,
      sharedContinuation: false,
    });

    const promotion = alternate?.children.get("Kh2")?.children.get("Kh6")?.children.get("Rg1");
    const original = tree.children
      .get("Nxe7")
      ?.children.get("Kh2")
      ?.children.get("Kh6")
      ?.children.get("Rg1");
    expect(original?.children.has("c1=R?")).toBe(true);
    expect(promotion?.children.has("c1=R")).toBe(true);
    expect(promotion?.children.get("c1=Q")?.transposition).toEqual({
      lineIndex: 0,
      moveIndex: 4,
      sharedContinuation: true,
    });
  });

  it("keeps repetitions local to their line, but still links alternate move orders", () => {
    const repeated = ["e4", "e5", "Nf3", "Nc6", "Ng1", "Nb8", "d4"];
    expect(synchronizeTranspositions(INITIAL_FEN, [repeated])).toEqual([repeated]);
    expect(jumpsIn(buildTranspositionMoveTree(INITIAL_FEN, [repeated]))).toHaveLength(0);
    // Keep a second branch so the repeated mainline also exercises indexing.
    const lines = [repeated, ["d4", "d5", "Nf3"]];
    expect(synchronizeTranspositions(INITIAL_FEN, lines)).toEqual(lines);
    expect(jumpsIn(buildTranspositionMoveTree(INITIAL_FEN, lines))).toHaveLength(0);
    const edited = [[...repeated.slice(0, -1), "Nc3"], lines[1]!];
    expect(synchronizeTranspositions(INITIAL_FEN, edited, lines)).toEqual(edited);

    // Repeating the starting position is ignored; the later e4/e5 position
    // legitimately transposes to a different branch and shares both replies.
    const cycle = ["Nf3", "Nf6", "Ng1", "Ng8"];
    const alternatives = [
      ["e4", "e5", "Nf3"],
      [...cycle, "e4", "e5", "Nc3"],
    ];
    const synchronized = synchronizeTranspositions(INITIAL_FEN, alternatives);
    expect(synchronized).toEqual([
      ["e4", "e5", "Nf3"],
      ["e4", "e5", "Nc3"],
      [...cycle, "e4", "e5", "Nf3"],
      [...cycle, "e4", "e5", "Nc3"],
    ]);
    expect(jumpsIn(buildTranspositionMoveTree(INITIAL_FEN, synchronized))).toHaveLength(1);
    expect(synchronizeTranspositions(INITIAL_FEN, synchronized)).toEqual(synchronized);
  });

  it("keeps positions with different castling rights separate", () => {
    // Identical piece placement with different castling rights must remain separate.
    const fen = "4k3/8/8/8/8/8/8/4K2R w K - 0 1";
    const rightsLines = [["Rh2", "Kf7", "Rh1", "Ke8", "Rh3"], ["Rh3"]];
    expect(synchronizeTranspositions(fen, rightsLines)).toEqual(rightsLines);
  });

  it("keeps a retry continuation on its own branch even when it reaches the main line", () => {
    const { fen } = suppliedPuzzle;
    const accepted = ["Bc4", "Ng4", "f3", "Nf2"];
    const retry = ["f3?", "Ng4", "Bc4"];
    const lines = [accepted, [...retry, "Nh2"]];
    expect(synchronizeTranspositions(fen, lines, [accepted, retry])).toEqual(lines);
    expect(jumpsIn(buildTranspositionMoveTree(fen, lines))).toHaveLength(0);

    const lateRetry = ["f3", "Ng4", "Bc4", "Nh2?", "Qe2"];
    const shared = synchronizePuzzleTranspositions(fen, [accepted, lateRetry]);
    expect(shared.filter((line) => line.includes("Nh2?"))).toEqual([
      ["Bc4", "Ng4", "f3", "Nh2?"],
      lateRetry,
    ]);
  });
});
