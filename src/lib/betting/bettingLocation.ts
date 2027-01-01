export type BettingView = "markets" | "mine" | "all" | "suggestions";
export type WinnerPosition = "yes" | "no";
type PredictionMarketCategory = keyof typeof predictionGroupIdByCategory;
const bettingViews: readonly BettingView[] = ["markets", "mine", "all", "suggestions"];
const defaultMarketCategory = "AWC Grand Final";
export const otherMarketCategories: readonly string[] = [
  "AWC 2027",
  "Ban 2026",
  "AWC Losers Final",
  "AWC Losers 5",
  "AWC Winners Final",
  "AWC Losers 4",
  "AWC Semifinals",
  "AWC Losers 3",
  "AWC Losers 2",
  "AWC Quarterfinals",
  "AWC Round of 16",
  "AWC Losers 1",
];
export const predictionGroupIdByCategory = {
  "AWC Grand Final": "awc-2026-grand-final",
  "Grand Final Reset": "awc-2026-grand-final-reset",
  "ASO 2026": "aso-2026-champion",
  "2026 AWC Champion": "awc-2026-champion",
  "AWC 2027": "awc-2027-champion",
  Ban: "ban-2027",
  "Ban 2026": "ban-2026",
  "AWC Losers Final": "awc-2026-losers-final",
  "AWC Winners Final": "awc-2026-finals",
  "AWC Losers 5": "awc-2026-losers-round-5",
  "AWC Semifinals": "awc-2026-semifinals",
  "AWC Losers 4": "awc-2026-losers-round-4",
  "AWC Losers 3": "awc-2026-losers-round-3",
  "AWC Losers 2": "awc-2026-losers-round-2",
  "AWC Quarterfinals": "awc-2026-quarterfinals",
  "AWC Round of 16": "awc-2026-round-of-16",
  "AWC Losers 1": "awc-2026-losers-round-1",
};
export const predictionMarketCategories = Object.keys(
  predictionGroupIdByCategory,
) as PredictionMarketCategory[];
export const isWinnerCategory = (category: string): boolean =>
  isPredictionMarketCategory(category) && predictionGroupIdByCategory[category].endsWith("-champion");
const marketCategorySlug = (category: string): string => {
  const normalizedCategory = category
    .trim()
    .toLowerCase()
    .replace(/^awc\s+/, "");
  const numberedRound = /^round of (\d+)$/.exec(normalizedCategory);
  if (numberedRound) return `r${numberedRound[1]}`;
  return normalizedCategory.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
};

const marketCategoryFromSearch = (search: string): PredictionMarketCategory => {
  const requestedMarket = new URLSearchParams(search).get("market") ?? "";
  if (requestedMarket === "markets") return "Ban";
  if (requestedMarket === "finals") return defaultMarketCategory;
  if (requestedMarket === "champion") return "2026 AWC Champion";
  return (
    predictionMarketCategories.find(
      (category) => marketCategorySlug(category) === requestedMarket,
    ) ?? defaultMarketCategory
  );
};

export const isPredictionMarketCategory = (
  category: string,
): category is PredictionMarketCategory => Object.hasOwn(predictionGroupIdByCategory, category);

const bettingViewFromSearch = (search: string): BettingView => {
  const requestedView = new URLSearchParams(search).get("view") ?? "";
  return bettingViews.includes(requestedView as BettingView)
    ? (requestedView as BettingView)
    : "markets";
};

export const bettingLocationFromSearch = (search: string) => {
  return {
    view: bettingViewFromSearch(search),
    marketCategory: marketCategoryFromSearch(search),
    winnerPosition: new URLSearchParams(search).get("side") === "no" ? "no" : "yes",
  } satisfies {
    view: BettingView;
    marketCategory: PredictionMarketCategory;
    winnerPosition: WinnerPosition;
  };
};

export const readBettingLocation = () =>
  bettingLocationFromSearch(typeof window === "undefined" ? "" : window.location.search);

export const predictionMarketGroupFromPath = (pathname: string) =>
  pathname.split("/").filter(Boolean).at(-1) ?? "";

export const writeBettingLocation = (
  view: BettingView,
  category: PredictionMarketCategory,
  position: WinnerPosition,
  push = false,
) => {
  const url = new URL(window.location.href);
  const { searchParams } = url;
  searchParams.set("view", view);
  if (view === "markets") searchParams.set("market", marketCategorySlug(category));
  else searchParams.delete("market");
  if (view === "markets" && isWinnerCategory(category)) searchParams.set("side", position);
  else searchParams.delete("side");
  if (view !== "all") {
    for (const filter of ["bettor", "strike", "status"]) searchParams.delete(filter);
  }
  if (url.href === window.location.href) return;
  if (push) window.history.pushState({}, "", url);
  else window.history.replaceState({}, "", url);
};
