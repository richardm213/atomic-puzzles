import { type QueryClient, queryOptions, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { z } from "zod";

import { bettorProfileSchema } from "../../../shared/domain/bettorProfile";
import {
  type PredictionHistoryPeriod,
  predictionPriceHistorySchema,
} from "../../../shared/domain/predictionHistory";
import { predictionTraderHistorySchema } from "../../../shared/domain/predictionTraderHistory";
import { ApiError, postApi } from "../api/postApi";
import {
  fetchPredictionMarketBooks,
  fetchPredictionMarketDetails,
  fetchPredictionMarketGroups,
  type PredictionMarketBook,
  type PredictionMarketDetails,
  type PredictionMarketState,
} from "./predictionMarkets";

export const predictionMarketQueryRoot = ["prediction-market"] as const;
export const bettorProfileQueryOptions = (username: string) =>
  queryOptions({
    queryKey: [...predictionMarketQueryRoot, "bettor-profile", username],
    queryFn: async ({ signal }) => {
      const response = await postApi(
        "/api/betting",
        { action: "bettorProfile", username },
        {
          signal,
          schema: z.object({ result: bettorProfileSchema }),
          errorMessage: "Unable to load this bettor profile.",
          invalidMessage: "The betting service returned an invalid profile.",
        },
      );
      return response.result;
    },
    staleTime: 15_000,
  });

export const predictionTraderHistoryQueryOptions = (marketId: string, username: string) =>
  queryOptions({
    queryKey: [...predictionMarketQueryRoot, "trader-history", marketId, username],
    queryFn: async () => {
      const response = await postApi(
        "/api/betting",
        { action: "exchangeTraderHistory", marketId, username },
        {
          schema: z.object({ result: predictionTraderHistorySchema }),
          errorMessage: "Unable to load transactions.",
          invalidMessage: "Invalid transaction history.",
        },
      );
      return response.result;
    },
    staleTime: 15_000,
  });
export const predictionPriceHistoryQueryOptions = (
  marketId: string,
  period: PredictionHistoryPeriod,
) =>
  queryOptions({
    queryKey: [...predictionMarketQueryRoot, "price-history", marketId, period],
    queryFn: async () => {
      const response = await postApi(
        "/api/betting",
        { action: "exchangePriceHistory", marketId, period },
        {
          schema: z.object({ result: predictionPriceHistorySchema }),
          errorMessage: "Unable to load price history.",
          invalidMessage: "The market returned invalid price history.",
        },
      );
      return response.result;
    },
    staleTime: 60_000,
  });
export const predictionMarketCatalogQueryOptions = () =>
  queryOptions({
    queryKey: [...predictionMarketQueryRoot, "catalog"] as const,
    queryFn: fetchPredictionMarketGroups,
    staleTime: 60_000,
  });
const bookQueryRoot = [...predictionMarketQueryRoot, "books"] as const;
const detailsQueryRoot = [...predictionMarketQueryRoot, "details"] as const;
const latestBook = (previous: PredictionMarketBook | undefined, next: PredictionMarketBook) =>
  previous && (previous.bookReadAt ?? 0) > (next.bookReadAt ?? 0) ? previous : next;
const latestDetails = (
  previous: PredictionMarketDetails | undefined,
  next: PredictionMarketDetails,
) => (previous && (previous.detailsReadAt ?? 0) > (next.detailsReadAt ?? 0) ? previous : next);

export const predictionMarketBooksQueryOptions = (groupId: string) =>
  queryOptions({
    queryKey: [...bookQueryRoot, groupId] as const,
    queryFn: async ({ signal, client, queryKey }) => {
      const books = await fetchPredictionMarketBooks({ groupId }, signal);
      const current = new Map(
        client
          .getQueryData<PredictionMarketBook[]>(queryKey)
          ?.map((book) => [book.market.id, book]),
      );
      return books.map((book) => latestBook(current.get(book.market.id), book));
    },
    staleTime: 1_000,
    refetchInterval: ({ state }) => {
      if (state.error instanceof ApiError && state.error.retryAfterMs > 0) {
        return state.error.retryAfterMs;
      }
      const nextExpiry = Math.min(
        ...(state.data ?? []).map((market) => market.nextOrderExpiry ?? Infinity),
      );
      if (!Number.isFinite(nextExpiry)) return false;
      // The database cleanup can run after the book has already stopped accepting the order.
      return Math.max(250, Math.min(nextExpiry - Date.now() + 100, 2_147_483_647));
    },
    refetchIntervalInBackground: false,
  });

export const predictionMarketDetailsQueryOptions = (
  marketIds: readonly string[],
  username: string | undefined,
  recentTrades: boolean,
) =>
  queryOptions({
    queryKey: [
      ...detailsQueryRoot,
      username ?? "",
      recentTrades,
      [...new Set(marketIds)].sort(),
    ] as const,
    queryFn: async ({ queryKey, signal, client }) => {
      const details = await fetchPredictionMarketDetails(queryKey[4], recentTrades, signal);
      const current = new Map(
        client
          .getQueryData<PredictionMarketDetails[]>(queryKey)
          ?.map((detail) => [detail.marketId, detail]),
      );
      return details.map((detail) => latestDetails(current.get(detail.marketId), detail));
    },
    staleTime: 2_000,
  });

export const usePredictionMarketData = (
  groupId: string,
  username: string | undefined,
  recentTrades = false,
) => {
  const books = useQuery({
    ...predictionMarketBooksQueryOptions(groupId),
    enabled: Boolean(groupId),
  });
  const marketIds = useMemo(() => books.data?.map(({ market }) => market.id) ?? [], [books.data]);
  const details = useQuery({
    ...predictionMarketDetailsQueryOptions(marketIds, username, recentTrades),
    enabled: Boolean(groupId && marketIds.length && (username || recentTrades)),
  });
  const data = useMemo(() => {
    const byId = new Map(details.data?.map((detail) => [detail.marketId, detail]));
    return books.data?.map((book): PredictionMarketState => {
      const detail = byId.get(book.market.id);
      const latest = book.fills[0];
      const fills = detail?.fills ?? [];
      return {
        ...book,
        fills:
          latest && !fills.some((fill) => fill.id === latest.id)
            ? [latest, ...fills].sort(
                (left, right) =>
                  right.createdAt.localeCompare(left.createdAt) || right.id - left.id,
              )
            : fills,
        positions: detail?.positions ?? [],
        historyPositions: detail?.historyPositions ?? [],
        orders: detail?.orders ?? [],
        detailsReadAt: detail?.detailsReadAt,
      };
    });
  }, [books.data, details.data]);
  return { data, marketIds, isPending: books.isPending, error: books.error ?? details.error };
};

export const patchPredictionMarketBooks = (
  queryClient: QueryClient,
  books: PredictionMarketBook[],
) => {
  const changed = new Map(books.map((book) => [book.market.id, book]));
  queryClient.setQueriesData<PredictionMarketBook[]>({ queryKey: bookQueryRoot }, (current) =>
    current?.map((book) => latestBook(book, changed.get(book.market.id) ?? book)),
  );
};

export const patchPredictionMarketDetails = (
  queryClient: QueryClient,
  details: PredictionMarketDetails[],
) => {
  const changed = new Map(details.map((detail) => [detail.marketId, detail]));
  queryClient.setQueriesData<PredictionMarketDetails[]>(
    { queryKey: detailsQueryRoot, type: "active" },
    (current) =>
      current?.map((detail) => latestDetails(detail, changed.get(detail.marketId) ?? detail)),
  );
};

export const patchPredictionMarketState = (
  queryClient: QueryClient,
  state: PredictionMarketState,
) => {
  const {
    market,
    book,
    nextOrderExpiry,
    fills,
    positions,
    historyPositions,
    orders,
    bookReadAt,
    detailsReadAt,
  } = state;
  patchPredictionMarketBooks(queryClient, [
    { market, book, nextOrderExpiry, fills: fills.slice(0, 1), bookReadAt },
  ]);
  queryClient.setQueriesData<PredictionMarketDetails[]>(
    { queryKey: detailsQueryRoot, type: "active" },
    (current) =>
      current?.map((detail) =>
        detail.marketId === market.id
          ? latestDetails(detail, { ...detail, positions, historyPositions, orders, detailsReadAt })
          : detail,
      ),
  );
};
