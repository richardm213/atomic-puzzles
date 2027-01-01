import { expect, test } from "./fixtures";

test("the buyer receives the alt check findings when the admin fulfills the request", async ({
  page,
}) => {
  let viewer = "seaside_tiramisu";
  let unread = true;
  let markAllCalls = 0;
  const findings = "The names belong to the same player. Both profiles list the same main account.";
  let redemption = {
    id: 24,
    username: "e2e-player",
    item_key: "alt_check",
    cost: 4,
    status: "pending",
    created_at: "2026-12-11T12:00:00Z",
    fulfilled_at: null as string | null,
    fulfilled_by: null as string | null,
    request_details: { kind: "alts", accounts: ["first-player", "second-player"] },
    alt_check_findings: null as string | null,
  };
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user: { username: viewer } } }),
  );
  await page.route("**/api/notifications", (route) => {
    const { action, ids } = route.request().postDataJSON();
    if (action === "markRead") {
      expect(ids).toEqual([]);
      unread = false;
      markAllCalls++;
    }
    const admin = viewer === "seaside_tiramisu";
    return route.fulfill({
      json: {
        unreadCount: unread ? 1 : 0,
        notifications: [
          {
            ...(admin
              ? {
                  id: 1,
                  actor_username: redemption.username,
                  notification_type: "shop_redemption",
                  shop_item_key: redemption.item_key,
                  redemption_id: redemption.id,
                }
              : {
                  id: 2,
                  notification_type: "feature",
                  feature_key: `alt-check-fulfilled:${redemption.id}`,
                  feature_message: `Your alt check is complete. ${redemption.alt_check_findings}`,
                  feature_path: "/shop",
                }),
            recipient_username: viewer,
            created_at: redemption.created_at,
            read_at: unread ? null : redemption.created_at,
          },
        ],
      },
    });
  });
  await page.route("**/api/coins", (route) => {
    const input = route.request().postDataJSON();
    if (input.action === "listRedemptions")
      return route.fulfill({ json: { redemptions: [redemption] } });
    if (input.action === "fulfillAltCheck") {
      expect(input).toEqual({ action: "fulfillAltCheck", id: redemption.id, findings });
      redemption = {
        ...redemption,
        status: "fulfilled",
        fulfilled_at: redemption.created_at,
        fulfilled_by: viewer,
        alt_check_findings: input.findings,
      };
      return route.fulfill({ json: { redemption } });
    }
    if (input.action === "history") return route.fulfill({ json: { result: [redemption] } });
    if (input.action === "summary") return route.fulfill({ json: { result: { balance: 6 } } });
    return route.fallback();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "1 unread notifications" }).click();
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(page.getByRole("dialog", { name: "Notifications" })).toBeVisible();
  expect(markAllCalls).toBe(1);
  await page.getByRole("button", { name: /e2e-player requested an alt check/ }).click();
  await expect(page).toHaveURL(/\/admin\/shop-redemptions$/);
  const request = page.getByRole("listitem").filter({ hasText: "Alt check" });
  await expect(request).toContainText("first-player, second-player");
  await page.setViewportSize({ width: 390, height: 844 });
  await request.getByRole("button", { name: "Enter findings" }).click();
  await expect(request.getByRole("button", { name: "Mark fulfilled" })).toBeDisabled();
  await request.getByRole("textbox", { name: /Findings and brief explanation/ }).fill(findings);
  await request.getByRole("button", { name: "Mark fulfilled" }).click();
  await expect(request).toHaveCount(0);
  await page.getByRole("button", { name: /^fulfilled/i }).click();
  await expect(request).toContainText(findings);
  viewer = redemption.username;
  unread = true;
  await page.goto("/notifications");
  const completion = page.getByRole("button", { name: /Your alt check is complete/ });
  await expect(completion).toContainText(findings);
  await expect.poll(() => markAllCalls).toBe(2);
  await completion.click();
  await expect(page).toHaveURL(/\/shop$/);
  await expect(page.getByRole("region", { name: "Purchase history" })).toContainText(findings);
});

