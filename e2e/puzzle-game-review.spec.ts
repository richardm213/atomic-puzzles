import type { Page } from "@playwright/test";
import { INITIAL_FEN } from "chessops/fen";

import { PUZZLE_ADMIN_USERNAME } from "../shared/domain/puzzles/puzzleAdmin";
import { expect, test } from "./fixtures";

const puzzleFen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";

const mockPuzzle = async (
  page: Page,
  {
    puzzleSetId,
    gameId,
    gameStartMove = 1,
  }: {
    puzzleSetId?: number;
    gameId?: string;
    gameStartMove?: number;
  } = {},
) => {
  await page.route("**/api/puzzles/play", (route) =>
    route.fulfill({
      json: {
        puzzles: [
          {
            id: 102,
            author: "another-player",
            fen: puzzleFen,
            game_id: gameId,
            solution: "2. Nf3 (2. d4?) (2. Nc3) Nc6 (2... d6)",
            explanation: "Develop the knight.",
            leadIn: {
              beforeFen: INITIAL_FEN.replace(/\d+$/, String(gameStartMove)),
              moves: ["e4", "e5"],
            },
            puzzle_set_memberships: puzzleSetId
              ? [{ puzzle_set_id: puzzleSetId, is_primary: true, puzzle_set: { id: puzzleSetId } }]
              : [],
          },
        ],
      },
    }),
  );
};

const playMove = async (page: Page, uci: string) => {
  const board = page.locator("cg-board");
  await expect(board).toBeVisible();
  const bounds = await board.boundingBox();
  if (!bounds) throw new Error("Puzzle board missing");
  for (const square of [uci.slice(0, 2), uci.slice(2, 4)]) {
    const file = square.charCodeAt(0) - "a".charCodeAt(0);
    const rank = Number(square[1]);
    await page.mouse.click(
      bounds.x + ((file + 0.5) * bounds.width) / 8,
      bounds.y + ((8.5 - rank) * bounds.height) / 8,
    );
  }
};

