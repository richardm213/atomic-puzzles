import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { INITIAL_FEN as STARTING_FEN } from "chessops/fen";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PuzzleSubmissionValue } from "../../lib/puzzles/puzzleSubmission";
import {
  convertUciLineToSan,
  parseSolutionUciLines,
  serializeSanLinesToPgn,
} from "../../lib/puzzles/solutionPgn";
import type { ChessboardState, SolutionNavigation } from "../../types/chessboard";
import { PuzzleEditor } from "./PuzzleEditor";
import { PuzzleSubmissionPage } from "./PuzzleSubmission";

const chessboardMocks = vi.hoisted(() => ({
  navigations: [] as SolutionNavigation[],
  stateOnCommand: null as ChessboardState | null,
}));
const authMocks = vi.hoisted(() => ({ username: "submitter" }));

type MockChessboardProps = {
  solution?: string;
  restrictMovesToSolution?: boolean;
  solutionNavigation?: SolutionNavigation | null;
  onNavigateHandled?: () => void;
  onStateChange?: (state: ChessboardState) => void;
};

const c5NavigationState: ChessboardState = {
  fen: STARTING_FEN,
  turn: "white",
  status: "",
  error: "",
  lineMoves: ["e4", "c5", "Nf3"],
  solutionLines: [],
  view: { line: { source: "solution", index: 1 }, position: 2 },
  solved: false,
};

vi.mock("../../components/Chessboard/Chessboard", async () => {
  const React = await import("react");

  return {
    Chessboard: (props: MockChessboardProps) => {
      const { onNavigateHandled, onStateChange, solutionNavigation } = props;

      React.useEffect(() => {
        if (solutionNavigation) {
          chessboardMocks.navigations.push(solutionNavigation);
          if (solutionNavigation.type === "command" && chessboardMocks.stateOnCommand) {
            onStateChange?.(chessboardMocks.stateOnCommand);
          }
          onNavigateHandled?.();
        }
      }, [onNavigateHandled, onStateChange, solutionNavigation]);

      return (
        <>
          <output data-testid="board-solution">{props.solution}</output>
          <output data-testid="board-restrictions">{String(props.restrictMovesToSolution)}</output>
          <button
            type="button"
            onClick={() =>
              onStateChange?.({
                fen: STARTING_FEN,
                turn: "white",
                status: "",
                error: "",
                lineMoves: ["e4", "c5", "Nf3", "d6"],
                solutionLines: [],
                customLines: [["e4", "c5", "Nf3", "d6"]],
                view: { line: { source: "custom", index: 0 }, position: 4 },
                solved: false,
              })
            }
          >
            Add move to line
          </button>
          <button
            type="button"
            onClick={() =>
              onStateChange?.({
                ...c5NavigationState,
                lineMoves: ["e4", "e5", "Nf3", "d6"],
                customLines: [["e4", "e5", "Nf3", "d6"]],
                view: { line: { source: "custom", index: 0 }, position: 4 },
              })
            }
          >
            Extend main line
          </button>
          <button type="button" onClick={() => onStateChange?.(c5NavigationState)}>
            Navigate c5 line
          </button>
          <button
            type="button"
            onClick={() =>
              onStateChange?.({
                ...c5NavigationState,
                lineMoves: ["e4", "c6"],
                customLines: [["e4", "c6"]],
                view: { line: { source: "custom", index: 0 }, position: 2 },
              })
            }
          >
            Replace line from middle
          </button>
          <button
            type="button"
            onClick={() =>
              onStateChange?.({
                ...c5NavigationState,
                lineMoves: ["e4", "c5"],
                customLines: [["e4", "c5"]],
                view: { line: { source: "custom", index: 0 }, position: 2 },
              })
            }
          >
            Follow line from middle
          </button>
          <button
            type="button"
            onClick={() =>
              onStateChange?.({
                ...c5NavigationState,
                lineMoves: ["e4", "c5", "Nc3"],
                customLines: [["e4", "c5", "Nc3"]],
                view: { line: { source: "custom", index: 0 }, position: 3 },
              })
            }
          >
            Deviate after following line
          </button>
          <button
            type="button"
            onClick={() =>
              onStateChange?.({
                ...c5NavigationState,
                lineMoves: ["e4", "e5", "Nf3"],
                view: { line: { source: "solution", index: 0 }, position: 1 },
              })
            }
          >
            Navigate to branch point
          </button>
        </>
      );
    },
  };
});

vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    user: { username: authMocks.username },
    login: vi.fn(),
  }),
}));

const startingLines = [
  ["e4", "e5", "Nf3"],
  ["e4", "c5", "Nf3"],
];

const solutionLinesFromTextarea = (textarea: HTMLTextAreaElement): string[][] =>
  parseSolutionUciLines(
    STARTING_FEN,
    textarea.value
      .split("\n")
      .filter((line) => !line.trim().startsWith("["))
      .join("\n")
      .trim(),
  ).map((line) => convertUciLineToSan(STARTING_FEN, line));

const lineSet = (lines: string[][]): string[] => lines.map((line) => line.join(" ")).sort();

const EditorHarness = ({
  initialSolution,
  showCopyPgn = false,
  allowSolutionEditing = false,
  showAnalysisEngine = false,
}: {
  initialSolution?: string;
  showCopyPgn?: boolean;
  allowSolutionEditing?: boolean;
  showAnalysisEngine?: boolean;
}) => {
  const [value, setValue] = useState<PuzzleSubmissionValue>({
    fen: STARTING_FEN,
    solution: initialSolution ?? serializeSanLinesToPgn(STARTING_FEN, startingLines),
    event: "",
    explanation: "",
  });

  return (
    <>
      <PuzzleEditor
        value={value}
        onChange={setValue}
        resetKey="test-puzzle"
        showCopyPgn={showCopyPgn}
        allowSolutionEditing={allowSolutionEditing}
        showAnalysisEngine={showAnalysisEngine}
      />
      <output data-testid="stored-solution">{value.solution}</output>
      <output data-testid="stored-fen">{value.fen}</output>
    </>
  );
};

