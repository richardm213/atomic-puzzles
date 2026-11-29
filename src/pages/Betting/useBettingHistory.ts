import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import {
  livePredictionPositionsQueryOptions,
  myPredictionPositionsQueryOptions,
} from "../../lib/betting/bettingQueries";
import type { PredictionMarketGroup } from "../../lib/predictionMarkets/predictionMarkets";
import { buildBetHistory } from "./bettingHistoryModel";

export const useBettingHistory = (
  predictionMarketGroups: PredictionMarketGroup[],
  catalog: { isPending: boolean; error: Error | null },
  username: string | undefined,
  view: "markets" | "mine" | "all" | "suggestions",
) => {
  const live = useQuery({ ...livePredictionPositionsQueryOptions(), enabled: view === "all" });
  const mine = useQuery({
    ...myPredictionPositionsQueryOptions(username ?? ""),
    enabled: view === "mine" && Boolean(username),
  });
  const allHistoryBets = useMemo(
    () =>
      buildBetHistory({
        predictionPositions: live.data?.positions ?? [],
        marketSummaries: live.data?.markets ?? [],
        predictionMarketGroups,
      }).filter((bet) => bet.status === "open"),
    [live.data, predictionMarketGroups],
  );
  const myBets = useMemo(
    () =>
      buildBetHistory({
        predictionPositions: mine.data?.positions ?? [],
        marketSummaries: mine.data?.markets ?? [],
        predictionMarketGroups,
      }),
    [mine.data, predictionMarketGroups],
  );
  const active = view === "mine" ? mine : live;
  return {
    historyLoading: catalog.isPending || active.isPending,
    historyError: catalog.error ?? active.error,
    marketSummaries: active.data?.markets ?? [],
    allHistoryBets,
    pendingBetCount: live.data && !catalog.isPending ? allHistoryBets.length : undefined,
    myBets,
    myPendingBetCount: myBets.filter((bet) => bet.status === "open").length,
  };
};
