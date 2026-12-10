import { type QueryClient, queryOptions } from "@tanstack/react-query";

import type { CoinShopRedemptionScope, ShopThemeKey } from "../../../shared/domain/coins";
import {
  getBrowserStorageJson,
  removeBrowserStorageItem,
  setBrowserStorageJson,
} from "../../utils/browserStorage";
import { normalizeUsername } from "../../utils/playerNames";
import {
  checkShopThemeAccess,
  type CoinSummary,
  fetchCoinRankings,
  fetchCoinSummary,
  fetchCoinTransactions,
  fetchRedemptionHistory,
} from "./coins";

export const coinQueryKeys = {
  rankings: ["coins", "rankings"] as const,
  transactions: (
    reasons: string[],
    page: number,
    username: string,
    shopRedemptionScope?: CoinShopRedemptionScope,
  ) => ["coins", "transactions", username, page, shopRedemptionScope, ...reasons] as const,
  summary: (username: string) => ["coins", "summary", username] as const,
  redemptionHistory: (username: string) => ["coins", "redemption-history", username] as const,
  themeAccess: (username: string, itemKey: ShopThemeKey) =>
    ["coins", "theme-access", username, itemKey] as const,
};

const themeAccessStorageKey = (username: string, itemKey: ShopThemeKey) =>
  `atomic-puzzles.theme-access.${username}.${itemKey}`;

const storeShopThemeAccess = (username: string, itemKey: ShopThemeKey, owned: boolean): void => {
  if (!username) return;
  const key = themeAccessStorageKey(username, itemKey);
  if (owned) setBrowserStorageJson("local", key, Date.now());
  else removeBrowserStorageItem("local", key);
};

export const rememberShopThemePurchase = (
  client: QueryClient,
  username: string,
  itemKey: ShopThemeKey,
): void => {
  const account = normalizeUsername(username);
  const queryKey = coinQueryKeys.themeAccess(account, itemKey);
  void client.cancelQueries({ queryKey, exact: true });
  storeShopThemeAccess(account, itemKey, true);
  client.setQueryData(queryKey, true);
};

export const shopThemeAccessQueryOptions = (username: string, itemKey: ShopThemeKey) => {
  const account = normalizeUsername(username);
  const savedAt = () => getBrowserStorageJson("local", themeAccessStorageKey(account, itemKey), 0);
  return queryOptions({
    queryKey: coinQueryKeys.themeAccess(account, itemKey),
    queryFn: async ({ signal }) => {
      const owned = await checkShopThemeAccess(itemKey, signal);
      if (!signal.aborted) storeShopThemeAccess(account, itemKey, owned);
      return owned;
    },
    initialData: () => {
      const timestamp = savedAt();
      return Number.isFinite(timestamp) && timestamp > 0 ? true : undefined;
    },
    initialDataUpdatedAt: savedAt,
    staleTime: 24 * 60 * 60 * 1_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
};

export const coinRankingsQueryOptions = () =>
  queryOptions({
    queryKey: coinQueryKeys.rankings,
    queryFn: fetchCoinRankings,
    staleTime: 30_000,
  });

export const coinTransactionsQueryOptions = (
  reasons: Parameters<typeof fetchCoinTransactions>[0],
  page: number,
  username: string,
  shopRedemptionScope?: CoinShopRedemptionScope,
) =>
  queryOptions({
    queryKey: coinQueryKeys.transactions(reasons ?? [], page, username, shopRedemptionScope),
    queryFn: () => fetchCoinTransactions(reasons, page, username, shopRedemptionScope),
    staleTime: 30_000,
  });

export const coinSummaryQueryOptions = (username: string) =>
  queryOptions({
    queryKey: coinQueryKeys.summary(username),
    queryFn: fetchCoinSummary,
    staleTime: 15_000,
  });

export const updateCachedCoinBalance = (
  queryClient: QueryClient,
  username: string,
  balance: number,
): void => {
  queryClient.setQueryData<CoinSummary>(coinQueryKeys.summary(username), (current) =>
    current ? { ...current, balance } : current,
  );
  void queryClient.invalidateQueries(
    { queryKey: coinQueryKeys.summary(username), exact: true },
    { cancelRefetch: false },
  );
};

export const updateCachedCoinBalanceByDelta = (
  queryClient: QueryClient,
  username: string,
  delta: number,
): void => {
  if (!Number.isFinite(delta) || delta === 0) return;
  queryClient.setQueryData<CoinSummary>(coinQueryKeys.summary(username), (current) =>
    current ? { ...current, balance: current.balance + delta } : current,
  );
};

export const redemptionHistoryQueryOptions = (username: string) =>
  queryOptions({
    queryKey: coinQueryKeys.redemptionHistory(username),
    queryFn: fetchRedemptionHistory,
    staleTime: 15_000,
  });