test("game review connects the recorded moves to the puzzle and its branches", async ({ page }) => {
  await mockPuzzle(page);
  let statsRequests = 0;
  const grading = {
    runId: null,
    graded: false,
    availableAt: "2099-01-01T00:00:00Z",
    permanent: false,
    hasAttempted: true,
    hasSolved: true,
    misses: 0,
    color: "green",
  };
  await page.route("**/api/puzzles/progress", (route) => {
    const { action } = route.request().postDataJSON();
    if (action === "moveStats") {
      statsRequests++;
      return route.fulfill({
        json: {
          [puzzleFen.split(" ").slice(0, 4).join(" ")]: [{ move: "Nf3", count: 7 }],
        },
      });
    }
    return route.fulfill({
      json:
        action === "gradingState"
          ? grading
          : { grading, coinDelta: 0, rated: false, graded: false, ratingEvent: null },
    });
  });

  await page.goto("/solve/102");
  await expect(page.locator("cg-board")).toBeVisible();
  const played = page.getByLabel("Played moves");
  const tree = played.getByRole("list", { name: "Analysis variations" });
  const review = page.getByRole("button", { name: "Game moves", exact: true });
  const back = page.getByRole("button", { name: "Back to puzzle moves" });
  const attempts = page.getByRole("tab", { name: "Other attempts" });
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "g", "o"]) {
    await page.keyboard.press(key);
  }
  await expect(review).toHaveCount(0);
  await expect(back).toHaveCount(0);
  await expect(tree).toHaveCount(0);
  await expect(attempts).toBeDisabled();
  await expect(page.getByRole("tab", { name: "Stats" })).toHaveCount(0);
  await expect(attempts).toHaveAttribute("aria-selected", "false");
  await expect(page.getByText("No other attempts yet.")).toHaveCount(0);
  await page.getByRole("button", { name: "Resign and reveal the solution" }).click();
  await expect(review).toHaveCount(0);
  await page.getByRole("button", { name: "Confirm resignation" }).click();
  const explorerToggle = page.getByRole("button", { name: /opening explorer/i });
  await expect(explorerToggle).toHaveCount(0);

  const firstPuzzleMove = tree.getByRole("button", { name: "2. Nf3", exact: true });
  const lastPuzzleMove = tree.getByRole("button", { name: "2... Nc6", exact: true });
  const goToStart = played.getByRole("button", { name: "Go to start" });
  expect(statsRequests).toBe(0);
  await page.getByRole("tab", { name: "Stats" }).click();
  const stats = page.getByRole("list", { name: "Moves played in this position" });
  await page.keyboard.press("ArrowUp");
  await expect(stats).toContainText("7 players");
  await lastPuzzleMove.click();
  await expect(page.getByText("No moves recorded here.")).toBeVisible();
  expect(statsRequests).toBe(1);
  await page.getByRole("tab", { name: "Stats" }).click();
  await expect(attempts).toHaveAttribute("aria-keyshortcuts", "o");
  await page.keyboard.press("o");
  await expect(attempts).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("No other attempts yet.")).toBeVisible();
  await page.keyboard.press("o");
  await expect(attempts).toHaveAttribute("aria-selected", "false");
  await firstPuzzleMove.click();
  const choices = played.getByRole("group", { name: "Choose continuation" });
  await page.keyboard.press("ArrowDown");
  await expect(choices.getByRole("button", { name: /d6/ })).toHaveAttribute("aria-current", "true");
  await expect(firstPuzzleMove).toHaveAttribute("aria-current", "step");
  await page.keyboard.press("ArrowUp");
  await expect(choices.getByRole("button", { name: /Nc6/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await page.keyboard.press("ArrowRight");
  await expect(lastPuzzleMove).toHaveAttribute("aria-current", "step");
  await page.keyboard.press("ArrowUp");
  await expect(goToStart).toBeDisabled();
  await played.getByRole("button", { name: "Go to latest move" }).click();
  await expect(lastPuzzleMove).toHaveAttribute("aria-current", "step");
  await page.keyboard.press("ArrowLeft");
  await expect(firstPuzzleMove).toHaveAttribute("aria-current", "step");
  await page.keyboard.press("ArrowRight");
  await expect(lastPuzzleMove).toHaveAttribute("aria-current", "step");
  await firstPuzzleMove.click();
  await playMove(page, "g8f6");
  const puzzleCustomMove = tree.getByRole("button", { name: /Nf6/ });
  await expect(puzzleCustomMove).toHaveAttribute("aria-current", "step");

  await expect(review).toHaveAttribute("title", "Game moves");
  await expect(review).not.toHaveAttribute("aria-keyshortcuts");
  await review.press("Tab");
  await expect(page.getByRole("button", { name: /^(Create|Submit) puzzle$/ })).toBeFocused();
  await page.keyboard.press("g");
  await expect(back).toBeVisible();
  await expect(explorerToggle).toHaveCount(0);
  await expect(puzzleCustomMove).toHaveAttribute("aria-current", "step");
  await page.keyboard.press("ArrowLeft");
  await expect(firstPuzzleMove).toHaveAttribute("aria-current", "step");
  await expect(tree.getByRole("button", { name: /^1\. e4$/ })).toBeVisible();
  const puzzleStart = tree.getByRole("button", { name: "e5 Puzzle start" });
  await puzzleStart.click();
  await expect(puzzleStart).toHaveAttribute("aria-current", "step");
  await page.keyboard.press("ArrowLeft");
  await expect(tree.getByRole("button", { name: /^1\. e4$/ })).toHaveAttribute(
    "aria-current",
    "step",
  );
  await page.keyboard.press("ArrowRight");
  await expect(puzzleStart).toHaveAttribute("aria-current", "step");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowUp");
  await expect(goToStart).toBeDisabled();
  await page.keyboard.press("ArrowDown");
  await expect(lastPuzzleMove).toHaveAttribute("aria-current", "step");
  await puzzleStart.click();
  await page.keyboard.press("ArrowDown");
  await expect(choices.getByRole("button", { name: /Nf3/ })).not.toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(puzzleStart).toHaveAttribute("aria-current", "step");
  await expect(tree.getByRole("button", { name: /d4\?/ })).toBeVisible();
  await tree.getByRole("button", { name: /Nc3/ }).click();
  await expect(tree.getByRole("button", { name: /Nc3/ })).toHaveAttribute("aria-current", "step");

  await tree.getByRole("button", { name: "1. e4", exact: true }).click();
  await playMove(page, "c7c5");
  const gameOnlyMove = tree.getByRole("button", { name: /c5/ });
  await expect(gameOnlyMove).toHaveAttribute("aria-current", "step");
  await firstPuzzleMove.click();
  await playMove(page, "d7d5");
  const otherPuzzleCustomMove = tree.getByRole("button", { name: /d5/ });
  await expect(otherPuzzleCustomMove).toHaveAttribute("aria-current", "step");

  await page.keyboard.press("g");
  await expect(review).toBeVisible();
  await expect(puzzleStart).toHaveCount(0);
  await expect(otherPuzzleCustomMove).toHaveAttribute("aria-current", "step");
  await expect(puzzleCustomMove).toBeVisible();
  await expect(gameOnlyMove).toHaveCount(0);
  await review.click();
  await expect(otherPuzzleCustomMove).toHaveAttribute("aria-current", "step");
  await expect(gameOnlyMove).toBeVisible();
});

test("canceling a puzzle draft restores analysis on the originating puzzle page", async ({
  page,
}) => {
  await mockPuzzle(page);
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user: { username: PUZZLE_ADMIN_USERNAME } } }),
  );
  const grading = {
    runId: null,
    graded: false,
    availableAt: "2099-01-01T00:00:00Z",
    permanent: false,
    hasAttempted: true,
    hasSolved: false,
    misses: 0,
    color: "green",
  };
  await page.route("**/api/puzzles/progress", (route) =>
    route.fulfill({
      json:
        route.request().postDataJSON().action === "gradingState"
          ? grading
          : { grading, coinDelta: 0, rated: false, graded: false, ratingEvent: null },
    }),
  );
  await page.route("**/api/puzzles/submit", (route) => route.fulfill({ json: { puzzleId: null } }));

  for (const path of ["/solve/102", "/admin/puzzle-test/102"]) {
    await page.goto(path);
    await playMove(page, "g1f3");
    const tree = page.getByRole("list", { name: "Analysis variations" });
    await tree.getByRole("button", { name: /Nf3/ }).click();
    await playMove(page, "g8f6");
    const customMove = tree.getByRole("button", { name: /Nf6/ });
    await expect(customMove).toHaveAttribute("aria-current", "step");

    await page.getByRole("button", { name: /^(Create|Submit) puzzle$/ }).click();
    await page
      .getByRole("form", { name: "Puzzle draft" })
      .getByRole("button", { name: "Cancel", exact: true })
      .click();

    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(customMove).toHaveAttribute("aria-current", "step");
  }
});

