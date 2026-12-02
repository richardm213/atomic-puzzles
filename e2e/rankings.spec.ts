import { expect, test } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-09-14T12:00:00Z"));
  await page.route("**/api/archive-data?**", (route) => route.fulfill({ json: [] }));
});

test("profile and rankings layouts stay stable when links preload other pages", async ({
  page,
}) => {
  const waitForStylesheets = async () => {
    await page.evaluate(async () => {
      await Promise.all(
        [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((link) =>
          link.sheet
            ? Promise.resolve()
            : new Promise<void>((resolve) =>
                link.addEventListener("load", () => resolve(), { once: true }),
              ),
        ),
      );
    });
  };
  const preloadRankingsPage = async (label: string, moduleName: string) => {
    const moduleResponse = page.waitForResponse((response) => {
      const path = new URL(response.url()).pathname;
      return path.startsWith(`/assets/${moduleName}-`) && path.endsWith(".js");
    });
    await page.getByRole("button", { name: "Rankings", exact: true }).hover();
    await page.getByRole("menuitem", { name: label, exact: true }).hover();
    await (await moduleResponse).finished();
    await waitForStylesheets();
  };
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/@/e2e-player");
  const profile = page.locator(".playerProfilePanel");
  await expect(profile).toBeVisible();
  const profileWidth = await profile.evaluate((panel) => panel.clientWidth);
  await preloadRankingsPage("Monthly rankings", "Rankings");
  await expect(profile).toHaveJSProperty("clientWidth", profileWidth);

  await page.getByRole("menuitem", { name: "Monthly rankings", exact: true }).click();
  const rankings = page.locator(".rankingsLeaderboardPanel");
  await expect(rankings).toBeVisible();
  const rankingsWidth = await rankings.evaluate((panel) => panel.clientWidth);
  await preloadRankingsPage("Coin rankings", "CoinRankings");
  await expect(rankings).toHaveJSProperty("clientWidth", rankingsWidth);

  await page.route("**/api/coins", (route) =>
    route.fulfill({
      json: { result: [{ username: "e2e-player", balance: 100, inBets: 20, netWorth: 120 }] },
    }),
  );
  // Load coin rankings directly so the guide has not been preloaded.
  await page.goto("/rankings/coins");
  const coins = page.locator(".coinRankingsPanel");
  await expect(coins.getByRole("cell", { name: "e2e-player", exact: true })).toBeVisible();
  const guideStyles = page.waitForResponse((response) => {
    const path = new URL(response.url()).pathname;
    return path.startsWith("/assets/HowCoinsWork-") && path.endsWith(".css");
  });
  await page.getByRole("link", { name: "How to earn coins", exact: true }).hover();
  await (await guideStyles).finished();
  await waitForStylesheets();
  for (const amount of ["120", "100", "20"]) {
    await expect(coins.getByRole("cell", { name: amount, exact: true })).toHaveCSS(
      "display",
      "table-cell",
    );
  }
});

test("rankings support January 2016 as the earliest month", async ({ page }) => {
  const request = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return (
      url.searchParams.get("resource") === "leaderboard" &&
      url.searchParams.get("month") === "2016-01-01"
    );
  });
  await page.goto("/rankings?year=2016&month=Jan&mode=blitz");
  await request;

  await expect(page.getByRole("combobox", { name: "Year", exact: true })).toHaveValue("2016");
  await expect(
    page.getByRole("combobox", { name: "Year", exact: true }).locator("option").last(),
  ).toHaveValue("2016");
  await expect(
    page.getByRole("combobox", { name: "Month", exact: true }).locator("option"),
  ).toHaveCount(12);
  await expect(page.getByText("January 2016", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Previous month" })).toBeDisabled();
  await expect(page.getByRole("option", { name: "Wolfrandom", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Next month" }).click();
  await expect(page.getByRole("combobox", { name: "Month", exact: true })).toHaveValue("Feb");
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByRole("combobox", { name: "Month", exact: true })).toHaveValue("Jan");
  await expect(page.getByRole("button", { name: "Previous month" })).toBeDisabled();
});

test("Wolfrandom is available from July through September 2026", async ({ page }) => {
  await page.goto("/rankings?year=2026&month=Jul&mode=wolfrandom");
  await expect(page.getByRole("combobox", { name: "Mode", exact: true })).toHaveValue("wolfrandom");
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByRole("combobox", { name: "Month", exact: true })).toHaveValue("Jun");
  await expect(page.getByRole("option", { name: "Wolfrandom", exact: true })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Mode", exact: true })).toHaveValue("blitz");
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(page.getByRole("option", { name: "Wolfrandom", exact: true })).toHaveCount(1);
  await page.getByRole("combobox", { name: "Mode", exact: true }).selectOption("wolfrandom");
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(page.getByRole("combobox", { name: "Month", exact: true })).toHaveValue("Aug");
  await expect(page.getByRole("option", { name: "Wolfrandom", exact: true })).toHaveCount(1);
  await expect(page.getByRole("combobox", { name: "Mode", exact: true })).toHaveValue("wolfrandom");
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(page.getByRole("combobox", { name: "Month", exact: true })).toHaveValue("Sep");
  await expect(page.getByRole("option", { name: "Wolfrandom", exact: true })).toHaveCount(1);
  await expect(page.getByRole("combobox", { name: "Mode", exact: true })).toHaveValue("wolfrandom");
});

test("monthly Ultrabullet rankings require at least 25 games", async ({ page }) => {
  await page.route("**/api/archive-data?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("resource") !== "leaderboard" || params.get("month") !== "2026-09-01") {
      return route.fallback();
    }
    return route.fulfill({
      json: [
        { username: "at-minimum", tc: "ultrabullet", rank: 1, rating: 1900, rd: 40, games: 25 },
        { username: "below-minimum", tc: "ultrabullet", rank: 2, rating: 1800, rd: 40, games: 24 },
      ],
    });
  });
  await page.goto("/rankings?year=2026&month=Sep&mode=ultrabullet");
  await expect(page.getByRole("combobox", { name: "Mode", exact: true })).toHaveValue(
    "ultrabullet",
  );
  await expect(page.getByRole("cell", { name: "at-minimum", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "below-minimum", exact: true })).toHaveCount(0);
});

test("yearly rankings show a yearly result without a current RD column", async ({ page }) => {
  await page.route("**/api/archive-data?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("resource") !== "yearly_leaderboard" || params.get("year") !== "2016") {
      return route.fallback();
    }
    return route.fulfill({
      json: [
        { username: "yearly-player", year: 2016, tc: "bullet", rank: 1, rating: 1700, games: 250 },
      ],
    });
  });
  await page.goto("/rankings/yearly?year=2016&mode=bullet");

  const table = page.getByRole("table");
  await expect(table.getByRole("row", { name: /yearly-player/ })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "RD", exact: true })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Month" })).toHaveCount(0);
  await expect(page.getByLabel("Bullet eligibility")).toContainText(/250\+ games.*\b60\b/);
});

