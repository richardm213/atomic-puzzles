import { expect, test } from "./fixtures";

test("plays a computer game and opens its moves in analysis and the opening explorer", async ({
  page,
}) => {
  const databaseRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/connect-four-openings/")) databaseRequests.push(request.url());
  });
  await page.goto("/analysis/connect4");
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("button", { name: "Engine settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Site settings" });
  await expect(settings.getByLabel("Strength").locator("option")).toHaveCount(10);
  await settings.getByLabel("Strength").selectOption("10");
  await settings.getByLabel("Move style").selectOption("varied");
  await settings.getByLabel("Play as in next game").selectOption("Yellow");
  await expect(settings.getByRole("definition").filter({ hasText: /^100%$/ })).toBeVisible();
  await page.getByRole("button", { name: "Open settings" }).click();

  const start = page.getByRole("button", { name: "Start game", exact: true });
  const board = page.getByRole("group", { name: "Connect Four board" });
  const clockStart = new Date();
  await page.clock.install({ time: clockStart });
  await page.clock.pauseAt(new Date(clockStart.getTime() + 1_000));
  await start.dispatchEvent("click");
  await page.getByRole("button", { name: "Pause game", exact: true }).dispatchEvent("click");
  await page.clock.runFor(500);
  await expect(page.getByText("Game paused", { exact: true })).toBeVisible();
  await expect(
    board.getByRole("button", { name: "Column d", exact: true }),
  ).toHaveAccessibleDescription("Empty");
  await page.clock.resume();
  await page.keyboard.press("p");
  // The perfect starting move is the center. This also proves the worker ran in play mode.
  await expect(page.getByText("Your turn · Yellow", { exact: true })).toBeVisible();
  await board.getByRole("button", { name: "Drop yellow at d2" }).click();
  await expect(
    board
      .getByRole("button", { name: "Drop yellow at d3" })
      .or(board.getByRole("button", { name: "Drop yellow at d4" })),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Drop red at a1" })).toHaveCount(0);
  await page.getByRole("button", { name: "Analyze game", exact: true }).click();
  expect(databaseRequests).toEqual([]);
  await page.getByText("Opening explorer", { exact: true }).click();
  await expect(page.getByRole("table", { name: "Connect Four opening results" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("button", { name: "Engine settings", exact: true }).click();
  await expect(page.getByLabel("Strength")).toHaveValue("10");
  await expect(page.getByLabel("Move style")).toHaveValue("varied");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