test("hidden textures are selectable only for the complimentary account", async ({ page }) => {
  let username = "sichuan_liangfen";
  await page.addInitScript(() => {
    const key = "atomic-puzzles.site-texture";
    if (localStorage.getItem(key) === null) {
      localStorage.setItem(key, JSON.stringify("texture_cherry_blossom"));
    }
    const appearanceKey = "atomic-puzzles.site-appearance";
    if (localStorage.getItem(appearanceKey) === null) {
      localStorage.setItem(
        appearanceKey,
        JSON.stringify({ theme: "inception", colorMode: "light" }),
      );
    }
  });
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user: { username } } }),
  );
  await page.route("**/api/coins", (route) =>
    route.fulfill({
      json: {
        result:
          route.request().postDataJSON().action === "summary"
            ? { balance: 500, dailyClaimAvailable: false }
            : [],
      },
    }),
  );
  await page.goto("/shop");
  const amethyst = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: "Amethyst theme", exact: true }),
  });
  await expect(amethyst).toHaveCount(0);
  await expect(page.getByRole("heading", { name: / texture$/ })).toHaveCount(0);

  const openTextures = async () => {
    await page.getByRole("button", { name: "Open settings", exact: true }).click();
    await page.getByRole("button", { name: "Theme settings", exact: true }).click();
    return page.getByLabel("Background texture");
  };
  const textures = await openTextures();
  await expect(textures).toHaveValue("auto");
  const themePicker = page.getByLabel("Theme", { exact: true });
  await expect(themePicker).toHaveValue("default");
  await expect(themePicker.getByRole("option", { name: "Inception" })).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-palette", "default");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(
    textures.getByRole("option", {
      name: /Cherry Blossom|Tidal Glass|Brushed Steel|Fractured Slate|Perforated Metal/,
    }),
  ).toHaveCount(0);
  for (const label of ["Folded City", "Stormlight", "Dream Haze", "Dune", "Fine Grain"]) {
    await textures.selectOption({ label });
  }
  const textureA = page.getByLabel("Texture A", { exact: true });
  const textureB = page.getByLabel("Texture B", { exact: true });
  const defaultColorA = await textureA.inputValue();
  const defaultColorB = await textureB.inputValue();
  await textureB.fill("#36c276");
  await page.getByLabel("Theme", { exact: true }).selectOption("ruby");
  await expect(textureA).not.toHaveValue(defaultColorA);
  await expect(textureB).toHaveValue("#36c276");
  await expect(page.locator("html")).toHaveCSS("--site-texture-secondary", "#36c276");
  await page.getByRole("button", { name: "Reset texture colors" }).click();
  await expect(textureB).not.toHaveValue("#36c276");
  await expect(textureB).not.toHaveValue(defaultColorB);
  await expect(page.locator("html")).toHaveAttribute("data-texture", "texture_brushed_steel");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-texture", "texture_brushed_steel");

  username = "e2e-player";
  await page.reload();
  const lockedTextures = await openTextures();
  await expect(lockedTextures).toHaveValue("plain");
  await expect(lockedTextures.getByRole("option", { name: "Fine Grain" })).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-texture", "plain");
});

