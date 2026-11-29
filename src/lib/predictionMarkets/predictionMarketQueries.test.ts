import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import {
  patchPredictionMarketBooks,
  patchPredictionMarketState,
  predictionMarketBooksQueryOptions,
} from "./predictionMarketQueries";
import type { PredictionMarketState } from "./predictionMarkets";

const state = (id: string, exchangeVolumeCoins: number, bookReadAt: number) =>
  ({
    market: { id, exchangeVolumeCoins },
    bookReadAt,
    book: { yes: { bids: [], asks: [] }, no: { bids: [], asks: [] } },
    fills: [],
    positions: [],
    orders: [],
  }) as unknown as PredictionMarketState;

describe("patchPredictionMarketState", () => {
  it("keeps a newer order book when an older read returns after an order confirmation", () => {
    const queryClient = new QueryClient();
    const marketA = state("market-a", 1, 10);
    const marketB = state("market-b", 2, 10);
    const updatedMarketA = state("market-a", 3, 20);
    const batchKey = predictionMarketBooksQueryOptions("group").queryKey;
    queryClient.setQueryData(batchKey, [marketA, marketB]);

    patchPredictionMarketState(queryClient, updatedMarketA);
    patchPredictionMarketBooks(queryClient, [marketA]);

    expect(queryClient.getQueryData(batchKey)).toMatchObject([
      { market: updatedMarketA.market },
      { market: marketB.market },
    ]);
  });
});
