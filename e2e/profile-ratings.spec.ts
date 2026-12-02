import { expect, test } from "./fixtures";

test("profile ratings keep explicit slots through reload", async ({ page }) => {
  await page.route("**/api/archive-data?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("resource") !== "ratings") return route.fallback();
    const username = params.get("username");
    return route.fulfill({
      json: Object.entries({
        blitz: 100,
        bullet: 300,
        ultrabullet: 800,
        rapid: 20,
        wolfrandom: 70,
      }).map(([tc, games]) => ({ username, tc, games, rating: 2100, rd: 40, peak: 2200 })),
    });
  });

  await page.goto("/@/e2e-player");
  const ratingHeadings = page
    .getByRole("region", {
      name: /^(Blitz|Bullet|Hyper|Ultra|Rapid|Wolfrandom|Atomic960) ratings$/,
    })
    .getByRole("heading", { level: 2 });
  await expect(ratingHeadings).toHaveText(["Blitz", "Bullet", "Wolfrandom", "Rapid"]);

  await page.getByRole("button", { name: "Open settings" }).click();
  await page.getByRole("combobox", { name: "Rating 3" }).selectOption("blitz");
  await expect(ratingHeadings).toHaveText(["Bullet", "Wolfrandom", "Blitz", "Rapid"]);

  await page.getByRole("combobox", { name: "Rating 1" }).selectOption("ultrabullet");
  await page.reload();
  await expect(ratingHeadings).toHaveText(["Ultra", "Bullet", "Blitz", "Wolfrandom"]);
});
