import { type QueryClient, queryOptions } from "@tanstack/react-query";

import { fetchMarketSuggestions, fetchPredictionPositions } from "./betting";

export const bettingQueryKeys = {
  predictionPositions: ["betting", "prediction-positions"] as const,
  livePositions: ["betting", "prediction-positions", "live"] as const,
  myPositions: (username: string) => ["betting", "prediction-positions", "mine", username] as const,
  strikePositions: (marketId: string) => ["betting", "strike-positions", marketId] as const,
  suggestions: ["betting", "suggestions"] as const,
};

const historyOptions = (scope: "live" | "mine", username = "") =>
  queryOptions({
    queryKey:
      scope === "live" ? bettingQueryKeys.livePositions : bettingQueryKeys.myPositions(username),
    queryFn: ({ signal }) => fetchPredictionPositions(undefined, signal, scope),
    staleTime: 0,
    // The version feed reconciles history while the betting page is mounted.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

export const livePredictionPositionsQueryOptions = () => historyOptions("live");
export const myPredictionPositionsQueryOptions = (username: string) =>
  historyOptions("mine", username);

export const strikePredictionPositionsQueryOptions = (marketId: string) =>
  queryOptions({
    queryKey: bettingQueryKeys.strikePositions(marketId),
    queryFn: ({ signal }) => fetchPredictionPositions([marketId], signal),
    staleTime: 30_000,
  });

export const refreshPredictionPositions = async (
  queryClient: QueryClient,
  marketIds: readonly string[],
  signal: AbortSignal,
  username: string | undefined,
) => {
  if (!marketIds.length || signal.aborted) return;
  const scoped = new Set(marketIds);
  await Promise.all(
    (["live", "mine"] as const).map(async (scope) => {
      if (scope === "mine" && !username) return;
      const options = historyOptions(scope, username);
      const query = queryClient.getQueryCache().find({ queryKey: options.queryKey, exact: true });
      if (!query?.isActive()) {
        await queryClient.invalidateQueries({
          queryKey: options.queryKey,
          exact: true,
          refetchType: "none",
        });
        return;
      }
      if (query.state.fetchStatus === "fetching") await queryClient.fetchQuery(options);
      if (!query.state.data || !query.isActive() || signal.aborted) return;
      const updates = await Promise.all(
        Array.from({ length: Math.ceil(marketIds.length / 100) }, (_, index) =>
          fetchPredictionPositions(marketIds.slice(index * 100, (index + 1) * 100), signal, scope),
        ),
      );
      if (signal.aborted) return;
      queryClient.setQueryData(
        options.queryKey,
        (previous) =>
          previous && {
            positions: [
              ...previous.positions.filter((position) => !scoped.has(position.marketId)),
              ...updates.flatMap((update) => update.positions),
            ],
            markets: [
              ...previous.markets.filter((market) => !scoped.has(market.id)),
              ...updates.flatMap((update) => update.markets),
            ],
          },
      );
    }),
  );
};

export const marketSuggestionsQueryOptions = () =>
  queryOptions({
    queryKey: bettingQueryKeys.suggestions,
    queryFn: fetchMarketSuggestions,
    staleTime: 10_000,
  });
