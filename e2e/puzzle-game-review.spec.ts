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
  await page.route("**/api/puzzles/progress", (route) =>
    route.fulfill({
      json:
        route.request().postDataJSON().action === "gradingState"
          ? grading
          : { grading, coinDelta: 0, rated: false, graded: false, ratingEvent: null },
    }),
  );

  await page.goto("/solve/102");
  await expect(page.locator("cg-board")).toBeVisible();
  const played = page.getByLabel("Played moves");
  const tree = played.getByRole("list", { name: "Analysis variations" });
  const review = page.getByRole("button", { name: "Game moves", exact: true });
  const back = page.getByRole("button", { name: "Back to puzzle moves" });
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
    await page.keyboard.press(key);
  }
  await expect(review).toHaveCount(0);
  await expect(back).toHaveCount(0);
  await expect(tree).toHaveCount(0);
  await page.getByRole("button", { name: "Resign and reveal the solution" }).click();
  await expect(review).toHaveCount(0);
  await page.getByRole("button", { name: "Confirm resignation" }).click();

  const firstPuzzleMove = tree.getByRole("button", { name: "2. Nf3", exact: true });
  const lastPuzzleMove = tree.getByRole("button", { name: "2... Nc6", exact: true });
  const goToStart = played.getByRole("button", { name: "Go to start" });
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

  await review.click();
  await expect(back).toBeVisible();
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

  await back.click();
  await expect(review).toBeVisible();
  await expect(puzzleStart).toHaveCount(0);
  await expect(otherPuzzleCustomMove).toHaveAttribute("aria-current", "step");
  await expect(puzzleCustomMove).toBeVisible();
  await expect(gameOnlyMove).toHaveCount(0);
  await review.click();
  await expect(otherPuzzleCustomMove).toHaveAttribute("aria-current", "step");
  await expect(gameOnlyMove).toBeVisible();
});

test("mobile Puzzle Test offers game review after solving standalone puzzles", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user: { username: PUZZLE_ADMIN_USERNAME } } }),
  );
  await mockPuzzle(page);
  await page.goto("/admin/puzzle-test/102");

  const review = page.getByRole("button", { name: "Game moves", exact: true });
  const solve = async () => {
    await expect(review).toHaveCount(0);
    await playMove(page, "g1f3");
  };

  await solve();
  await expect(page.getByRole("tab", { name: "Explain" })).toHaveAttribute("aria-selected", "true");
  await review.click();
  await expect(page.getByRole("tab", { name: /Solution/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("button", { name: "e5 Puzzle start" })).toBeVisible();
  await page.getByRole("button", { name: "Back to puzzle moves" }).click();
  await expect(review).toBeVisible();

  await mockPuzzle(page, { puzzleSetId: 1 });
  await page.reload();
  await solve();
  await expect(page.getByRole("tab", { name: "Explain" })).toHaveAttribute("aria-selected", "true");
  await expect(review).toHaveCount(0);
  await page.getByRole("tab", { name: /Solution/ }).click();
  await expect(
    page.getByRole("list", { name: "Analysis variations" }).getByRole("button", { name: /Nf3/ }),
  ).toBeVisible();
  await expect(review).toHaveCount(0);
});
