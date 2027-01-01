import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";

import { useAuth } from "../../context/AuthContext";
import { useMarketDeadlineClock } from "../../hooks/useMarketDeadlineClock";
import { usePersistedState } from "../../hooks/usePersistedState";
import {
  findCurrentTournamentOpponent,
  isRestrictedPredictionOrder,
} from "../../lib/betting/betting";
import {
  type BettingView,
  isPredictionMarketCategory,
  isWinnerCategory,
  predictionGroupIdByCategory,
  readBettingLocation,
  type WinnerPosition,
  writeBettingLocation,
} from "../../lib/betting/bettingLocation";
import { coinNetWorth } from "../../lib/coins/coinDisplay";
import { coinSummaryQueryOptions, updateCachedCoinBalance } from "../../lib/coins/coinQueries";
import {
  tournamentBracketQueryOptions,
  tournamentPlayerCountriesQueryOptions,
} from "../../lib/matches/tournamentQueries";
import {
  patchPredictionMarketState,
  predictionMarketCatalogQueryOptions,
  usePredictionMarketData,
} from "../../lib/predictionMarkets/predictionMarketQueries";
import { usePredictionMarketRealtime } from "../../lib/predictionMarkets/predictionMarketRealtime";
import {
  availablePredictionContracts,
  comparePredictionMarketPriority,
  isPendingPredictionOrder,
  isPredictionTradingOpen,
  placePredictionOrder,
  type PredictionMarketDefinition,
  type PredictionMarketState,
  predictionMarketVolume,
  type PredictionOrderSide,
  type PredictionOutcome,
  sortPredictionMarketsByChance,
  suggestedPredictionPrice,
} from "../../lib/predictionMarkets/predictionMarkets";
import { personalMarketPnl } from "./bettingHistoryModel";
import { useBettingHistory } from "./useBettingHistory";

type PredictionDisplayMode = "book" | "market";
type PredictionSelection = { marketId: string; outcome: PredictionOutcome };
const predictionDisplayModeSchema = z.enum(["book", "market"]);
const predictionDisplayModeStorageKey = "betting:prediction-display-mode";