test("coin transaction URLs preserve the selected tab and player through reload and back", async ({
  page,
}) => {
  const players: (string | undefined)[] = [];
  await page.route("**/api/coins", (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "transactions") {
      players.push(body.username);
      return route.fulfill({
        json: {
          result: [
            {
              id: 1,
              username: body.username ?? "wolfram_ep",
              amount: -12.24,
              reason: "prediction_order_reserve",
              metadata: { marketId: "rabbier", quantity: 20 },
              description: "Bought 20 shares of rabbier",
              created_at: "2026-11-16T00:00:00Z",
            },
          ],
          pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
        },
      });
    }
    return route.fulfill({ json: { result: [] } });
  });
  await page.goto("/rankings/coins?view=transactions&player=wolfram_ep");
  await expect(
    page.getByRole("cell", { name: "Bought 20 shares of rabbier", exact: true }),
  ).toBeVisible();
  const player = page.getByRole("textbox", { name: "Player", exact: true });
  await expect(page.getByRole("tab", { name: "Transactions", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(player).toHaveValue("wolfram_ep");
  await expect.poll(() => players.at(-1)).toBe("wolfram_ep");
  await player.fill("Maracker");
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("view") === "transactions" &&
      url.searchParams.get("player") === "maracker",
  );
  await expect.poll(() => players.at(-1)).toBe("maracker");
  await page.reload();
  await expect(player).toHaveValue("maracker");
  await page.getByRole("button", { name: "Clear player", exact: true }).click();
  await expect(page).toHaveURL(/\/rankings\/coins\?view=transactions$/);
  await expect(player).toHaveValue("");
  await page.goBack();
  await expect(player).toHaveValue("maracker");
  await page.getByRole("tab", { name: "Rankings", exact: true }).click();
  await expect(page).toHaveURL(/\/rankings\/coins\?player=maracker$/);
  await page.getByRole("tab", { name: "Transactions", exact: true }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get("view") === "transactions" &&
      url.searchParams.get("player") === "maracker",
  );
  await expect(player).toHaveValue("maracker");
  await page.getByRole("button", { name: "Clear all", exact: true }).click();
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(player).toHaveValue("maracker");
  await page.reload();
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Select all", exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "Fines", exact: true }).check();
  await page.getByRole("checkbox", { name: "Gifts", exact: true }).check();
  await expect(page.getByRole("button", { name: "Select all", exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "Puzzle solves", exact: true }).check();
  await expect(page.getByRole("button", { name: "Clear all", exact: true })).toBeVisible();
  await page.getByRole("checkbox", { name: "Puzzle solves", exact: true }).uncheck();
  await page.getByRole("button", { name: "Select all", exact: true }).click();
  await expect(page.getByRole("checkbox", { checked: false })).toHaveCount(0);
  await expect(player).toHaveValue("maracker");
});