test("puzzle analysis uses saved evaluations and shares the resizable explorer in game moves", async ({
  page,
}) => {
  const gameId = "sourceGame";
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user: { username: PUZZLE_ADMIN_USERNAME } } }),
  );
  await mockPuzzle(page, { gameId });
  const gameRequests: unknown[] = [];
  await page.route("**/api/game-analysis", (route) => {
    gameRequests.push(route.request().postDataJSON());
    const counts = { best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
    return route.fulfill({
      json: {
        analysis: {
          gameId,
          status: "ready",
          requestedBy: "analyst",
          totalPositions: 1,
          completedPositions: 1,
          queuedPositions: 0,
          cost: 0,
          error: null,
          createdAt: "2026-11-01T00:00:00Z",
          updatedAt: "2026-11-01T00:00:00Z",
          completedAt: "2026-11-01T00:00:00Z",
          result: {
            positions: [
              {
                fen: puzzleFen,
                key: "source-position",
                status: "UNKNOWN",
                closure: null,
                score: 272,
                point: null,
                bestMove: "g1f3",
                budgetNodes: null,
                variationPlies: 5,
                lines: [
                  { move: "g1f3", cp: 272, mate: null, depth: 27, nodes: null, pv: ["g1f3"] },
                ],
              },
            ],
            assessments: [],
            evaluations: [272],
            whiteCounts: counts,
            blackCounts: counts,
          },
        },
      },
    });
  });
  const explorerRequests: string[] = [];
  await page.route("**/api/opening-explorer?**", (route) => {
    explorerRequests.push(new URL(route.request().url()).searchParams.get("fen") ?? "");
    return route.fulfill({
      json: {
        moves: [
          { uci: "b1c3", games: 10, whiteWins: 5, draws: 0, blackWins: 5, avgOpponentRating: null },
        ],
        recentGames: [],
      },
    });
  });

  await page.goto("/admin/puzzle-test/102");
  await expect(page.locator("cg-board")).toBeVisible();
  const open = page.getByRole("button", { name: "Show opening explorer" });
  await page.keyboard.press("e");
  await expect(open).toHaveCount(0);
  expect(gameRequests).toEqual([]);
  expect(explorerRequests).toEqual([]);

  await playMove(page, "g1f3");
  await expect(page.getByRole("button", { name: "Game moves", exact: true })).toBeVisible();
  await page.keyboard.press("e");
  await expect(open).toHaveCount(0);
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("button", { name: "Go to start" })).toBeDisabled();
  const engineSettings = page.getByRole("button", { name: "Engine settings" });
  const lineCount = page.getByRole("slider", { name: "Multiple lines" });
  await engineSettings.click();
  await lineCount.press("Home");
  await expect(lineCount).toHaveValue("1");
  await engineSettings.click();
  await page.getByRole("button", { name: "Toggle position analysis" }).click();
  await expect(page.getByRole("button", { name: "Game moves", exact: true })).toBeVisible();
  const evaluation = page
    .getByRole("region", { name: "Position analysis lines" })
    .getByLabel(/Evaluation \+2\.7.*Nf3/);
  await expect(evaluation).toBeVisible();
  expect(gameRequests).toEqual([{ action: "status", gameId }]);
  expect(explorerRequests).toEqual([]);

  await page.keyboard.press("g");
  await expect(page.getByRole("button", { name: "Back to puzzle moves" })).toBeVisible();
  await expect(open).toHaveAttribute("aria-pressed", "false");
  const analysisPane = page.getByRole("region", { name: "Puzzle analysis", exact: true });
  const toolbar = analysisPane.getByLabel("Move navigation");
  await expect
    .poll(async () => {
      const [pane, board] = await Promise.all([
        analysisPane.boundingBox(),
        page.locator(".boardFrame").boundingBox(),
      ]);
      return pane && board ? Math.abs(pane.y + pane.height - board.y - board.height) : Infinity;
    })
    .toBeLessThanOrEqual(2);
  await page.keyboard.press("e");
  const explorer = page.getByRole("region", { name: "Opening explorer", exact: true });
  const move = explorer.getByRole("button", { name: "Play Nc3", exact: true });
  await expect(move).toBeVisible();
  const separator = explorer.getByRole("separator", { name: "Resize moves and opening explorer" });
  const handle = await separator.boundingBox();
  if (!handle) throw new Error("Explorer resize handle missing");
  const handleX = handle.x + handle.width / 2;
  const handleY = handle.y + handle.height / 2;
  await page.mouse.move(handleX, handleY);
  await page.mouse.down();
  await page.mouse.move(handleX, handleY - 48, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => (await separator.boundingBox())?.y ?? handle.y)
    .toBeLessThan(handle.y);
  await expect
    .poll(async () => {
      const [results, controls] = await Promise.all([
        explorer.boundingBox(),
        toolbar.boundingBox(),
      ]);
      return Boolean(results && controls && results.y + results.height <= controls.y + 1);
    })
    .toBe(true);
  await expect(explorer.getByRole("tab", { name: "General", exact: true })).toBeVisible();
  const settings = explorer.getByRole("button", { name: "Opening explorer settings" });
  await settings.click();
  await expect(explorer.getByRole("button", { name: "Blitz", exact: true })).toBeVisible();
  await explorer.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(move).toBeVisible();
  await page.getByRole("button", { name: "Hide opening explorer" }).click();
  await expect(explorer).toHaveCount(0);
  await open.click();
  await expect(move).toBeVisible();
  expect(explorerRequests).toEqual([puzzleFen]);
  await page.keyboard.press("1");
  await expect(
    page.getByRole("list", { name: "Analysis variations" }).getByRole("button", { name: /Nc3/ }),
  ).toHaveAttribute("aria-current", "step");
  await page.keyboard.press("g");
  await expect(explorer).toHaveCount(0);
  await expect(open).toHaveCount(0);

  await page.keyboard.press("g");
  await explorer.getByRole("tab", { name: /Player as white/ }).click();
  await explorer.getByRole("button", { name: "Choose player" }).click();
  const playerPicker = page.getByRole("dialog", { name: "Choose player" });
  await page.route("**/api/opening-players", (route) =>
    route.fulfill({ json: { players: ["ExplorerPlayer"] } }),
  );
  await playerPicker.getByRole("combobox", { name: "Search by username" }).fill("explor");
  await playerPicker.getByRole("option", { name: "ExplorerPlayer" }).click();
  const playerTab = explorer.getByRole("tab", { name: /ExplorerPlayer as white/ });
  await expect(playerTab).toHaveAttribute("aria-selected", "true");

  await page.reload();
  await expect(explorer).toHaveCount(0);
  await playMove(page, "g1f3");
  await expect(explorer).toHaveCount(0);
  await engineSettings.click();
  await expect(lineCount).toHaveValue("1");
  await engineSettings.click();
  await page.getByRole("button", { name: "Game moves", exact: true }).click();
  await expect(playerTab).toHaveAttribute("aria-selected", "true");
});

