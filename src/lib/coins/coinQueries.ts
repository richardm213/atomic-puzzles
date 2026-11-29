import { type QueryClient, queryOptions } from "@tanstack/react-query";

import {
  checkRedCharcoalAccess,
  type CoinSummary,
  fetchCoinRankings,
  fetchCoinSummary,
  fetchCoinTransactions,
  fetchRedemptionHistory,
} from "./coins";

export const coinQueryKeys = {
  rankings: ["coins", "rankings"] as const,
  transactions: (reasons: string[], page: number, username: string) =>
    ["coins", "transactions", username, page, ...reasons] as const,
  summary: (username: string) => ["coins", "summary", username] as const,
  redemptionHistory: (username: string) => ["coins", "redemption-history", username] as const,
  redCharcoalAccess: (username: string) => ["coins", "red-charcoal-access", username] as const,
};

export const redCharcoalAccessQueryOptions = (username: string) =>
  queryOptions({
    queryKey: coinQueryKeys.redCharcoalAccess(username),
    queryFn: checkRedCharcoalAccess,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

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
) =>
  queryOptions({
    queryKey: coinQueryKeys.transactions(reasons ?? [], page, username),
    queryFn: () => fetchCoinTransactions(reasons, page, username),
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
    current ? { ...current, balance: Math.max(0, current.balance + delta) } : current,
  );
};

export const redemptionHistoryQueryOptions = (username: string) =>
  queryOptions({
    queryKey: coinQueryKeys.redemptionHistory(username),
    queryFn: fetchRedemptionHistory,
    staleTime: 15_000,
  });
