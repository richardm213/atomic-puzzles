import { expect, test } from "./fixtures";

test("standard analysis uses ordinary chess rules, variant navigation and the Masters database", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "atomic-puzzles.standard-analysis.engine",
      JSON.stringify({
        enabled: false,
        network: "small",
        threads: 1,
        hashMiB: 64,
        lineCount: 3,
        seconds: 15,
      }),
    );
  });
  await page.route("https://explorer.lichess.ovh/masters?**", (route) => {
    const play = new URL(route.request().url()).searchParams.get("play");
    return route.fulfill({
      json: {
        white: 10,
        draws: 5,
        black: 5,
        opening: play === "e2e4" ? { eco: "B00", name: "King’s Pawn Game" } : null,
        moves: [{ uci: play ? "e7e5" : "e2e4", white: 10, draws: 5, black: 5 }],
      },
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await page.goto("/analysis");
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("combobox", { name: "Variant" }).selectOption({ label: "Standard" });
  await expect(page).toHaveURL(/\/analysis\/standard$/);
  await expect(page.getByRole("region", { name: "Masters opening database" })).toHaveCount(0);
  await page.getByRole("button", { name: "Show Masters database" }).click();
  await page.getByRole("button", { name: "Play e4", exact: true }).click();
  const fen = page.getByRole("textbox", { name: "FEN", exact: true });
  const pgn = page.getByRole("textbox", { name: "PGN", exact: true });
  await expect(fen).toHaveValue("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1");
  await expect(page.getByText("B00 · King’s Pawn Game")).toBeVisible();
  await page.route("**/api/standard-explorer?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const uci =
      params.get("player") === "seaside_tiramisu" && params.get("speed") === "blitz"
        ? "d7d5"
        : params.get("player") === "MassterofMayhem" && params.get("color") === "black"
          ? "e7e6"
          : "c7c5";
    return route.fulfill({
      json: { moves: [{ uci, whiteWins: 60, draws: 15, blackWins: 25, games: 100 }] },
    });
  });
  await page.getByRole("tab", { name: "Lichess", exact: true }).click();
  await expect(page.getByRole("button", { name: "Play c5", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Opening explorer settings", exact: true }).click();
  await page.getByRole("combobox", { name: "Games", exact: true }).selectOption("MassterofMayhem");
  await page.getByRole("button", { name: "Opening explorer settings", exact: true }).click();
  await page.getByLabel("Player color").selectOption("black");
  await expect(page.getByRole("button", { name: "Play e6", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Opening explorer settings", exact: true }).click();
  await page.getByRole("combobox", { name: "Games", exact: true }).selectOption("seaside_tiramisu");
  await page.getByRole("button", { name: "Opening explorer settings", exact: true }).click();
  await page.getByLabel("Time control").selectOption("blitz");
  await expect(page.getByRole("button", { name: "Play d5", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Masters" }).click();
  await expect(page.getByRole("button", { name: "Play e5", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Hide Masters database" }).click();

  const importPgn = async (text: string) => {
    await pgn.fill(text);
    await pgn.press("Enter");
  };
  await importPgn("1. e4 d5 2. exd5 (2. Nc3)");
  await expect(fen).toHaveValue("rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2");
  await page.getByRole("button", { name: /Nc3$/ }).click();
  await expect(fen).toHaveValue("rnbqkbnr/ppp1pppp/8/3p4/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 1 2");
  await page.keyboard.press("ArrowLeft");
  await expect(fen).toHaveValue(/^rnbqkbnr\/ppp1pppp\/8\/3p4\/4P3\/8\/PPPP1PPP\/RNBQKBNR w /);

  await importPgn("1. e4 e5 (1... c5 2. Nf3 (2. Nc3) (2. d4)) 2. Nf3");
  await page.getByRole("button", { name: "1. e4", exact: true }).click();
  const choices = page.getByRole("group", { name: "Choose continuation" });
  await expect(choices).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(choices.getByRole("button", { name: /c5$/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await page.keyboard.press("ArrowRight");
  await expect(choices.getByRole("button", { name: /Nf3$/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(choices.getByRole("button", { name: /d4$/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await page.keyboard.press("ArrowRight");
  const tree = page.getByRole("list", { name: "Analysis variations" });
  await expect(tree.locator("button[aria-current=step]")).toHaveText(/d4/);
  await page.keyboard.press("ArrowLeft");
  await expect(choices.getByRole("button", { name: /Nf3$/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await page.keyboard.press("ArrowRight");
  await expect(tree.locator("button[aria-current=step]")).toHaveText(/Nf3/);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(choices.getByRole("button", { name: /e5$/ })).toHaveAttribute(
    "aria-current",
    "true",
  );

  await importPgn('[SetUp "1"]\n[FEN "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1"]\n\n1. O-O O-O-O');
  await expect(fen).toHaveValue("2kr3r/8/8/8/8/8/8/R4RK1 w - - 2 2");
  await importPgn('[SetUp "1"]\n[FEN "1r5k/P7/8/8/8/8/8/7K w - - 0 1"]\n\n1. axb8=N');
  await expect(fen).toHaveValue("1N5k/8/8/8/8/8/8/7K b - - 0 1");
  await expect(page.getByRole("button", { name: /axb8=N/ })).toBeVisible();
  await expect(pgn).toHaveValue(/axb8=N/);
  await expect(page.getByRole("link", { name: "View on AtomicDB" })).toHaveCount(0);
});

test("standard practice plays Masters replies and chooses an unplayed alternative", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  await page.route("https://explorer.lichess.ovh/masters?**", (route) => {
    const play = new URL(route.request().url()).searchParams.get("play");
    const moves =
      play === "e2e4"
        ? [
            { uci: "d7d5", white: 100, draws: 0, black: 0 },
            { uci: "e7e5", white: 20, draws: 0, black: 0 },
          ]
        : !play
          ? [{ uci: "e2e4", white: 100, draws: 0, black: 0 }]
          : [];
    return route.fulfill({
      json: { white: 120, draws: 0, black: 0, moves },
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await page.goto("/practice");
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("combobox", { name: "Variant" }).selectOption({ label: "Standard" });
  await expect(page).toHaveURL(/\/practice\/standard$/);
  await expect(page.getByLabel("Standard practice board", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Start game", exact: true }).click();
  await page.getByRole("button", { name: "Play e4", exact: true }).click();
  const fen = page.getByRole("textbox", { name: "FEN", exact: true });
  await expect(fen).toHaveValue(/^rnbqkbnr\/ppp1pppp\/8\/3p4\/4P3\/8\/PPPP1PPP\/RNBQKBNR w /);
  await page.getByRole("button", { name: "Choose a different opponent move" }).click();
  await expect(fen).toHaveValue(/^rnbqkbnr\/pppp1ppp\/8\/4p3\/4P3\/8\/PPPP1PPP\/RNBQKBNR w /);
  await page.getByRole("button", { name: "Pause game", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume game" })).toBeVisible();
  await page.reload();
  await expect(fen).toHaveValue(/^rnbqkbnr\/pppp1ppp\/8\/4p3\/4P3\/8\/PPPP1PPP\/RNBQKBNR w /);
  await expect(page.getByRole("link", { name: "View on AtomicDB" })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/standard-explorer?**", (route) =>
    route.fulfill({
      json: { moves: [{ uci: "c7c5", whiteWins: 60, draws: 15, blackWins: 25, games: 100 }] },
    }),
  );
  await page.getByRole("tab", { name: "Lichess", exact: true }).click();
  await page.getByRole("button", { name: "Choose a different opponent move" }).click();
  await expect(fen).toHaveValue(/^rnbqkbnr\/pp1ppppp\/8\/2p5\/4P3\/8\/PPPP1PPP\/RNBQKBNR w /);
  await page.getByRole("button", { name: "Practice settings", exact: true }).click();
  await expect(page.getByRole("group", { name: "Database move selection" })).toBeVisible();
  await expect(page.getByLabel("Enable clock")).toBeVisible();
  await page.getByRole("combobox", { name: "Games", exact: true }).selectOption("seaside_tiramisu");
  await page.getByRole("button", { name: "Practice settings", exact: true }).click();
  await page.getByRole("combobox", { name: "Time control" }).selectOption("rapid");
  await expect(page.getByText("seaside_tiramisu · black · rapid")).toBeVisible();
});
