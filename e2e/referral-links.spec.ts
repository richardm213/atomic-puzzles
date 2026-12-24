import { expect, test } from "./fixtures";

test("the referral dialog exposes a shareable link and tracked activity", async ({ page }) => {
  await page.route("**/api/referrals", (route) => {
    expect(route.request().postDataJSON()).toEqual({ action: "list" });
    return route.fulfill({
      json: {
        claims: [
          {
            id: 1,
            referrer: "e2e-player",
            kind: "site",
            referred: "new-player",
            details: "",
            status: "pending",
            created_at: "2026-12-22T00:00:00Z",
            attempted_puzzles: 4,
            submitted_puzzle: true,
            via_link: true,
          },
        ],
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Refer a player" }).click();
  const dialog = page.getByRole("dialog", { name: "Referral rewards" });
  await expect(dialog.getByLabel("Your referral link")).toHaveValue(/\/?ref=e2e-player$/);
  await expect(dialog.getByRole("button", { name: "Copy link" })).toBeVisible();
  await expect(dialog.getByText("4/10 puzzles · Puzzle submitted")).toBeVisible();
  await expect(dialog.getByText("In progress")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dialog.getByRole("button", { name: "Copy link" })).toBeVisible();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await dialog.getByLabel("Referral type").selectOption("discord");
  await expect(dialog.getByLabel("Referred member's Discord username or ID")).toBeVisible();
});
