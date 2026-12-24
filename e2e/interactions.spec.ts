import { expect, test } from "./fixtures";

test("bracket dates default off, persist when enabled, and never hide upcoming schedules", async ({
  page,
}) => {
  await page.route("**/api/public-data?resource=tournament-bracket&**", (route) =>
    route.fulfill({
      json: {
        rows: [
          {
            id: "played-semi",
            tournament: "awc2026",
            bracket: "main",
            round: "Semifinals",
            order: 1,
            p1: "alpha",
            p2: "beta",
            s1: 6,
            s2: 2,
            played_on: "2026-10-15",
          },
          {
            id: "scheduled-semi",
            tournament: "awc2026",
            bracket: "main",
            round: "Semifinals",
            order: 2,
            p1: "gamma",
            p2: "delta",
            s1: 0,
            s2: 0,
            scheduled_at: "2099-11-08T19:00:00Z",
          },
        ],
      },
    }),
  );
  await page.goto("/tournaments/awc2026");
  const setting = page.getByRole("button", { name: "Show dates" });
  const playedDate = page.locator('time[datetime="2026-10-15"]');
  const schedule = page.locator('time[datetime="2099-11-08T19:00:00Z"]');
  await expect(setting).toHaveAttribute("aria-pressed", "false");
  await expect(playedDate).toHaveCount(0);
  await expect(schedule).toBeVisible();
  await setting.click();
  await expect(playedDate).toBeVisible();
  await page.reload();
  await expect(setting).toHaveAttribute("aria-pressed", "true");
  await expect(playedDate).toBeVisible();
  await setting.click();
  await expect(playedDate).toHaveCount(0);
  await expect(schedule).toBeVisible();
});

test("head-to-head search can filter a matchup by a fractional Ultrabullet clock", async ({
  page,
}) => {
  await page.route("**/api/archive-data?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("resource") !== "matches") return route.fallback();

    const mode = params.get("mode");
    const timeControl = mode === "ultrabullet" ? "0.25+0" : mode === "hyperbullet" ? "0.5+0" : null;
    const rows = timeControl
      ? [
          {
            match_id: `${mode}-match`,
            mode,
            player_1: params.get("pairA"),
            player_2: params.get("pairB"),
            start_ts: 1789000000,
            time_control: timeControl,
            source: "lobby",
            games: [`${mode},w,1,1`],
          },
        ]
      : [];
    return route.fulfill({ json: { rows, total: rows.length, hasNextPage: false } });
  });
  await page.goto("/h2h");
  await page.getByLabel("Player 1").fill("Alpha_Player");
  await page.getByLabel("Player 2").fill("Beta_Player");
  await page.getByRole("button", { name: "Compare" }).click();

  await expect(page).toHaveURL(/\/h2h\/alpha_player-vs-beta_player$/);
  const ultraMatch = page.getByRole("cell", { name: "0.25+0", exact: true });
  const hyperMatch = page.getByRole("cell", { name: "0.5+0", exact: true });
  await expect(ultraMatch).toBeVisible();
  await expect(hyperMatch).toBeVisible();
  await page.getByRole("combobox", { name: "Clock" }).selectOption("0.25+0");
  await expect(ultraMatch).toBeVisible();
  await expect(hyperMatch).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Ultra", exact: true }).uncheck();
  await expect(ultraMatch).toHaveCount(0);
});

test("puzzle next and previous controls update the route", async ({ page }) => {
  await page.goto("/solve/101");

  const previous = page.getByRole("button", { name: /Previous/ }).first();
  const next = page.getByRole("button", { name: /Next/ }).first();
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();

  await next.click();
  await expect(page).toHaveURL(/\/solve\/102$/);
  await expect(page.getByRole("button", { name: /Previous/ }).first()).toBeEnabled();
});

test("piece selection stays borderless and legal-move markers follow the site theme", async ({
  page,
}) => {
  const fen = "4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1";
  await page.goto(`/analysis/${encodeURIComponent(fen)}`);
  const board = page.locator("cg-board");
  await expect(board.locator("piece.white.pawn")).toBeVisible();
  const bounds = await board.boundingBox();
  if (!bounds) throw new Error("Analysis board is missing");
  await page.mouse.click(bounds.x + (bounds.width * 4.5) / 8, bounds.y + (bounds.height * 4.5) / 8);
  await expect(board.locator("square.selected")).toBeVisible();
  await expect(board.locator("square.move-dest:not(.oc)")).toBeVisible();
  await expect(board.locator("square.move-dest.oc")).toBeVisible();
  const markers = () =>
    board.evaluate((element) => {
      const selected = getComputedStyle(element.querySelector("square.selected")!);
      return {
        selected: selected.backgroundColor,
        outline: selected.boxShadow,
        move: getComputedStyle(element.querySelector("square.move-dest:not(.oc)")!).backgroundImage,
        capture: getComputedStyle(element.querySelector("square.move-dest.oc")!).backgroundImage,
      };
    });
  const baseline = await markers();
  expect(baseline.outline).toBe("none");
  expect(baseline.move).not.toBe("none");
  expect(baseline.capture).not.toBe("none");
  // Gemstone palettes share one recipe; Black has its own palette overrides.
  for (const palette of ["ruby", "black"]) {
    await page.evaluate((palette) => {
      const root = document.documentElement;
      root.dataset.palette = palette;
      root.toggleAttribute("data-gemstone-theme", palette === "ruby");
    }, palette);
    await expect.poll(async () => (await markers()).move).not.toBe(baseline.move);
    const themed = await markers();
    expect(themed.outline).toBe("none");
    expect(themed.move).not.toBe("none");
    expect(themed.capture).not.toBe("none");
    expect(themed.capture).not.toBe(baseline.capture);
  }
});

test("board resizing supports dragging, keyboard adjustment, saved size, and reset", async ({
  page,
}) => {
  await page.goto("/analysis");
  const board = page.locator(".cg-boardShell:visible");
  const grip = page.getByRole("button", { name: "Resize board", exact: true });
  await expect(grip).toBeVisible();
  const original = (await board.boundingBox())!.width;
  const corner = (await grip.boundingBox())!;
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x + corner.width / 2 - 100, corner.y + corner.height / 2 - 100, {
    steps: 5,
  });
  await page.mouse.up();
  await expect.poll(async () => (await board.boundingBox())!.width).toBeLessThan(original - 50);
  const dragged = (await board.boundingBox())!.width;
  await grip.focus();
  await grip.press("Shift+ArrowRight");
  await expect.poll(async () => (await board.boundingBox())!.width).toBeGreaterThan(dragged + 20);
  const resized = (await board.boundingBox())!.width;
  await page.reload();
  await expect.poll(async () => (await board.boundingBox())!.width).toBeCloseTo(resized, 0);
  await page.getByRole("button", { name: "Open settings", exact: true }).click();
  await page.getByRole("button", { name: "Board settings", exact: true }).click();
  await page.getByRole("button", { name: "Reset size", exact: true }).click();
  await expect.poll(async () => (await board.boundingBox())!.width).toBeCloseTo(original, 0);
  await page.reload();
  await expect.poll(async () => (await board.boundingBox())!.width).toBeCloseTo(original, 0);
});
