export const SHOP_THEME_ITEMS = {
  ruby: "theme_red_charcoal",
  amethyst: "theme_amethyst",
} as const;

export type ShopThemePalette = keyof typeof SHOP_THEME_ITEMS;
export type ShopThemeKey = (typeof SHOP_THEME_ITEMS)[ShopThemePalette];
export const SHOP_THEME_KEYS = Object.values(SHOP_THEME_ITEMS);
export const isShopThemePalette = (palette: string): palette is ShopThemePalette =>
  Object.hasOwn(SHOP_THEME_ITEMS, palette);
export const isShopThemeKey = (key: string): key is ShopThemeKey =>
  SHOP_THEME_KEYS.some((themeKey) => themeKey === key);

export const SHOP_TEXTURE_LABELS = {
  texture_stormlight: "Stormlight",
  texture_dream_haze: "Dream Haze",
  texture_brushed_steel: "Fine Grain",
  texture_dune: "Dune",
} as const;

export type ShopTextureKey = keyof typeof SHOP_TEXTURE_LABELS;
export const SHOP_TEXTURE_KEYS = Object.keys(SHOP_TEXTURE_LABELS) as ShopTextureKey[];
export const SHOP_TEXTURE_COST = 100;
export const SHOP_TEXTURES_FOR_SALE = false;
export const isShopTextureKey = (key: string): key is ShopTextureKey =>
  Object.hasOwn(SHOP_TEXTURE_LABELS, key);

export const SHOP_ITEM_KEYS = [
  ...SHOP_THEME_KEYS,
  ...SHOP_TEXTURE_KEYS,
  "username_change",
  "atomicdb_analysis_12h",
  "alt_check",
  "discord_nitro_month",
  "discord_nitro_year",
  "discord_nitro_full_month",
  "discord_nitro_full_year",
  "flowers_500",
  "lichess_patron_month",
  "next_prize_tournament_format",
] as const;

export type ShopItemKey = (typeof SHOP_ITEM_KEYS)[number];

// The temporary closure expires automatically at midnight UTC on November 3, 2026.
export const SHOP_REOPENS_AT = "2026-11-03T00:00:00.000Z";
export const ALT_CHECK_PRICE = 2;

export const SHOP_REDEMPTION_STATUSES = ["pending", "fulfilled", "cancelled"] as const;
export type ShopRedemptionStatus = (typeof SHOP_REDEMPTION_STATUSES)[number];

export const SHOP_ITEM_COSTS = {
  ...(Object.fromEntries(SHOP_TEXTURE_KEYS.map((key) => [key, SHOP_TEXTURE_COST])) as Record<
    ShopTextureKey,
    typeof SHOP_TEXTURE_COST
  >),
  theme_red_charcoal: 200,
  theme_amethyst: 100,
  username_change: 100,
  atomicdb_analysis_12h: 200,
  alt_check: ALT_CHECK_PRICE,
  discord_nitro_month: 400,
  discord_nitro_year: 4_000,
  discord_nitro_full_month: 1_200,
  discord_nitro_full_year: 12_000,
  flowers_500: 500,
  lichess_patron_month: 600,
  next_prize_tournament_format: 1_500,
} as const satisfies Record<ShopItemKey, number>;

export const COMPLIMENTARY_SHOP_THEMES_USERNAME = "sichuan_liangfen";

export const MONTHLY_SHOP_ITEM_KEYS = [
  "discord_nitro_month",
  "discord_nitro_year",
  "discord_nitro_full_month",
  "discord_nitro_full_year",
  "lichess_patron_month",
] as const satisfies readonly ShopItemKey[];

export const isMonthlyShopItemKey = (key: ShopItemKey): boolean =>
  MONTHLY_SHOP_ITEM_KEYS.some((item) => item === key);

type ShopCatalogItem = {
  key: ShopItemKey;
  name: string;
  category: "themes" | "discord" | "lichess";
  theme?: ShopThemePalette;
};

export const SHOP_CATALOG: readonly ShopCatalogItem[] = [
  { key: SHOP_THEME_ITEMS.ruby, name: "Red Charcoal theme", category: "themes", theme: "ruby" },
  { key: SHOP_THEME_ITEMS.amethyst, name: "Amethyst theme", category: "themes", theme: "amethyst" },
  ...SHOP_TEXTURE_KEYS.map((key) => ({
    key,
    name: `${SHOP_TEXTURE_LABELS[key]} texture`,
    category: "themes" as const,
  })),
  { key: "discord_nitro_month", name: "1 month Discord Nitro Basic", category: "discord" },
  { key: "discord_nitro_year", name: "1 year Discord Nitro Basic", category: "discord" },
  { key: "discord_nitro_full_month", name: "1 month Discord Nitro", category: "discord" },
  { key: "discord_nitro_full_year", name: "1 year Discord Nitro", category: "discord" },
  { key: "flowers_500", name: "500 Flowers", category: "discord" },
  { key: "lichess_patron_month", name: "1 month Lichess Patron", category: "lichess" },
];

export const REDEEMABLE_SHOP_ITEM_KEYS = [
  ...SHOP_THEME_KEYS,
  ...(SHOP_TEXTURES_FOR_SALE ? SHOP_TEXTURE_KEYS : []),
  ...MONTHLY_SHOP_ITEM_KEYS,
  "flowers_500",
  "next_prize_tournament_format",
] as const satisfies readonly ShopItemKey[];

export const COIN_TRANSACTION_REASONS = [
  "fine",
  "coin_transfer",
  "puzzle_correct",
  "puzzle_attempted",
  "puzzle_created",
  "puzzle_tagging",
  "shop_redemption",
  "discord_coin_return",
  "discord_activity",
  "discord_wallet_merge",
  "daily_bonus",
  "tournament_bet",
  "tournament_bet_payout",
  "tournament_bet_refund",
  "prediction_order_reserve",
  "prediction_order_refund",
  "prediction_trade_credit",
  "prediction_trade_fee",
  "prediction_market_payout",
  "prediction_reconciliation",
  "prediction_liquidity_funding",
  "game_analysis",
  "opening_publish",
  "opening_purchase",
  "opening_sale",
] as const;

export type CoinTransactionReason = (typeof COIN_TRANSACTION_REASONS)[number];
export type CoinShopRedemptionScope = "shop" | "discord";
