import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";

const playMove = async (page: Page, uci: string, side: "black" | "white" = "black") => {
  const board = page.locator("cg-board");
  await expect(board).toBeVisible();
  const bounds = await board.boundingBox();
  if (!bounds) throw new Error("Puzzle board missing");
  for (const square of [uci.slice(0, 2), uci.slice(2, 4)]) {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]);
    const x = side === "white" ? file + 0.5 : 7.5 - file;
    const y = side === "white" ? 8.5 - rank : rank - 0.5;
    await page.mouse.click(bounds.x + (x * bounds.width) / 8, bounds.y + (y * bounds.height) / 8);
  }
};

test("a graded run survives reload, retries a failed save, and requires confirmed resignation", async ({
  page,
}) => {
  const runId = "bf6cd63f-c399-4d3c-905c-04ab563e8949";
  const requests: Array<{
    attempt: { id: string; runId: string | null; resigned?: boolean; pgn: string };
  }> = [];
  let misses = 0;
  let ended = false;
  let failedOnce = false;
  let finishResignation: () => void = () => undefined;
  const pendingResignation = new Promise<void>((resolve) => {
    finishResignation = resolve;
  });
  const grading = () => ({
    runId: misses && !ended ? runId : null,
    graded: !ended,
    availableAt: ended ? "2099-01-01T00:00:00Z" : null,
    permanent: false,
    hasAttempted: misses > 0,
    hasSolved: false,
    misses: ended ? 0 : misses,
    color: misses ? "red" : null,
  });
  await page.route("**/api/puzzles/play", (route) =>
    route.fulfill({
      json: {
        puzzles: [
          {
            id: 102,
            author: "another-player",
            fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
            solution: "1... e5 2. Nf3 Nc6",
          },
        ],
      },
    }),
  );
  await page.route("**/api/puzzles/progress", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "gradingState") return route.fulfill({ json: grading() });
    requests.push(body);
    if (misses === 1 && !body.attempt.resigned && !failedOnce) {
      failedOnce = true;
      return route.fulfill({ status: 503, json: { error: "Temporary interruption" } });
    }
    if (body.attempt.resigned) {
      await pendingResignation;
      ended = true;
    } else {
      misses += 1;
    }
    return route.fulfill({
      json: {
        coinDelta: ended ? 0 : -1.5 * Math.pow(0.5, misses - 1),
        rated: requests.length === 1,
        graded: true,
        unratedUntil: grading().availableAt,
        ratingEvent: null,
        grading: grading(),
      },
    });
  });
  await page.route("**/__e2e_supabase/rest/v1/puzzle_progress?**", (route) =>
    route.fulfill({
      json: misses
        ? [
            {
              username: "e2e-player",
              puzzle_id: "102",
              first_attempt_at: "2026-07-09T09:55:47Z",
              first_attempt_duration_ms: 65000,
              puzzle_correct: false,
              rated: true,
              incorrect_move: "1... a6",
              has_solved: false,
              attempt_color: "red",
            },
            {
              username: "recovered-player",
              puzzle_id: "102",
              first_attempt_at: "2026-03-01T12:00:00Z",
              first_attempt_duration_ms: 42000,
              puzzle_correct: false,
              rated: true,
              incorrect_move: "1... h6",
              has_solved: true,
              attempt_color: "yellow",
            },
          ]
        : [],
    }),
  );

  await page.goto("/solve/102");
  await expect(page.locator("cg-board")).toBeVisible();
  await expect(page.getByRole("button", { name: "Resign and reveal the solution" })).toHaveCount(0);
  await expect(page.getByText("Graded", { exact: true })).toHaveCount(0);
  await playMove(page, "a7a6");
  await expect.poll(() => requests.length).toBe(1);
  await expect(page.getByRole("button", { name: "Resign and reveal the solution" })).toBeEnabled();
  await expect(page.getByText("Graded", { exact: true })).toHaveCount(0);

  await expect(page.getByRole("tab", { name: "Other attempts", exact: true })).toBeDisabled();
  await page.reload();
  await expect(page.getByText("Graded", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Resign and reveal the solution" })).toBeEnabled();
  await playMove(page, "b7b6");
  await expect.poll(() => requests.length).toBe(3);
  expect(requests[1]?.attempt.id).toBe(requests[2]?.attempt.id);
  expect(requests[2]?.attempt.runId).toBe(runId);
  expect(requests[2]?.attempt.pgn).toContain("b6");

  await page.getByRole("button", { name: "Resign and reveal the solution" }).click();
  const confirm = page.getByRole("button", { name: "Confirm resignation" });
  await expect(confirm).toHaveAttribute("aria-pressed", "true");
  expect(requests).toHaveLength(3);
  await confirm.click();
  try {
    await expect(page.getByRole("button", { name: "Resigning…" })).toBeDisabled();
    await expect(page.getByRole("tab", { name: "Other attempts", exact: true })).toBeDisabled();
    await expect.poll(() => requests.length).toBe(4);
  } finally {
    finishResignation();
  }
  expect(requests[3]?.attempt.resigned).toBe(true);
  await page.getByRole("tab", { name: "Other attempts", exact: true }).click();
  await expect(page.getByLabel("Played 1... a6")).toBeVisible();
  await expect(page.getByLabel("Attempt time 1:05")).toBeVisible();
  const recovered = page.getByRole("listitem").filter({
    has: page.getByRole("link", { name: "recovered-player", exact: true }),
  });
  await expect(recovered.getByLabel("Played 1... h6")).toBeVisible();
  await expect(recovered.getByLabel("Attempt time 0:42")).toBeVisible();
  const indicator = recovered.getByLabel("Solved on the second try", { exact: true });
  await expect(indicator).toHaveAttribute("title", "Solved on the second try");
});

