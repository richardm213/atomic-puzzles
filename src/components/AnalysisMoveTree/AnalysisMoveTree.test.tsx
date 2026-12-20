import { fireEvent, render, screen, within } from "@testing-library/react";
import { INITIAL_FEN } from "chessops/fen";

import fixtures from "../../lib/chess/fixtures/transpositionPuzzles.json";
import {
  convertUciLineToSan,
  parseSolutionUciLines,
  startingPlyFromFen,
} from "../../lib/chess/pgn";
import { AnalysisContinuationChoices, AnalysisMoveTree } from "./AnalysisMoveTree";

const lines = [
  ["Nf3", "f6", "Bf4", "Bb4+", "c3"],
  ["Nf3", "h6", "d4", "e6", "Bg5", "Be7", "e3"],
  ["g3", "f6"],
];

describe("AnalysisMoveTree", () => {
  it("shows one jump along a shared move sequence and keeps the deeper line playable", () => {
    const original = ["Nf3", "Nf6", "Nc3", "Nc6", "e3", "e6"];
    const longer = ["Nc3", "Nc6", "Nf3", "Nf6", "e3", "e6", "d3"];
    const onSelect = vi.fn();
    render(
      <AnalysisMoveTree
        lines={[original, longer]}
        moves={longer}
        currentPly={longer.length}
        pinnedLineIndex={1}
        initialFen={INITIAL_FEN}
        onSelect={onSelect}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Go to original continuation" }));
    expect(onSelect).toHaveBeenLastCalledWith(0, 3);
    const lastMove = screen.getByRole("button", { current: "step" });
    expect(lastMove).toHaveTextContent("d3");
    fireEvent.click(lastMove);
    expect(onSelect).toHaveBeenLastCalledWith(1, 6);
  });

  it("highlights the visible continuation when navigating through nested transpositions", () => {
    const puzzle = fixtures.find((fixture) => fixture.id === 1209)!;
    const puzzleLines = parseSolutionUciLines(puzzle.fen, puzzle.solution).map((line) =>
      convertUciLineToSan(puzzle.fen, line),
    );
    const alternate = puzzleLines.findIndex((line) => line[0] === "Qa7" && line[2] === "Qf2");
    const onSelect = vi.fn();
    const props = {
      lines: puzzleLines,
      moves: puzzleLines[alternate]!,
      pinnedLineIndex: alternate,
      initialFen: puzzle.fen,
      initialPly: startingPlyFromFen(puzzle.fen),
      onSelect,
    };
    const { rerender } = render(<AnalysisMoveTree {...props} currentPly={3} />);
    for (const [ply, san] of [
      [4, "Qxf2"],
      [5, "Rf2"],
      [4, "Qxf2"],
      [3, "Qf2"],
    ] as const) {
      rerender(<AnalysisMoveTree {...props} currentPly={ply} />);
      expect(screen.getByRole("button", { current: "step" })).toHaveTextContent(san);
    }
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("keeps longer alternatives next to their fork and navigates to their moves", () => {
    const onSelect = vi.fn();
    render(
      <>
        <AnalysisMoveTree
          lines={lines}
          moves={["Nf3"]}
          currentPly={1}
          pinnedLineIndex={0}
          onSelect={onSelect}
        />
        <AnalysisContinuationChoices
          lines={lines}
          moves={["Nf3"]}
          currentPly={1}
          pinnedLineIndex={0}
          onSelect={onSelect}
        />
      </>,
    );

    const tree = within(screen.getByRole("list", { name: "Analysis variations" }));
    const mainMove = tree.getByRole("button", { name: "1... f6" });
    const alternative = tree.getByRole("button", { name: "4. e3" });
    const resumedMainline = tree.getByRole("button", { name: "2. Bf4" });
    expect(mainMove.compareDocumentPosition(alternative)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(alternative.compareDocumentPosition(resumedMainline)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    fireEvent.click(alternative);
    expect(onSelect).toHaveBeenCalledWith(1, 6);

    const choices = screen.getByLabelText("Choose continuation");
    fireEvent.click(within(choices).getByRole("button", { name: "1... h6" }));
    expect(onSelect).toHaveBeenCalledWith(1, 1);

    expect(within(choices).getAllByRole("button")).toHaveLength(2);
  });

  it("places continuation choices after the moves and preserves option cycling", () => {
    const onCycleOptions = vi.fn();
    render(
      <AnalysisMoveTree
        lines={lines}
        moves={["Nf3"]}
        currentPly={1}
        inline={false}
        onSelect={vi.fn()}
        onCycleOptions={onCycleOptions}
      />,
    );

    const moves = screen.getByRole("list", { name: "Analysis variations" });
    const choices = screen.getByRole("group", { name: "Choose continuation" });
    expect(moves.compareDocumentPosition(choices)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(within(choices).getByRole("button", { name: "Next continuation" }));
    expect(onCycleOptions).toHaveBeenCalledWith("nextOption");
  });

  it("highlights the selected move even when multiple descendant lines share it", () => {
    render(
      <AnalysisContinuationChoices
        lines={[
          ["e4", "e5"],
          ["e4", "c5", "Nf3"],
          ["e4", "c5", "Nc3"],
        ]}
        moves={["e4", "c5", "Nc3"]}
        currentPly={1}
        pinnedLineIndex={2}
        onSelect={vi.fn()}
      />,
    );

    const group = screen.getByRole("group", { name: "Choose continuation" });
    expect(within(group).getAllByRole("button")).toHaveLength(2);
    expect(within(group).getByRole("button", { name: /c5$/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("navigates on click and opens the annotation menu only from the context menu", () => {
    const onAnnotate = vi.fn();
    const onSelect = vi.fn();
    render(
      <AnalysisMoveTree
        lines={lines}
        moves={["Nf3"]}
        currentPly={1}
        onSelect={onSelect}
        onCycleOptions={vi.fn()}
        onAnnotate={onAnnotate}
      />,
    );

    const move = screen.getAllByRole("button", { name: "1. Nf3" })[0]!;
    fireEvent.click(move);
    expect(onSelect).toHaveBeenCalledWith(0, 0);
    expect(screen.queryByRole("menu", { name: "Move annotation" })).not.toBeInTheDocument();

    fireEvent.contextMenu(move);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Annotate with ?" }));
    expect(onAnnotate).toHaveBeenCalledWith(0, 0, "?");
  });

  it("offers deletion when the caller supports it", () => {
    const onDelete = vi.fn();
    render(
      <AnalysisMoveTree
        lines={lines}
        moves={["Nf3"]}
        currentPly={1}
        onSelect={vi.fn()}
        onCycleOptions={vi.fn()}
        onDelete={onDelete}
      />,
    );

    fireEvent.contextMenu(screen.getAllByRole("button", { name: "1. Nf3" })[0]!);
    expect(screen.queryByRole("menuitemcheckbox")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledWith(0, 0);
  });

  it("shows computer annotations only on the game mainline", () => {
    render(
      <AnalysisMoveTree
        lines={lines}
        moves={["Nf3", "h6"]}
        currentPly={2}
        pinnedLineIndex={1}
        onSelect={vi.fn()}
        onCycleOptions={vi.fn()}
        assessments={[
          {
            ply: 1,
            uci: "g1f3",
            classification: "best",
            symbol: "✓",
            winPercentBefore: 50,
            winPercentAfter: 50,
            winPercentLoss: 0,
            bestMove: "g1f3",
          },
          {
            ply: 2,
            uci: "f7f6",
            classification: "mistake",
            symbol: "?",
            winPercentBefore: 50,
            winPercentAfter: 40,
            winPercentLoss: 10,
            bestMove: "e7e5",
          },
        ]}
      />,
    );

    expect(screen.getByRole("button", { name: "1... f6 mistake" })).toHaveClass("mistake");
    expect(screen.getByRole("button", { name: "1... h6" })).not.toHaveTextContent("?");
  });
});