test("Red Charcoal unlocks once and grants access to the Industrial texture", async ({ page }) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user: { username: "seaside_tiramisu" } } }),
  );
  await page.addInitScript(() => {
    if (!localStorage.getItem("atomic-puzzles.site-appearance")) {
      localStorage.setItem(
        "atomic-puzzles.site-appearance",
        JSON.stringify({ theme: "amethyst", colorMode: "dark" }),
      );
    }
  });
  let purchased = false;
  let accessChecks = 0;
  let purchases = 0;
  let purchaseAttempts = 0;
  let confirmPayment!: () => void;
  const paymentConfirmed = new Promise<void>((resolve) => {
    confirmPayment = resolve;
  });
  await page.route("**/api/coins", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "redCharcoalAccess") {
      accessChecks++;
      return route.fulfill({ json: { owned: purchased } });
    }
    if (body.action === "themeAccess") return route.fulfill({ json: { owned: false } });
    if (body.action === "summary")
      return route.fulfill({
        json: { result: { balance: purchased ? 100 : 300, dailyClaimAvailable: false } },
      });
    if (body.action === "history")
      return route.fulfill({
        json: {
          result: purchased
            ? [
                {
                  id: 8,
                  item_key: "theme_red_charcoal",
                  cost: 200,
                  status: "fulfilled",
                  created_at: "2026-11-08T00:00:00Z",
                  fulfilled_at: "2026-11-08T00:00:00Z",
                },
              ]
            : [],
        },
      });
    if (body.action === "redeem") {
      expect(body.itemKey).toBe("theme_red_charcoal");
      purchaseAttempts++;
      await paymentConfirmed;
      if (purchaseAttempts === 1) {
        return route.fulfill({
          status: 409,
          json: { error: "Purchase rejected. No coins charged." },
        });
      }
      purchased = true;
      purchases++;
      return route.fulfill({
        json: { result: { balance: 100, redemptionId: 8, status: "fulfilled" } },
      });
    }
    return route.fulfill({ status: 400, json: { error: "Unexpected test request" } });
  });
  await page.goto("/shop");
  await expect(page.locator("html")).toHaveAttribute("data-palette", "default");
  await page.getByRole("button", { name: "Open settings", exact: true }).click();
  await page.getByRole("button", { name: "Theme settings", exact: true }).click();
  await expect(page.getByLabel("Theme", { exact: true }).getByRole("option")).toHaveCount(3);
  await expect(
    page.getByLabel("Background texture").getByRole("option", { name: "Industrial" }),
  ).toHaveCount(0);
  await page.getByLabel("Theme", { exact: true }).selectOption("ruby");
  await expect(page.getByRole("link", { name: "Unlock Red Charcoal · 200 coins" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "default");
  expect(accessChecks).toBe(1);
  await page.getByRole("link", { name: "Unlock Red Charcoal · 200 coins" }).click();

  const item = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Red Charcoal theme", exact: true }) });
  await expect(item).toContainText("200");
  await item.getByRole("button", { name: "Buy", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Confirm|Buy/ })
    .click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Buying…" })).toBeDisabled();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "default");
  await expect(item).toBeVisible();
  confirmPayment();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Purchase rejected");
  await expect(
    page
      .getByRole("region", { name: "Coin balance and daily bonus" })
      .getByText("300", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "default");
  await expect(item).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Buy for 200", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "ruby");
  await expect(item).toHaveCount(0);
  await expect(page.getByText("Owned", { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Coin balance and daily bonus" })
      .getByText("100", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("group", { name: "Shop category" })
    .getByRole("button", { name: "Themes", exact: true })
    .click();
  await expect(item).toHaveCount(0);
  await page
    .getByRole("group", { name: "Shop category" })
    .getByRole("button", { name: "All", exact: true })
    .click();
  await expect(item).toHaveCount(0);
  expect(purchases).toBe(1);
  expect(accessChecks).toBe(1);

  await page.getByRole("button", { name: "Open settings", exact: true }).click();
  await page.getByRole("button", { name: "Theme settings", exact: true }).click();
  await expect(
    page.getByLabel("Background texture").getByRole("option", { name: "Industrial" }),
  ).toHaveCount(1);
  await page.getByLabel("Theme", { exact: true }).selectOption("default");
  await page.getByLabel("Theme", { exact: true }).selectOption("ruby");
  await expect(page.locator("html")).toHaveAttribute("data-palette", "ruby");
  expect(accessChecks).toBe(1);
  await page.reload();
  await expect(item).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-palette", "ruby");
  await page.getByRole("button", { name: "Open settings", exact: true }).click();
  await page.getByRole("button", { name: "Theme settings", exact: true }).click();
  await expect(page.getByLabel("Theme", { exact: true })).toHaveValue("ruby");
  await expect(
    page.getByLabel("Background texture").getByRole("option", { name: "Industrial" }),
  ).toHaveCount(1);
  expect(accessChecks).toBe(1);
  expect(purchases).toBe(1);
});

test("Amethyst costs 100 coins and stays unlocked after reload", async ({ page }) => {
  let owned = false;
  let accessChecks = 0;
  let failRestore = false;
  await page.route("**/api/auth/session", (route) => {
    if (failRestore) {
      failRestore = false;
      return route.fulfill({ status: 503, json: { error: "Temporary session error" } });
    }
    return route.fulfill({ json: { user: { username: "e2e-player" } } });
  });
  await page.route("**/api/coins", (route) => {
    const { action, itemKey } = route.request().postDataJSON();
    switch (action) {
      case "summary":
        return route.fulfill({ json: { result: { balance: owned ? 50 : 150 } } });
      case "history":
        return route.fulfill({
          json: {
            result: owned
              ? [
                  {
                    id: 9,
                    item_key: "theme_amethyst",
                    cost: 100,
                    status: "fulfilled",
                    created_at: "2026-12-02T00:00:00Z",
                    fulfilled_at: "2026-12-02T00:00:00Z",
                  },
                ]
              : [],
          },
        });
      case "redCharcoalAccess":
        return route.fulfill({ json: { owned: false } });
      case "themeAccess":
        accessChecks++;
        return route.fulfill({ json: { owned: itemKey === "theme_amethyst" && owned } });
      case "redeem":
        expect(itemKey).toBe("theme_amethyst");
        expect(owned).toBe(false);
        owned = true;
        return route.fulfill({
          json: { result: { balance: 50, redemptionId: 9, status: "fulfilled" } },
        });
      default:
        return route.fulfill({ status: 400, json: { error: "Unexpected test request" } });
    }
  });
  await page.goto("/shop");
  const openThemeSettings = async () => {
    await page.getByRole("button", { name: "Open settings", exact: true }).click();
    await page.getByRole("button", { name: "Theme settings", exact: true }).click();
  };
  const palette = page.locator("html");
  const selectTheme = page.getByLabel("Theme", { exact: true });
  const item = page.getByRole("article").filter({
    has: page.getByRole("heading", { name: "Amethyst theme", exact: true }),
  });

  await openThemeSettings();
  await selectTheme.selectOption("amethyst");
  await expect(palette).toHaveAttribute("data-palette", "default");
  await page.getByRole("link", { name: "Unlock Amethyst · 100 coins" }).click();
  await item.getByRole("button", { name: "Buy", exact: true }).click();
  await page.getByRole("button", { name: "Buy for 100", exact: true }).click();
  await expect(palette).toHaveAttribute("data-palette", "amethyst");
  await expect(palette).toHaveAttribute("data-texture", "auto");
  await expect(item).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Coin balance and daily bonus" })).toContainText(
    "50",
  );

  const checksAfterPurchase = accessChecks;
  await page.setViewportSize({ width: 390, height: 844 });
  failRestore = true;
  await page.reload();
  await expect(page.getByRole("button", { name: "Login" }).first()).toBeVisible();
  await expect(palette).toHaveAttribute("data-palette", "amethyst");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(
    page.getByRole("button", { name: "Open account menu for e2e-player" }),
  ).toBeVisible();
  await expect(palette).toHaveAttribute("data-palette", "amethyst");
  await expect(palette).toHaveAttribute("data-texture", "auto");
  expect(accessChecks).toBe(checksAfterPurchase);

  await page.setViewportSize({ width: 1180, height: 850 });
  await openThemeSettings();
  await expect(selectTheme).toHaveValue("amethyst");
  await expect(
    page.getByLabel("Background texture").getByRole("option", { name: "Crystal facets" }),
  ).toHaveCount(1);
  await selectTheme.selectOption("default");
  await selectTheme.selectOption("amethyst");
  await expect(palette).toHaveAttribute("data-palette", "amethyst");
  await expect(item).toHaveCount(0);
});

test("shop categories filter rewards and show prices in ascending order", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/coins", (route) => {
    const { action } = route.request().postDataJSON();
    return route.fulfill({
      json: { result: action === "summary" ? { balance: 200, dailyClaimAvailable: false } : [] },
    });
  });
  await page.goto("/shop");
  const categories = page.getByRole("group", { name: "Shop category" });
  const theme = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Red Charcoal theme", exact: true }) });
  const lichess = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "1 month Lichess Patron", exact: true }) });
  await expect(categories.getByRole("button", { name: "All", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(theme).toBeVisible();
  await expect(lichess).toBeVisible();
  const prices = (await page.getByRole("article").locator(".shopItemPrice").allTextContents()).map(
    (price) => Number(price.replaceAll(",", "").trim()),
  );
  expect(prices).toEqual([...prices].sort((a, b) => a - b));
  await expect(
    page
      .getByRole("article")
      .filter({ hasText: /12-hour AtomicDB|prize tournament format|Change username/ }),
  ).toHaveCount(0);

  await categories.getByRole("button", { name: "Discord", exact: true }).click();
  await expect(page.getByRole("article").getByRole("heading")).toHaveText([
    "1 month Discord Nitro Basic",
    "500 Flowers",
    "1 month Discord Nitro",
    "1 year Discord Nitro Basic",
    "1 year Discord Nitro",
  ]);
  await expect(page.getByRole("heading", { name: "Send coins to Discord" })).toHaveCount(0);
  await categories.getByRole("button", { name: "Lichess", exact: true }).click();
  await expect(lichess).toBeVisible();
  await categories.getByRole("button", { name: "Themes", exact: true }).click();
  await expect(theme).toBeVisible();
  await expect(lichess).toHaveCount(0);
  await categories.getByRole("button", { name: "All", exact: true }).click();
  await expect(theme).toBeVisible();
  await expect(lichess).toBeVisible();
});

test("the Shop links to the player's filtered shared wallet activity", async ({ page }) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({ json: { user: { username: "wallet-owner" } } }),
  );
  await page.route("**/api/coins", (route) => {
    const request = route.request().postDataJSON();
    if (request.action === "leaderboard") {
      return route.fulfill({
        json: {
          result: [
            {
              username: "wallet-owner",
              balance: 200,
              netWorth: 230,
              inBets: 30,
              realizedPnl: 0,
            },
          ],
        },
      });
    }
    if (request.action === "transactions") {
      const entries = [
        {
          id: 1,
          username: "wallet-owner",
          amount: 2,
          reason: "discord_activity",
          metadata: { operation: "claimTimely" },
          created_at: "2026-11-15T00:00:00Z",
        },
        {
          id: 2,
          username: "wallet-owner",
          amount: -100,
          reason: "shop_redemption",
          metadata: { itemKey: "theme_amethyst" },
          created_at: "2026-11-14T00:00:00Z",
        },
      ].filter(
        (entry) => request.username === entry.username && request.reasons.includes(entry.reason),
      );
      return route.fulfill({
        json: {
          result: entries,
          pagination: {
            page: 1,
            pageSize: 50,
            total: entries.length,
            totalPages: 1,
          },
        },
      });
    }
    return route.fulfill({
      json: {
        result: request.action === "summary" ? { balance: 200, dailyClaimAvailable: false } : [],
      },
    });
  });
  await page.goto("/shop");
  await page.getByRole("link", { name: "View coin transactions" }).click();
  await expect(page.getByRole("tab", { name: "Transactions" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("textbox", { name: "Player" })).toHaveValue("wallet-owner");
  await expect(page.getByText("Discord coin claim")).toBeVisible();
  await page.getByRole("checkbox", { name: "Shop & openings" }).uncheck();
  await expect(page.getByText("Discord coin claim")).toBeVisible();
  await expect(page.getByText("Purchased the Amethyst theme")).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Discord coin claim")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Shop & openings" })).not.toBeChecked();

  await page.getByRole("tab", { name: "Rankings" }).click();
  const row = page.getByRole("row").filter({ hasText: "wallet-owner" });
  await expect(row.getByRole("cell", { name: "230", exact: true })).toBeVisible();
  await expect(row.getByRole("cell", { name: "200", exact: true })).toBeVisible();
});