test("mobile Puzzle Test offers game review after solving standalone puzzles", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user: { username: PUZZLE_ADMIN_USERNAME } } }),
  );
  await page.route("**/api/opening-explorer?**", (route) =>
    route.fulfill({ json: { moves: [], recentGames: [] } }),
  );
  await page.route("**/api/game-analysis", (route) => route.fulfill({ json: { analysis: null } }));
  await mockPuzzle(page, { gameId: "sourceGame", gameStartMove: 15 });
  await page.goto("/admin/puzzle-test/102");

  const review = page.getByRole("button", { name: "Game moves", exact: true });
  const solve = async () => {
    await expect(review).toHaveCount(0);
    await playMove(page, "g1f3");
  };

  await solve();
  await expect(page.getByRole("tab", { name: "Solution" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(review).toBeVisible();
  await page.keyboard.press("e");
  const explorer = page.getByRole("region", { name: "Opening explorer", exact: true });
  await expect(explorer).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show opening explorer" })).toHaveCount(0);
  await review.click();
  await expect(page.getByRole("tab", { name: /Solution/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("button", { name: "e5 Puzzle start" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show opening explorer" })).toBeVisible();
  await page.keyboard.press("e");
  await expect(explorer).toBeVisible();
  await page.getByRole("button", { name: "Back to puzzle moves" }).click();
  await expect(review).toBeVisible();
  await expect(explorer).toHaveCount(0);

  await mockPuzzle(page, { puzzleSetId: 1 });
  await page.reload();
  await solve();
  await expect(page.getByRole("tab", { name: /Solution/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    page.getByRole("list", { name: "Analysis variations" }).getByRole("button", { name: /Nf3/ }),
  ).toBeVisible();
  await expect(review).toBeVisible();

  await page.route("**/api/public-data?resource=puzzle-*", (route) =>
    route.fulfill({ json: { rows: [{ id: 102, puzzle_set_id: 1, puzzle_set: { id: 1 } }] } }),
  );
  await page.route("**/api/puzzles/progress", (route) =>
    route.fulfill({
      json: {
        runId: null,
        graded: false,
        availableAt: null,
        permanent: false,
        hasAttempted: true,
        hasSolved: true,
        lastSolvedAt: new Date().toISOString(),
        misses: 0,
        color: "green",
      },
    }),
  );
  await page.goto("/solve/set/1/102");
  await expect(page.getByRole("tab", { name: "Stats" })).toBeVisible();
  await expect(review).toHaveCount(0);
  await page.keyboard.press("g");
  await expect(page.getByRole("button", { name: "Back to puzzle moves" })).toHaveCount(0);
});