describe("PuzzleSubmissionPage fields", () => {
  beforeEach(() => {
    authMocks.username = "submitter";
  });

  afterEach(() => {
    window.localStorage.clear();
    chessboardMocks.stateOnCommand = null;
    vi.unstubAllGlobals();
  });

  it("shows the single submission form for approved creators without an author field", () => {
    authMocks.username = "wolfram_ep";
    render(<PuzzleSubmissionPage />);

    expect(screen.getByRole("button", { name: "Create puzzle" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Submit for review" })).toBeNull();

    expect(screen.queryByRole("group", { name: "Submission type" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Puzzle author" })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Explanation" })).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Event" })).toBeNull();
  });

  it("reports game import progress, preserves the draft on failure, and clears the URL after success", async () => {
    const user = userEvent.setup();
    let finish!: (response: Response) => void;
    let attempts = 0;
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes("/api/puzzles/submit"))
        return Promise.resolve(new Response(null, { status: 503 }));
      const body = JSON.parse(String(init?.body));
      if (body.action === "starting-fen-match")
        return Promise.resolve(Response.json({ puzzleId: null }));
      expect(body.lichessGameUrl).toBe("https://lichess.org/AbCd1234");
      attempts++;
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PuzzleSubmissionPage />);
    const pgn = screen.getByRole("textbox", { name: "PGN" });
    fireEvent.change(pgn, { target: { value: "1. e4" } });
    await user.type(pgn, "{Enter}");
    const gameUrl = screen.getByRole("textbox", { name: "Lichess game URL" });
    await user.type(gameUrl, "https://lichess.org/AbCd1234");
    await user.click(screen.getByRole("button", { name: "Submit for review" }));
    expect(await screen.findByText(/Loading the Lichess game/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Submitting…" })).toBeDisabled();
    expect(gameUrl).toBeDisabled();
    finish(
      Response.json(
        { error: "The puzzle starting position does not match the linked game." },
        { status: 400 },
      ),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/starting position does not match/);
    expect(gameUrl).toHaveValue("https://lichess.org/AbCd1234");
    await user.click(screen.getByRole("button", { name: "Submit for review" }));
    await waitFor(() => expect(attempts).toBe(2));
    finish(Response.json({ destination: "review", puzzle: { id: 12 } }, { status: 201 }));
    expect(await screen.findByText(/Puzzle submitted for review/)).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Lichess game URL" })).toHaveValue("");
  });

  it("defaults to a game URL and only sends manual players when selected", async () => {
    const user = userEvent.setup();
    const requests: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (!String(input).includes("/api/puzzles/submit"))
          return new Response(null, { status: 503 });
        const body = JSON.parse(String(init?.body));
        if (body.action === "starting-fen-match") return Response.json({ puzzleId: null });
        requests.push(body);
        return Response.json({ destination: "review", puzzle: { id: 12 } }, { status: 201 });
      }),
    );
    render(<PuzzleSubmissionPage />);
    const pgn = screen.getByRole("textbox", { name: "PGN" });
    fireEvent.change(pgn, { target: { value: "1. e4" } });
    await user.type(pgn, "{Enter}");
    expect(screen.getByRole("button", { name: "Game URL" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByRole("textbox", { name: "White player" })).toBeNull();
    await user.type(
      screen.getByRole("textbox", { name: "Lichess game URL" }),
      "https://lichess.org/AbCd1234",
    );
    await user.click(screen.getByRole("button", { name: "Enter players" }));
    expect(screen.queryByRole("textbox", { name: "Lichess game URL" })).toBeNull();
    await user.type(screen.getByRole("textbox", { name: "White player" }), "alice");
    await user.type(screen.getByRole("textbox", { name: "Black player" }), "bob");
    await user.click(screen.getByRole("button", { name: "Submit for review" }));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toMatchObject({ whitePlayer: "alice", blackPlayer: "bob" });
    expect(requests[0]).not.toHaveProperty("lichessGameUrl");
  });

  it("shows seaside_tiramisu's selected puzzle author as the creation target", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<PuzzleSubmissionPage />);
    expect(screen.queryByRole("textbox", { name: "Puzzle author" })).toBeNull();

    authMocks.username = "seaside_tiramisu";
    rerender(<PuzzleSubmissionPage />);
    const authorInput = screen.getByRole("textbox", { name: "Puzzle author" });
    expect(authorInput).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "Keep author for next puzzle" })).toBeVisible();
    expect(screen.getByText("Creating for seaside_tiramisu")).toBeVisible();

    await user.type(authorInput, "maracker");
    expect(screen.getByText("Creating for maracker")).toBeVisible();
  });

  it("shows both analysis document fields and keeps FEN and PGN validation independent", async () => {
    const user = userEvent.setup();
    render(<PuzzleSubmissionPage />);

    const fen = screen.getByRole("textbox", { name: "FEN" });
    expect(fen).toHaveValue(STARTING_FEN);
    const pgn = screen.getByRole("textbox", { name: "PGN" });
    const submit = screen.getByRole("button", { name: "Submit for review" });
    fireEvent.change(pgn, { target: { value: "1. e4 e5" } });
    await user.type(pgn, "{Enter}");
    expect(submit).toBeEnabled();

    fireEvent.change(fen, { target: { value: STARTING_FEN.replaceAll(" ", "  ") } });
    await user.type(fen, "{Enter}");
    expect(fen).toHaveValue(STARTING_FEN);
    expect((pgn as HTMLTextAreaElement).value).toContain("1. e4 e5");

    fireEvent.change(pgn, {
      target: { value: `[FEN "${STARTING_FEN.replaceAll(" ", "  ")}"]\n\n1. e4 e5` },
    });
    await user.type(pgn, "{Enter}");
    expect(pgn).toHaveAttribute("aria-invalid", "false");
    expect(fen).toHaveValue(STARTING_FEN);

    fireEvent.change(fen, { target: { value: "invalid FEN" } });
    await user.type(fen, "{Enter}");
    expect(fen).toHaveAttribute("aria-invalid", "true");
    expect(submit).toBeDisabled();

    fireEvent.change(pgn, { target: { value: "invalid moves" } });
    await user.type(pgn, "{Enter}");
    expect(await screen.findByText(/beginning with a move number/)).toBeVisible();
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Add move to line" }));
    expect(pgn).toHaveValue("invalid moves");
    expect(submit).toBeDisabled();

    fireEvent.change(pgn, { target: { value: "1. d4 d5" } });
    await user.type(pgn, "{Enter}");
    expect(pgn).toHaveAttribute("aria-invalid", "false");
    expect(fen).toHaveValue("invalid FEN");
    expect(fen).toHaveAttribute("aria-invalid", "true");
    expect(submit).toBeDisabled();

    fireEvent.change(fen, { target: { value: STARTING_FEN } });
    await user.type(fen, "{Enter}");
    expect((pgn as HTMLTextAreaElement).value).toContain("1. d4 d5");
    expect(submit).toBeEnabled();
  });

  it("rejects a header-only PGN that contains an invalid starting FEN", async () => {
    const user = userEvent.setup();
    render(<PuzzleSubmissionPage />);

    const pgn = screen.getByRole("textbox", { name: "PGN" });
    fireEvent.change(pgn, { target: { value: '[FEN "invalid"]' } });
    await user.type(pgn, "{Enter}");

    expect(pgn).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("textbox", { name: "FEN" })).toHaveValue(STARTING_FEN);
  });

  it("checks the displayed position and dismisses matches for that position only", async () => {
    const user = userEvent.setup();
    const afterE4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
    let submissionRequestCount = 0;
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.includes("/api/puzzles/submit")) {
        return Promise.resolve(new Response(null, { status: 503 }));
      }
      const { action, fen } = JSON.parse(String(init?.body));
      if (action === "starting-fen-match") {
        const puzzleId = afterE4.startsWith(`${fen} `) ? 43 : 42;
        return Promise.resolve(Response.json({ puzzleId }));
      }
      submissionRequestCount += 1;
      return Promise.resolve(
        Response.json({ destination: "review", puzzle: { id: 12 } }, { status: 201 }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<PuzzleSubmissionPage />);

    const solution = screen.getByRole("textbox", { name: "PGN" });
    await user.click(solution);
    fireEvent.change(solution, {
      target: { value: `1. e4` },
    });
    expect(await screen.findByRole("link", { name: "puzzle 42" })).toHaveAttribute(
      "href",
      "/solve/42",
    );
    await user.click(screen.getByRole("button", { name: "Dismiss existing puzzle notice" }));
    expect(screen.queryByRole("link", { name: "puzzle 42" })).not.toBeInTheDocument();

    chessboardMocks.stateOnCommand = {
      ...c5NavigationState,
      fen: afterE4,
      turn: "black",
      view: { line: { source: "solution", index: 0 }, position: 1 },
    };
    await user.click(screen.getByRole("button", { name: "Navigate c5 line" }));
    await user.click(screen.getByRole("button", { name: "Previous move" }));
    expect(await screen.findByRole("link", { name: "puzzle 43" })).toBeVisible();

    chessboardMocks.stateOnCommand = {
      ...c5NavigationState,
      view: { line: { source: "solution", index: 0 }, position: 0 },
    };
    await user.click(screen.getByRole("button", { name: "Previous move" }));
    expect(screen.queryByRole("link", { name: /puzzle (42|43)/ })).not.toBeInTheDocument();
    expect(submissionRequestCount).toBe(0);
    await user.click(screen.getByRole("button", { name: "Submit for review" }));

    expect(await screen.findByText(/Puzzle submitted for review/)).toBeVisible();
    expect(submissionRequestCount).toBe(1);
  });
});