test("Nitro and Patron hide for the purchase month while repeatable rewards stay visible", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-11-18T12:00:00Z"));
  let purchased = false;
  const history = [
    { id: 1, status: "fulfilled", created_at: "2026-10-31T23:59:00Z" },
    { id: 2, status: "cancelled", created_at: "2026-11-01T00:00:00Z" },
  ];
  await page.route("**/api/coins", (route) => {
    const { action, itemKey } = route.request().postDataJSON();
    if (action === "summary")
      return route.fulfill({
        json: {
          result: {
            balance: purchased ? 400 : 1000,
            dailyClaimAvailable: false,
          },
        },
      });
    if (action === "history")
      return route.fulfill({
        json: {
          result: [
            ...history.map((purchase) => ({
              ...purchase,
              item_key: "lichess_patron_month",
              cost: 600,
              fulfilled_at: purchase.status === "fulfilled" ? purchase.created_at : null,
            })),
            ...[
              { id: 4, item_key: "discord_nitro_month", cost: 400, status: "pending" },
              { id: 5, item_key: "discord_nitro_year", cost: 4000, status: "cancelled" },
              { id: 6, item_key: "flowers_500", cost: 500, status: "fulfilled" },
            ].map((purchase) => ({
              ...purchase,
              created_at: "2026-11-01T00:00:00Z",
              fulfilled_at: null,
            })),
          ],
        },
      });
    if (action === "redeem") {
      expect(itemKey).toBe("lichess_patron_month");
      purchased = true;
      history.push({ id: 3, status: "pending", created_at: "2026-11-18T12:00:00Z" });
      return route.fulfill({
        json: { result: { balance: 400, redemptionId: 3, status: "pending" } },
      });
    }
    return route.fulfill({ status: 400, json: { error: "Unexpected test request" } });
  });
  await page.goto("/shop");
  const patron = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "1 month Lichess Patron", exact: true }) });
  const categories = page.getByRole("group", { name: "Shop category" });
  const nitro = page.getByRole("heading", { name: "1 month Discord Nitro Basic", exact: true });
  await expect(patron).toBeVisible();
  await expect(nitro).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "1 year Discord Nitro Basic", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "500 Flowers", exact: true })).toBeVisible();
  await patron.getByRole("button", { name: "Buy", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Buy for 600", exact: true }).click();
  await expect(patron).toHaveCount(0);
  await expect(page.getByText("Bought this month", { exact: true })).toHaveCount(2);
  await categories.getByRole("button", { name: "Lichess", exact: true }).click();
  await expect(patron).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Purchase history", exact: true })).toBeVisible();
  await expect(patron).toHaveCount(0);
  await page.clock.setFixedTime(new Date("2026-12-01T00:00:00Z"));
  await page.reload();
  await expect(patron).toBeVisible();
  await expect(nitro).toBeVisible();
});