test("solving after a mistake earns coins while the first move and time stay in Other Attempts", async ({
  page,
}) => {
  const runId = "bf6cd63f-c399-4d3c-905c-04ab563e8949";
  let finishSolve: () => void = () => undefined;
  const pendingSolve = new Promise<void>((resolve) => {
    finishSolve = resolve;
  });
  const requests: Array<{
    puzzleCorrect: boolean;
    attempt: { runId: string | null; pgn: string };
  }> = [];
  let solved = false;
  const grading = () => ({
    runId: requests.length && !solved ? runId : null,
    graded: !solved,
    availableAt: solved ? "2099-01-01T00:00:00Z" : null,
    permanent: false,
    hasAttempted: requests.length > 0,
    hasSolved: solved,
    misses: requests.length && !solved ? 1 : 0,
    color: requests.length ? (solved ? "yellow" : "red") : null,
  });
  await page.route("**/api/puzzles/play", (route) =>
    route.fulfill({
      json: {
        puzzles: [
          {
            id: 102,
            author: "another-player",
            fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
            solution: "1... e5 2. Nf3 Nc6",
            explanation: "Play e5 followed by Nc6.",
          },
        ],
      },
    }),
  );
  await page.route("**/api/puzzles/progress", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "gradingState") return route.fulfill({ json: grading() });
    requests.push(body);
    solved = body.puzzleCorrect;
    if (solved) await pendingSolve;
    return route.fulfill({
      json: {
        coinDelta: solved ? 1.5 : -1.5,
        rated: !solved,
        graded: true,
        ratingEvent: null,
        unratedUntil: grading().availableAt,
        grading: grading(),
      },
    });
  });
  await page.route("**/__e2e_supabase/rest/v1/puzzle_progress?**", (route) =>
    route.fulfill({
      json: requests.length
        ? [
            {
              username: "e2e-player",
              puzzle_id: "102",
              first_attempt_at: "2026-07-09T09:55:47Z",
              first_attempt_duration_ms: 30000,
              puzzle_correct: false,
              rated: true,
              incorrect_move: "1... a6",
              has_solved: solved,
              attempt_color: solved ? "yellow" : "red",
            },
          ]
        : [],
    }),
  );
  await page.goto("/solve/102");
  await expect(page.locator("cg-board")).toBeVisible();
  const draftButton = page.getByRole("button", { name: "Submit puzzle", exact: true });
  const analysis = page.getByRole("region", { name: "Puzzle analysis" });
  await expect(draftButton).toHaveCount(0);
  await playMove(page, "a7a6");
  await expect(page.getByText("-1.5 coins", { exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Explanation", exact: true })).toBeDisabled();
  await expect(page.getByRole("tab", { name: "Other attempts", exact: true })).toBeDisabled();
  await expect(page.getByText("Play e5 followed by Nc6.")).toHaveCount(0);
  await expect(analysis.getByRole("button", { name: /e5|Nc6/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Resign and reveal the solution" })).toBeEnabled();
  await playMove(page, "e7e5");
  await expect(
    page.getByRole("region", { name: "Puzzle analysis" }).getByRole("button", { name: /Nf3/ }),
  ).toHaveAttribute("aria-current", "step");
  await playMove(page, "b8c6");
  const analysisMove = analysis.getByRole("button", { name: /c3/ });
  try {
    await expect.poll(() => requests.length).toBe(2);
    await analysis.getByRole("button", { name: /e5/ }).click();
    await playMove(page, "c2c3");
    await expect(analysisMove).toHaveAttribute("aria-current", "step");
  } finally {
    finishSolve();
  }
  await expect(page.getByText("+1.5 coins", { exact: true })).toBeVisible();
  await expect(analysisMove).toHaveAttribute("aria-current", "step");
  await expect(page.getByText(/^Ungraded for/)).toHaveCount(0);
  expect(requests).toHaveLength(2);
  expect(requests[0]?.puzzleCorrect).toBe(false);
  expect(requests[1]?.puzzleCorrect).toBe(true);
  expect(requests[1]?.attempt.runId).toBe(runId);
  expect(requests[1]?.attempt.pgn).toContain("Nc6");
  await expect(page.getByRole("tab", { name: "Explanation", exact: true })).toBeEnabled();
  await page.getByRole("tab", { name: "Other attempts", exact: true }).click();
  await expect(page.getByLabel("Played 1... a6")).toBeVisible();
  await expect(page.getByLabel("Attempt time 0:30")).toBeVisible();
  await expect(page.getByLabel("Solved on the second try", { exact: true })).toBeVisible();

  await analysis.getByRole("button", { name: /e5/ }).click();
  await playMove(page, "d2d4");
  await expect(analysis.getByRole("button", { name: /d4/ })).toHaveAttribute(
    "aria-current",
    "step",
  );
  await draftButton.click();
  const draft = page.getByRole("form", { name: "Puzzle draft" });
  await expect(draft).toBeVisible();
  await expect(page.getByRole("textbox", { name: "FEN", exact: true })).toHaveValue(
    "rnbqkbnr/pppp1ppp/8/4p3/3PP3/8/PPP2PPP/RNBQKBNR b KQkq - 0 2",
  );
  const pgn = page.getByRole("textbox", { name: "PGN", exact: true });
  await expect(pgn).toHaveValue("");
  await pgn.fill("2... Nc6");
  await pgn.press("Enter");
  await page.route("**/api/puzzles/submit", (route) =>
    route.fulfill({ json: { destination: "review", puzzle: { id: 103 } } }),
  );
  const request = page.waitForRequest(
    (request) =>
      request.url().endsWith("/api/puzzles/submit") && Boolean(request.postDataJSON()?.solution),
  );
  await draft.getByRole("button", { name: "Submit puzzle", exact: true }).click();
  expect((await request).postDataJSON()).toMatchObject({
    positionMoves: ["e5", "d4"],
    solution: "2... Nc6 *",
  });
  await expect(draft).toBeHidden();
  await expect(page).toHaveURL(/\/solve\/102$/);
  await expect(page.getByText("Puzzle submitted for review.", { exact: true })).toBeVisible();
  await expect(draftButton).toBeVisible();
  await expect(analysis.getByRole("button", { name: /d4/ })).toHaveAttribute(
    "aria-current",
    "step",
  );
  await expect(analysis.getByRole("button", { name: /c3/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Other attempts", exact: true })).toBeEnabled();
  expect(requests).toHaveLength(2);
});

test("a previously solved puzzle permits confirmed resignation before a move", async ({ page }) => {
  const writes: Array<{ puzzleCorrect: boolean; attempt: { resigned?: boolean } }> = [];
  let availableAt = "2099-01-01T00:00:00Z";
  const state = () => ({
    runId: null,
    graded: false,
    availableAt,
    permanent: false,
    hasAttempted: true,
    hasSolved: true,
    misses: 0,
    color: "green",
  });
  await page.route("**/api/puzzles/progress", (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "gradingState") return route.fulfill({ json: state() });
    writes.push(body);
    availableAt = "2099-02-01T00:00:00Z";
    return route.fulfill({
      json: {
        coinDelta: 0,
        rated: false,
        graded: false,
        ratingEvent: null,
        unratedUntil: availableAt,
        grading: state(),
      },
    });
  });
  await page.route("**/__e2e_supabase/rest/v1/puzzle_progress?**", (route) =>
    route.fulfill({
      json: [
        {
          username: "e2e-player",
          puzzle_id: "102",
          first_attempt_at: "2026-03-01T00:00:00Z",
          first_attempt_duration_ms: 42000,
          puzzle_correct: true,
          has_solved: true,
          rated: true,
          correct_move: "1... e5",
          incorrect_move: null,
          attempt_color: "green",
          grading_available_at: availableAt,
        },
      ],
    }),
  );
  await page.goto("/solve/102");
  const resign = page.getByRole("button", { name: "Resign and reveal the solution" });
  await expect(resign).toBeEnabled();
  await expect(page.getByRole("tab", { name: "Other attempts", exact: true })).toBeDisabled();
  const eligibility = page.getByText(/^Ungraded for/);
  await expect(eligibility).toHaveAttribute("aria-description", /Graded attempts/);
  await resign.click();
  expect(writes).toHaveLength(0);
  await page.getByRole("button", { name: "Confirm resignation" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]?.attempt.resigned).toBe(true);
  expect(writes[0]?.puzzleCorrect).toBe(false);
  await expect(page.getByRole("tab", { name: "Other attempts", exact: true })).toBeEnabled();
  await expect(eligibility).toHaveCount(0);
  await page.reload();
  await expect(eligibility).toBeVisible();
});

test("opening set shares its catalog with the solver and records the final move without rewards", async ({
  page,
}) => {
  const setId = 2102;
  const introId = 3000;
  const initialFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const puzzleSet = { id: setId, event_name: "Nf3 e4: Na6 defense" };
  const catalogRow = {
    id: introId,
    opening_intro_set_id: setId,
    puzzle_set_id: setId,
    puzzle_set: puzzleSet,
  };
  const catalogCalls: string[] = [];
  const playCalls: { activePuzzleId: number | null; setId?: string }[] = [];
  const attempts: { puzzleCorrect: boolean; attempt: { pgn: string } }[] = [];
  const grading = () => ({
    runId: null,
    graded: true,
    availableAt: null,
    permanent: false,
    hasAttempted: attempts.length > 0,
    hasSolved: attempts.length > 0,
    misses: 0,
    color: attempts.length > 0 ? "green" : null,
  });
  await page.route("**/api/public-data?resource=puzzle-*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    catalogCalls.push(query.toString());
    return route.fulfill({
      json: {
        rows: [
          { id: 120, puzzle_set_id: setId, puzzle_set: puzzleSet },
          ...(query.get("openingIntros") === "1" ? [catalogRow] : []),
        ],
      },
    });
  });
  await page.route("**/api/puzzles/play", (route) => {
    playCalls.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        puzzles: [
          {
            ...catalogRow,
            fen: initialFen,
            solution: "1. Nf3 f6 2. e4 d5 3. Nc3 Bg4 4. d4 Na6",
          },
        ],
      },
    });
  });
  await page.route("**/api/puzzles/progress", (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "gradingState") return route.fulfill({ json: grading() });
    attempts.push(body);
    return route.fulfill({
      json: {
        coinDelta: 0,
        rated: false,
        graded: true,
        ratingEvent: null,
        unratedUntil: null,
        grading: grading(),
      },
    });
  });

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/solve/sets?filter=openings");
  const start = page.getByRole("link", { name: "Start set" });
  await expect(start).toHaveAttribute("href", `/solve/set/${setId}/${introId}`);
  await start.click();
  await expect(page.getByRole("heading", { name: "Opening intro" })).toBeVisible();
  await expect(page.getByText("No coins or rating", { exact: true })).toBeVisible();
  await expect(page.locator(".orientation-white cg-board")).toBeVisible();
  const analysis = page.getByRole("region", { name: "Puzzle analysis" });
  for (const [move, reply] of [
    ["g1f3", "f6"],
    ["e2e4", "d5"],
    ["b1c3", "Bg4"],
  ] as const) {
    await playMove(page, move, "white");
    await expect(analysis.getByRole("button", { name: new RegExp(reply) })).toHaveAttribute(
      "aria-current",
      "step",
    );
  }
  expect(attempts).toHaveLength(0);
  await playMove(page, "d2d4", "white");
  await expect.poll(() => attempts.length).toBe(1);
  expect(attempts[0]).toMatchObject({ puzzleCorrect: true });
  expect(attempts[0]?.attempt.pgn).toContain("Na6");
  await expect(page.getByRole("tab", { name: "Other attempts", exact: true })).toBeEnabled();
  await expect(page.getByRole("region", { name: "Comments", exact: true })).toBeVisible();
  expect(catalogCalls).toEqual(["resource=puzzle-catalog&openingIntros=1"]);
  expect(playCalls.filter((call) => call.activePuzzleId === introId)).toEqual([
    expect.objectContaining({ setId: String(setId) }),
  ]);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".mobilePuzzleMeta").getByText("Opening intro")).toBeVisible();
  await expect(page.locator(".mobilePuzzleMeta").getByText("No coins or rating")).toBeVisible();
});