export const useBettingWorkspace = () => {
  const { isAuthenticated, isLoading: authLoading, login, user } = useAuth();
  const queryClient = useQueryClient();
  const username = user?.username ?? "anonymous";
  const [{ view, marketCategory, winnerPosition }, setLocation] = useState(readBettingLocation);
  const [predictionSelection, setPredictionSelection] = useState<PredictionSelection | null>(null);
  const [expandedStrike, setExpandedStrike] = useState<PredictionSelection | null>(null);
  const [editingOrderSelection, setEditingOrderContext] = useState<{
    marketId: string;
    outcome: PredictionOutcome;
    orderIds: number[];
  } | null>(null);
  const [predictionPriceInput, setPredictionPriceInput] = useState("50");
  const [predictionSide, setPredictionSide] = useState<PredictionOrderSide>("buy");
  const [predictionQuantityInput, setPredictionQuantityInput] = useState("10");
  const [predictionStakeInput, setPredictionStakeInput] = useState("");
  const [predictionStakeTouched, setPredictionStakeTouched] = useState(false);
  const [predictionDisplayMode, setPredictionDisplayMode] =
    usePersistedState<PredictionDisplayMode>(
      predictionDisplayModeStorageKey,
      predictionDisplayModeSchema,
      "book",
    );
  const [successMessage, setSuccessMessage] = useState("");
  const betSlipRef = useRef<HTMLElement>(null);
  const predictionStakeRef = useRef<HTMLInputElement>(null);

  const predictionCatalogQuery = useQuery(predictionMarketCatalogQueryOptions());
  const predictionMarketGroups = useMemo(
    () => predictionCatalogQuery.data ?? [],
    [predictionCatalogQuery.data],
  );
  const activePredictionGroup = predictionMarketGroups.find(
    (group) => group.id === predictionGroupIdByCategory[marketCategory],
  );
  const coinSummaryQuery = useQuery({
    ...coinSummaryQueryOptions(username),
    enabled: isAuthenticated,
  });
  const countriesQuery = useQuery({
    ...tournamentPlayerCountriesQueryOptions(),
    enabled: view === "mine" || view === "all",
  });
  const awcBracketQuery = useQuery({
    ...tournamentBracketQueryOptions("awc2026"),
    enabled: view === "markets" && isAuthenticated && marketCategory === "2026 AWC Champion",
  });
  const groupId = view === "markets" ? predictionGroupIdByCategory[marketCategory] : "";
  const predictionMarketQuery = usePredictionMarketData(groupId, user?.username);
  const refreshMarket = usePredictionMarketRealtime(queryClient, predictionMarketQuery.marketIds, {
    groupId,
    trackHistory: true,
    username: user?.username,
  });
  const predictionMarketStates = useMemo(
    () => predictionMarketQuery.data ?? [],
    [predictionMarketQuery.data],
  );
  const predictionStateByMarketId = useMemo(
    () => new Map(predictionMarketStates.map((state) => [state.market.id, state])),
    [predictionMarketStates],
  );
  const countryByPlayer = countriesQuery.data ?? {};
  const deadlines = useMemo(
    () => predictionMarketStates.map(({ market }) => market),
    [predictionMarketStates],
  );
  const currentTime = useMarketDeadlineClock(deadlines);
  const history = useBettingHistory(
    predictionMarketGroups,
    predictionCatalogQuery,
    user?.username,
    view,
  );
  const predictionMarketOnlyCategory = groupId.startsWith("ban-");
  const activePredictionDisplayMode: PredictionDisplayMode = predictionMarketOnlyCategory
    ? "market"
    : predictionDisplayMode;
  const activePredictionGroupOpen =
    activePredictionGroup?.markets.some((definition) =>
      isPredictionTradingOpen(predictionStateByMarketId.get(definition.id)?.market, currentTime),
    ) ?? false;
  const activePredictionGroupLoading =
    Boolean(activePredictionGroup) &&
    predictionMarketQuery.isPending &&
    predictionMarketStates.length === 0;
  const sortedActivePredictionMarkets = useMemo(() => {
    const definitions = activePredictionGroup?.markets ?? [];
    if (activePredictionDisplayMode !== "book") {
      return sortPredictionMarketsByChance(definitions, predictionStateByMarketId);
    }
    const displayedOutcome: PredictionOutcome = isWinnerCategory(marketCategory)
      ? winnerPosition
      : "yes";
    return [...definitions].sort((left, right) => {
      const priority = comparePredictionMarketPriority(left, right);
      if (priority) return priority;
      const leftResolved = predictionStateByMarketId.get(left.id)?.market.status === "resolved";
      const rightResolved = predictionStateByMarketId.get(right.id)?.market.status === "resolved";
      if (leftResolved !== rightResolved) return leftResolved ? 1 : -1;
      return (
        suggestedPredictionPrice(right, predictionStateByMarketId.get(right.id), displayedOutcome) -
        suggestedPredictionPrice(left, predictionStateByMarketId.get(left.id), displayedOutcome)
      );
    });
  }, [
    activePredictionDisplayMode,
    activePredictionGroup?.markets,
    marketCategory,
    predictionStateByMarketId,
    winnerPosition,
  ]);
  const activePredictionVolume =
    activePredictionGroup?.markets.reduce(
      (total, definition) =>
        total + predictionMarketVolume(predictionStateByMarketId.get(definition.id)),
      0,
    ) ?? 0;
  const selectedMarket = predictionSelection
    ? activePredictionGroup?.markets.find((market) => market.id === predictionSelection.marketId)
    : undefined;
  const selectedState = selectedMarket && predictionStateByMarketId.get(selectedMarket.id);
  const currentAwcOpponent = findCurrentTournamentOpponent(
    (awcBracketQuery.data?.matches ?? []).map((match) => ({
      p1: match.p1,
      p2: match.p2,
      s1: match.s1,
      s2: match.s2,
      matchId: match.match_id,
    })),
    username,
  );
  const predictionRestrictionFor = (
    definition: PredictionMarketDefinition,
    outcome: PredictionOutcome,
    side: PredictionOrderSide = "buy",
  ) =>
    isRestrictedPredictionOrder({
      groupId: activePredictionGroup?.id,
      marketPlayer: definition.username,
      yesPlayer: definition.outcomeLabels?.yes,
      noPlayer: definition.outcomeLabels?.no,
      username,
      currentOpponent: currentAwcOpponent,
      outcome,
      side,
    });
  const pnl = useMemo(
    () =>
      personalMarketPnl(
        isAuthenticated && view === "markets" ? activePredictionGroup : undefined,
        predictionMarketStates,
        username,
      ),
    [activePredictionGroup, isAuthenticated, predictionMarketStates, username, view],
  );

  const clearSelection = useCallback(() => {
    setPredictionSelection(null);
    setExpandedStrike(null);
    setEditingOrderContext(null);
  }, []);

  useEffect(() => {
    const syncViewFromHistory = () => {
      setLocation(readBettingLocation());
      clearSelection();
    };
    window.addEventListener("popstate", syncViewFromHistory);
    return () => window.removeEventListener("popstate", syncViewFromHistory);
  }, [clearSelection]);

  useEffect(() => {
    writeBettingLocation(view, marketCategory, winnerPosition);
  }, [marketCategory, view, winnerPosition]);

  const selectView = (nextView: BettingView) => {
    if (nextView === view) return;
    writeBettingLocation(nextView, marketCategory, winnerPosition, true);
    setLocation({ view: nextView, marketCategory, winnerPosition });
  };

  const selectMarketCategory = (category: string) => {
    if (!isPredictionMarketCategory(category) || category === marketCategory) return;
    writeBettingLocation("markets", category, winnerPosition, true);
    setLocation({ view: "markets", marketCategory: category, winnerPosition });
    clearSelection();
  };

  const selectWinnerPosition = (position: WinnerPosition) => {
    if (position === winnerPosition) return;
    setLocation({ view, marketCategory, winnerPosition: position });
    setPredictionSelection(null);
  };

  const selectDisplayMode = (mode: PredictionDisplayMode) => {
    setPredictionDisplayMode(mode);
    clearSelection();
    setSuccessMessage("");
  };

  const applyOrderUpdate = (
    { balance, state }: { balance: number; state: PredictionMarketState },
    account = username,
  ) => {
    updateCachedCoinBalance(queryClient, account, balance);
    patchPredictionMarketState(queryClient, state);
    refreshMarket(state.market.id);
  };

  const placePredictionMutation = useMutation({
    mutationFn: placePredictionOrder,
    onSuccess: (result, order) => {
      setSuccessMessage(
        result.cancelledForInsufficientBalance
          ? "Order cancelled because your available coin balance was too low when it matched."
          : order.budgetCoins !== undefined
            ? "Bet placed."
            : "Prediction order placed.",
      );
      setPredictionStakeInput("");
      setPredictionStakeTouched(false);
      applyOrderUpdate(result, order.username);
    },
  });

  const choosePredictionOutcome = (
    marketId: string,
    outcome: PredictionOutcome,
    suggestedPrice: number,
    side: PredictionOrderSide = "buy",
    quantity?: number,
  ) => {
    setPredictionSide(side);
    if (quantity !== undefined) setPredictionQuantityInput(String(quantity));
    setPredictionSelection({ marketId, outcome });
    setExpandedStrike({ marketId, outcome });
    setPredictionPriceInput(String(suggestedPrice));
    setSuccessMessage("");
    placePredictionMutation.reset();
    const isMobile = window.matchMedia("(max-width: 760px)").matches;
    if (isMobile) {
      window.setTimeout(() => {
        betSlipRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 0);
    } else if (activePredictionDisplayMode === "book") {
      window.setTimeout(() => predictionStakeRef.current?.focus(), 0);
    }
  };

  const togglePredictionStrike = (marketId: string) => {
    setExpandedStrike((current) =>
      current?.marketId === marketId
        ? null
        : {
            marketId,
            outcome:
              predictionSelection?.marketId === marketId ? predictionSelection.outcome : "yes",
          },
    );
  };

  const startOrderFromBook = (
    state: PredictionMarketState,
    outcome: PredictionOutcome,
    side: "bid" | "ask",
    price: number,
    quantity: number,
  ) => {
    const available = availablePredictionContracts(state.positions)[outcome];
    const sell = side === "bid" && available >= 1;
    choosePredictionOutcome(
      state.market.id,
      outcome,
      price,
      sell ? "sell" : "buy",
      sell ? Math.min(quantity, Math.floor(available)) : quantity,
    );
  };

  const editingOrders = editingOrderSelection
    ? predictionStateByMarketId
        .get(editingOrderSelection.marketId)
        ?.orders.filter(
          (order) =>
            editingOrderSelection.orderIds.includes(order.id) && isPendingPredictionOrder(order),
        )
    : undefined;
  const editingOrderContext =
    editingOrderSelection && editingOrders?.length
      ? { ...editingOrderSelection, orders: editingOrders }
      : null;
  const auth = { isAuthenticated, authLoading, login, username };
  return {
    view,
    selectView,
    ...history,
    predictionCatalogQuery,
    auth,
    predictionMarketGroups,
    countryByPlayer,
    editingOrderContext,
    setEditingOrderContext,
    applyOrderUpdate,
    browser: {
      marketCategory,
      selectMarketCategory,
      activePredictionGroup,
      predictionMarketOnlyCategory,
      selectDisplayMode,
      predictionCatalogQuery,
      predictionMarketQuery,
      activePredictionDisplayMode,
      activePredictionGroupLoading,
      activePredictionGroupOpen,
      currentTime,
      winnerPosition,
      selectWinnerPosition,
      activePredictionGroupPnl: pnl.total,
      activePredictionVolume,
      sortedActivePredictionMarkets,
      predictionStateByMarketId,
      personalPredictionPnlByMarketId: pnl.byMarketId,
      predictionSelection,
      predictionRestrictionFor,
      choosePredictionOutcome,
      isAuthenticated,
      expandedStrike,
      togglePredictionStrike,
      setEditingOrderContext,
      startOrderFromBook,
    },
    ticket: {
      auth,
      group: activePredictionGroup,
      mode: activePredictionDisplayMode,
      winnerMarket: isWinnerCategory(marketCategory),
      definition: selectedMarket,
      state: selectedState,
      selection: predictionSelection,
      setOutcome: (outcome: PredictionOutcome) =>
        setPredictionSelection((current) => (current ? { ...current, outcome } : null)),
      restrictionFor: predictionRestrictionFor,
      balance: coinSummaryQuery.data?.balance ?? 0,
      netWorth: coinNetWorth(coinSummaryQuery.data),
      currentTime,
      betSlipRef,
      predictionStakeRef,
      side: predictionSide,
      setSide: setPredictionSide,
      priceInput: predictionPriceInput,
      setPriceInput: setPredictionPriceInput,
      quantityInput: predictionQuantityInput,
      setQuantityInput: setPredictionQuantityInput,
      stakeInput: predictionStakeInput,
      setStakeInput: setPredictionStakeInput,
      stakeTouched: predictionStakeTouched,
      setStakeTouched: setPredictionStakeTouched,
      mutation: placePredictionMutation,
      successMessage,
      clearSuccess: () => setSuccessMessage(""),
    },
  };
};
