import { expect, test } from "./fixtures";

test("plays a computer game and toggles analysis and the explorer without a database", async ({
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
  const engineToggle = page.getByRole("button", { name: "Toggle position analysis" });
  await engineToggle.click();
  await expect(engineToggle).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("l");
  await expect(engineToggle).toHaveAttribute("aria-pressed", "true");
  await engineToggle.click();

  await page.getByRole("button", { name: "Clear board" }).click();
  await page.keyboard.press("e");
  const explorer = page.getByRole("region", { name: "Opening explorer", exact: true });
  await expect(explorer.getByText("No opening database configured.")).toBeVisible();
  await expect(board.getByRole("button", { name: "Drop red at e1" })).toBeEnabled();
  await board.focus();
  await page.keyboard.press("Shift+E");
  await expect(board.getByRole("button", { name: "Drop yellow at e2" })).toBeEnabled();
  expect(databaseRequests).toEqual([]);
  await page.getByRole("button", { name: "Hide opening explorer" }).click();
  await expect(explorer).toHaveCount(0);

  await page.keyboard.press("Home");
  await board.getByRole("button", { name: "Drop red at d1" }).click();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(board.getByRole("button", { name: "Drop yellow at d2" })).toBeEnabled();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await expect(board.getByRole("button", { name: "Drop yellow at e2" })).toBeEnabled();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("button", { name: "Engine settings", exact: true }).click();
  await expect(page.getByLabel("Strength")).toHaveValue("10");
  await expect(page.getByLabel("Move style")).toHaveValue("varied");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