describe("PuzzleEditor move tree", () => {
  beforeEach(() => {
    window.localStorage.clear();
    chessboardMocks.navigations.length = 0;
    chessboardMocks.stateOnCommand = null;
  });

  it("copies the complete displayed PGN when enabled for review", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(<EditorHarness showCopyPgn />);

    const solution = screen.getByRole("textbox", { name: "Solution PGN" });
    await user.click(screen.getByRole("button", { name: "Copy PGN" }));

    expect(writeText).toHaveBeenCalledWith((solution as HTMLTextAreaElement).value);
    expect(screen.getByRole("button", { name: "Copied" })).toBeVisible();
  });

  it("scrolls through the review board's moves without editing the puzzle", async () => {
    const user = userEvent.setup();
    render(<EditorHarness allowSolutionEditing showAnalysisEngine />);
    const original = screen.getByTestId("stored-solution").textContent;
    await user.click(screen.getByRole("button", { name: "Navigate c5 line" }));
    const board = screen.getByTestId("board-solution");
    fireEvent.wheel(board, { deltaY: -120 });
    expect(chessboardMocks.navigations.at(-1)).toEqual({ type: "command", command: "previous" });
    fireEvent.wheel(board, { deltaY: 120 });
    expect(chessboardMocks.navigations.at(-1)).toEqual({ type: "command", command: "next" });
    expect(screen.getByTestId("stored-solution").textContent).toBe(original);
  });

  it("does not save playback state as a puzzle edit while returning to the main line", async () => {
    const user = userEvent.setup();
    chessboardMocks.stateOnCommand = {
      ...c5NavigationState,
      lineMoves: ["e4", "e5", "Nf3"],
      customLines: [["e4", "e5", "Nf3"]],
      view: { line: { source: "custom", index: 0 }, position: 1 },
    };
    render(<EditorHarness allowSolutionEditing />);

    const initialSolution = screen.getByTestId("stored-solution").textContent;
    await user.click(screen.getByRole("button", { name: "Navigate c5 line" }));
    await user.click(screen.getByRole("button", { name: "Go to previous move" }));

    await waitFor(() =>
      expect(chessboardMocks.navigations.at(-1)).toEqual({
        type: "command",
        command: "previous",
      }),
    );
    expect(screen.getByTestId("stored-solution")).toHaveTextContent(initialSolution ?? "");
  });

  it("accepts the initial PGN paste and keeps single-puzzle editing enabled", async () => {
    const user = userEvent.setup();
    render(<EditorHarness initialSolution="" allowSolutionEditing />);

    const solution = screen.getByRole("textbox", { name: "Solution PGN" });
    const explanation = screen.getByRole("textbox", { name: "Explanation" });
    const storedSolution = screen.getByTestId("stored-solution");

    await user.clear(solution);
    await user.type(solution, "1. d4 d5");
    expect(storedSolution).toBeEmptyDOMElement();
    await user.click(explanation);
    await waitFor(() => expect(storedSolution.textContent).toBe("1. d4 d5"));
    expect(solution).not.toHaveAttribute("readonly");
    expect((solution as HTMLTextAreaElement).value).toContain('[Variant "Atomic"]');
    expect((solution as HTMLTextAreaElement).value).toContain(`[FEN "${STARTING_FEN}"]`);
    expect(chessboardMocks.navigations.at(-1)).toEqual({
      type: "solution",
      line: 0,
      ply: 0,
    });
  });

  it("shows move numbers from the setup FEN after loading a PGN", async () => {
    render(<EditorHarness initialSolution="" allowSolutionEditing />);

    const solution = screen.getByRole("textbox", { name: "Solution PGN" });
    fireEvent.change(solution, {
      target: {
        value: `[Variant "Atomic"]\n[SetUp "1"]\n[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 5"]\n\n5. d4 d5 *`,
      },
    });

    fireEvent.blur(solution);
    expect(await screen.findByRole("button", { name: "5. d4" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "1. d4" })).not.toBeInTheDocument();
  });

  it("applies a FEN on blur and clears the previous solution", async () => {
    const user = userEvent.setup();
    render(<EditorHarness allowSolutionEditing />);

    await user.click(screen.getByRole("button", { name: "FEN" }));
    const changedFen = STARTING_FEN.replace(" w ", " b ");
    const fenInput = screen.getByRole("textbox", { name: "FEN" });
    await user.clear(fenInput);
    await user.type(fenInput, changedFen);
    expect(screen.getByTestId("stored-fen")).toHaveTextContent(STARTING_FEN);
    await user.tab();

    expect(screen.getByTestId("stored-fen")).toHaveTextContent(changedFen);
    expect(screen.getByTestId("stored-solution")).toBeEmptyDOMElement();
    expect(chessboardMocks.navigations.at(-1)).toEqual({ type: "reset", fen: changedFen });
  });

  it("makes every puzzle field and board move read-only for public review", () => {
    render(
      <PuzzleEditor
        value={{
          fen: STARTING_FEN,
          solution: serializeSanLinesToPgn(STARTING_FEN, startingLines),
          event: "Public event",
          explanation: "Public explanation",
        }}
        onChange={vi.fn()}
        resetKey="public-review"
        allowSolutionEditing
        readOnly
      />,
    );

    expect(screen.getByRole("textbox", { name: "Solution PGN" })).toHaveAttribute("readonly");
    expect(screen.getByRole("textbox", { name: "Event" })).toHaveAttribute("readonly");
    expect(screen.getByRole("textbox", { name: "Explanation" })).toHaveAttribute(
      "aria-readonly",
      "true",
    );
    expect(screen.getByTestId("board-restrictions")).toHaveTextContent("true");
    expect(screen.queryByRole("button", { name: "Delete current line" })).toBeNull();
  });

  it("rejects direct edits that change the original FEN", () => {
    render(<EditorHarness allowSolutionEditing />);

    const textarea = screen.getByRole("textbox", { name: "Solution PGN" }) as HTMLTextAreaElement;
    const changedFen = STARTING_FEN.replace(" w ", " b ");
    fireEvent.change(textarea, {
      target: { value: `[Variant "Atomic"]\n[FEN "${changedFen}"]\n\n1... e5` },
    });

    fireEvent.blur(textarea);
    expect(
      screen.getByText(
        "The puzzle FEN and initial position cannot be changed after the solution is loaded.",
      ),
    ).toBeVisible();
    expect(screen.getByTestId("stored-solution")).not.toHaveTextContent("1... e5");
    expect(screen.getByTestId("board-solution")).toHaveTextContent("e4");
  });

  it("adds a board deviation as a new line without replacing existing lines", async () => {
    const user = userEvent.setup();
    render(<EditorHarness allowSolutionEditing />);

    await user.click(screen.getByRole("button", { name: "1... c5" }));
    await user.click(screen.getByRole("button", { name: "Replace line from middle" }));

    const textarea = screen.getByRole("textbox", { name: "Solution PGN" }) as HTMLTextAreaElement;
    await waitFor(() =>
      expect(lineSet(solutionLinesFromTextarea(textarea))).toEqual(
        lineSet([
          ["e4", "e5", "Nf3"],
          ["e4", "c5", "Nf3"],
          ["e4", "c6"],
        ]),
      ),
    );
  });

  it("returns to the move before deletion even when rewriting PGN reorders branches", async () => {
    const user = userEvent.setup();
    render(
      <EditorHarness
        allowSolutionEditing
        showAnalysisEngine
        initialSolution="1. e4 (1. d4 d5 2. c4) e5 (1... c5 2. Nf3) 2. Nf3 (2. Bc4)"
      />,
    );

    const alternateMove = screen.getByRole("button", { name: "2. c4" });
    fireEvent.contextMenu(alternateMove);
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));

    const textarea = screen.getByRole("textbox", { name: "Solution PGN" }) as HTMLTextAreaElement;
    await waitFor(() =>
      expect(solutionLinesFromTextarea(textarea)).toEqual([
        ["e4", "e5", "Nf3"],
        ["d4", "d5"],
        ["e4", "c5", "Nf3"],
        ["e4", "e5", "Bc4"],
      ]),
    );
    expect(chessboardMocks.navigations.at(-1)).toMatchObject({
      type: "loadPgn",
      line: 1,
      ply: 2,
    });
    expect(chessboardMocks.navigations.at(-1)).toHaveProperty("pgn");
    expect((chessboardMocks.navigations.at(-1) as { pgn: string }).pgn).not.toMatch(/\bc4\b/);
  });

  it("can add the same line again after deleting it", async () => {
    const user = userEvent.setup();
    render(<EditorHarness allowSolutionEditing />);

    await user.click(screen.getByRole("button", { name: "Extend main line" }));
    await user.click(screen.getByRole("button", { name: "Delete current line" }));
    await user.click(screen.getByRole("button", { name: "Extend main line" }));

    const textarea = screen.getByRole("textbox", { name: "Solution PGN" }) as HTMLTextAreaElement;
    await waitFor(() =>
      expect(lineSet(solutionLinesFromTextarea(textarea))).toContain("e4 e5 Nf3 d6"),
    );
    expect(screen.getByRole("button", { name: "d6" })).toBeVisible();
  });

  it("keeps the loaded PGN and all headers read-only", async () => {
    const user = userEvent.setup();
    const initialPgn = [
      '[Event "Community study"]',
      '[Variant "Atomic"]',
      `[FEN "${STARTING_FEN}"]`,
      '[Annotator "seaside_tiramisu"]',
      "",
      serializeSanLinesToPgn(STARTING_FEN, startingLines),
    ].join("\n");
    render(<EditorHarness initialSolution={initialPgn} />);

    const textarea = screen.getByRole("textbox", {
      name: "Solution PGN",
    }) as HTMLTextAreaElement;
    expect(textarea).toHaveAttribute("readonly");
    await user.click(screen.getByRole("button", { name: "Add move to line" }));

    expect(lineSet(solutionLinesFromTextarea(textarea))).toEqual(lineSet(startingLines));
    expect(textarea.value).toContain('[Event "Community study"]');
    expect(textarea.value).toContain('[Variant "Atomic"]');
    expect(textarea.value).toContain(`[FEN "${STARTING_FEN}"]`);
    expect(textarea.value).toContain('[Annotator "seaside_tiramisu"]');
  });

  it("adds Variant and FEN headers when loading normalized queue movetext", () => {
    render(<EditorHarness />);

    const textarea = screen.getByRole("textbox", {
      name: "Solution PGN",
    }) as HTMLTextAreaElement;
    expect(textarea.value).toContain('[Variant "Atomic"]');
    expect(textarea.value).toContain(`[FEN "${STARTING_FEN}"]`);
  });
});
