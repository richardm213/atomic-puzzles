import { expect, test } from "./fixtures";

test("desktop navigation links open default pages and reveal alternate destinations on hover", async ({
  page,
}) => {
  await page.goto("/");
  const mainNav = page.getByRole("navigation", { name: "Main navigation" });
  await mainNav.getByRole("link", { name: "Analysis", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(
    mainNav.getByRole("menuitem", { name: "Analysis board", exact: true }),
  ).toBeFocused();

  const puzzles = mainNav.getByRole("link", { name: "Puzzles", exact: true });
  await puzzles.hover();

  const menu = page.getByRole("menu", { name: "Puzzles navigation" });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: "Puzzle sets" }).click();
  await expect(page).toHaveURL(/\/solve\/sets$/);

  for (const [label, path] of [
    ["Puzzles", "/solve"],
    ["Analysis", "/analysis"],
    ["Rankings", "/rankings"],
  ] as const) {
    await mainNav.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === path);
  }
});

test("skip link moves keyboard focus to main content", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");

  const skipLink = page.getByRole("link", { name: "Skip to content" });
  await expect(skipLink).toBeFocused();
  await skipLink.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
});

test("current page is exposed to assistive technology", async ({ page }) => {
  await page.goto("/rankings");

  await expect(page.getByRole("link", { name: "Rankings", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("player search results remain clickable when pressing a result blurs the input", async ({
  page,
}) => {
  await page.route("**/api/archive-data?**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("resource") === "usernames" && url.searchParams.has("query")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{ username: "salmon_43" }]),
      });
      return;
    }
    await route.fallback();
  });
  await page.route("**/__e2e_supabase/rest/v1/users**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([{ username: "salmon_43" }]),
    }),
  );

  await page.goto("/");
  await page.getByRole("button", { name: "Search player" }).click();
  const searchInput = page.getByRole("searchbox", { name: "Search player username" });
  await searchInput.fill("salmon_43");

  const resultRowLink = page.getByRole("link", { name: "Open salmon_43's profile" }).first();
  await expect(resultRowLink).toBeVisible();

  // Some browsers leave relatedTarget null when the input blurs during a pointer press.
  await searchInput.evaluate((input) => input.blur());
  await expect(resultRowLink).toBeVisible();
  await resultRowLink.click();
  await expect(page).toHaveURL(/\/@\/salmon_43$/);
});

test("motif replay controls update the board and restore its starting position", async ({
  page,
}) => {
  await page.goto("/tactical-motifs");
  await page
    .getByRole("navigation", { name: "Glossary" })
    .getByRole("link", { name: "Fork", exact: true })
    .click();
  const replay = page.getByRole("group", { name: "Fork replay", exact: true });
  await expect(replay).toBeVisible();
  const pieces = replay.locator("cg-board piece:not(.ghost)");
  await expect(pieces.first()).toBeVisible();
  const startingCount = await pieces.count();

  await replay.getByRole("button", { name: "Next move", exact: true }).click();
  await expect(replay.locator("cg-board square.check:visible")).toHaveCount(1);

  await replay.getByRole("button", { name: "Final position", exact: true }).click();
  await expect.poll(() => pieces.count()).toBeLessThan(startingCount);

  await replay.getByRole("button", { name: "Starting position", exact: true }).click();
  await expect(pieces).toHaveCount(startingCount);
  await expect(replay.locator("cg-board square.check:visible")).toHaveCount(0);
});
