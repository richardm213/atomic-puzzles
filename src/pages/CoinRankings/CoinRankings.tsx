import "./CoinRankings.css";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

import { isShopTextureKey, SHOP_TEXTURE_LABELS } from "../../../shared/domain/coins";
import {
  describeDiscordCoinTransaction,
  isDiscordShopTransfer,
} from "../../../shared/domain/discordCoinTransactions";
import { DataTable } from "../../components/DataTable/DataTable";
import { SortableTableHeader } from "../../components/DataTable/SortableTableHeader";
import { InlineState } from "../../components/InlineState/InlineState";
import { PaginationRow } from "../../components/PaginationRow/PaginationRow";
import { RouteLoadingFallback } from "../../components/RouteLoadingFallback/RouteLoadingFallback";
import { Seo } from "../../components/Seo/Seo";
import { usePlayerDisplayNames } from "../../hooks/usePlayerDisplayNames";
import { useTableSort } from "../../hooks/useTableSort";
import {
  formatCoinAmount,
  formatCoinBalance,
  formatSignedCoinValue,
} from "../../lib/coins/coinDisplay";
import {
  coinRankingsQueryOptions,
  coinTransactionsQueryOptions,
} from "../../lib/coins/coinQueries";
import type { CoinTransaction, CoinTransactionReason } from "../../lib/coins/coins";
import { appAssetPath } from "../../utils/appAssetPath";
import { getBrowserStorageJson, setBrowserStorageJson } from "../../utils/browserStorage";
import { getErrorMessage } from "../../utils/errors";
import { formatLocalDateTime } from "../../utils/formatters";

type CoinView = "rankings" | "transactions";
const rankingColumns = [
  { key: "rank", label: "#" },
  { key: "username", label: "Player" },
  { key: "netWorth", label: "Net Worth" },
  { key: "balance", label: "Balance" },
  { key: "inBets", label: "In Bets" },
  { key: "realizedPnl", label: "P&L" },
] as const;
type CoinRankingSortKey = (typeof rankingColumns)[number]["key"];

const pnlExplanation =
  "Lifetime betting profit and loss. Coins returned from settled bets and closed trades minus their cost and trading fees.";

type TransactionCategory =
  | "fines"
  | "gifts"
  | "solves"
  | "submissions"
  | "tagging"
  | "purchases"
  | "discord"
  | "game-analysis"
  | "bonuses"
  | "bets";

const filterStorageKey = "atomic-puzzles.coin-transaction-filters";
const transactionFilters: { key: TransactionCategory; label: string }[] = [
  { key: "fines", label: "Fines" },
  { key: "gifts", label: "Gifts" },
  { key: "solves", label: "Puzzle solves" },
  { key: "submissions", label: "Puzzle submissions" },
  { key: "tagging", label: "Tagging" },
  { key: "purchases", label: "Shop & openings" },
  { key: "discord", label: "Discord" },
  { key: "game-analysis", label: "Game analysis" },
  { key: "bonuses", label: "Daily bonuses" },
  { key: "bets", label: "Tournament bets" },
];
const allTransactionCategories = transactionFilters.map(({ key }) => key);

const reasonCategory: Record<CoinTransactionReason, TransactionCategory> = {
  fine: "fines",
  coin_transfer: "gifts",
  puzzle_correct: "solves",
  puzzle_attempted: "solves",
  puzzle_created: "submissions",
  puzzle_tagging: "tagging",
  shop_redemption: "purchases",
  discord_coin_return: "discord",
  discord_activity: "discord",
  discord_wallet_merge: "discord",
  daily_bonus: "bonuses",
  tournament_bet: "bets",
  tournament_bet_payout: "bets",
  tournament_bet_refund: "bets",
  prediction_order_reserve: "bets",
  prediction_order_refund: "bets",
  prediction_trade_credit: "bets",
  prediction_trade_fee: "bets",
  prediction_market_payout: "bets",
  prediction_reconciliation: "bets",
  prediction_liquidity_funding: "bets",
  game_analysis: "game-analysis",
  opening_publish: "purchases",
  opening_purchase: "purchases",
  opening_sale: "purchases",
};

const selectedReasonsFor = (categories: TransactionCategory[]) =>
  (Object.entries(reasonCategory) as [CoinTransactionReason, TransactionCategory][])
    .filter(
      ([reason, category]) =>
        categories.includes(category) ||
        (reason === "shop_redemption" && categories.includes("discord")),
    )
    .map(([reason]) => reason);

const transactionCategory = (transaction: CoinTransaction): TransactionCategory =>
  isDiscordShopTransfer(transaction) ? "discord" : reasonCategory[transaction.reason];

const shopItemLabels: Record<string, string> = {
  theme_red_charcoal: "the Red Charcoal theme",
  theme_amethyst: "the Amethyst theme",
  username_change: "a username change",
  atomicdb_analysis_12h: "AtomicDB analysis",
  alt_check: "an alt check",
  game_analysis: "Game analysis",
  discord_nitro_month: "Discord Nitro Basic",
  discord_nitro_year: "Discord Nitro Basic",
  discord_nitro_full_month: "Discord Nitro Nitro",
  discord_nitro_full_year: "Discord Nitro Nitro",
  flowers_500: "flowers",
  lichess_patron_month: "Lichess Patron",
  next_prize_tournament_format: "tournament format",
};

const metadataString = (transaction: CoinTransaction, key: string): string => {
  const value = transaction.metadata[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
};

const transactionDescription = (transaction: CoinTransaction) => {
  const discordDescription = describeDiscordCoinTransaction(transaction);
  if (discordDescription) return discordDescription;
  if (transaction.reason === "fine") {
    const category = metadataString(transaction, "category");
    const reason = metadataString(transaction, "reason");
    const label = category === "abuse" ? "Fine · Abuse" : "Fine";
    return reason ? `${label} — ${reason}` : label;
  }
  const puzzleId = metadataString(transaction, "puzzleId");
  if (transaction.reason === "coin_transfer") {
    const otherPlayer = metadataString(
      transaction,
      transaction.amount < 0 ? "recipient" : "sender",
    );
    return otherPlayer
      ? `${transaction.amount < 0 ? "Gifted coins to" : "Received coins from"} ${otherPlayer}`
      : transaction.amount < 0
        ? "Sent a coin gift"
        : "Received a coin gift";
  }
  if (transaction.reason === "puzzle_correct") {
    return puzzleId ? `Solved puzzle #${puzzleId}` : "Solved a puzzle";
  }
  if (transaction.reason === "puzzle_attempted") {
    if (transaction.amount < 0) {
      return puzzleId ? `Incorrect on puzzle #${puzzleId}` : "Incorrect puzzle attempt";
    }
    return "Solved a puzzle";
  }
  if (transaction.reason === "puzzle_created") {
    return puzzleId ? `Submitted puzzle #${puzzleId}` : "Submitted a puzzle";
  }
  if (transaction.reason === "puzzle_tagging") {
    const action = metadataString(transaction, "action");
    if (action === "reward_reversed") {
      return `Tag reward reversed${puzzleId ? ` on puzzle #${puzzleId}` : ""}`;
    }
    const verb =
      action === "proposed" ? "Proposed" : action === "downvoted" ? "Downvoted" : "Upvoted";
    return `${verb} a tag${puzzleId ? ` on puzzle #${puzzleId}` : ""}`;
  }
  if (transaction.reason === "shop_redemption") {
    const itemKey = metadataString(transaction, "itemKey");
    const itemLabel = isShopTextureKey(itemKey)
      ? `the ${SHOP_TEXTURE_LABELS[itemKey]} texture`
      : (shopItemLabels[itemKey] ?? "a shop item");
    return `${transaction.amount > 0 ? "Refunded" : "Purchased"} ${itemLabel}`;
  }
  if (transaction.reason === "opening_publish")
    return `Published opening · ${metadataString(transaction, "title")}`;
  if (transaction.reason === "opening_purchase")
    return `Purchased opening · ${metadataString(transaction, "title")}`;
  if (transaction.reason === "opening_sale")
    return `Opening sale · ${metadataString(transaction, "title")}`;
  if (transaction.reason === "game_analysis") {
    const gameId = metadataString(transaction, "gameId");
    return transaction.amount > 0
      ? `Game analysis refunded${gameId ? ` · ${gameId}` : ""}`
      : `Analyzed game${gameId ? ` · ${gameId}` : ""}`;
  }
  if (
    transaction.reason.startsWith("prediction_") ||
    transaction.reason.startsWith("tournament_bet")
  )
    return "Betting transaction";
  return "Claimed daily bonus";
};

const readSavedFilters = (): TransactionCategory[] => {
  const saved = getBrowserStorageJson<unknown>("local", filterStorageKey, null);
  if (Array.isArray(saved)) {
    const migrated = saved.includes("purchases") ? [...saved, "game-analysis", "discord"] : saved;
    if (
      allTransactionCategories.every(
        (category) => category === "tagging" || category === "fines" || migrated.includes(category),
      )
    ) {
      return allTransactionCategories;
    }
    return allTransactionCategories.filter((category) => migrated.includes(category));
  }
  const categories =
    saved && typeof saved === "object" && "categories" in saved ? saved.categories : null;
  if (!Array.isArray(categories)) return allTransactionCategories;
  const version = saved && typeof saved === "object" && "version" in saved ? saved.version : null;
  const migrated =
    version === 3
      ? categories
      : [
          ...categories,
          ...(version === 2 ? [] : ["fines"]),
          ...(categories.includes("purchases") ? ["discord"] : []),
        ];
  return allTransactionCategories.filter((category) => migrated.includes(category));
};

export const CoinRankingsPage = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: "/rankings/coins" });
  const search = useSearch({ from: "/rankings/coins" });
  const view = search.view ?? "rankings";
  const usernameFilter = search.player ?? "";
  const setView = (next: CoinView) =>
    void navigate({
      search: { ...search, view: next === "transactions" ? next : undefined },
      resetScroll: false,
    });
  const setUsernameFilter = (player: string) =>
    void navigate({
      search: { ...search, player: player || undefined },
      resetScroll: false,
    });
  const [transactionPage, setTransactionPage] = useState(1);
  const [usernameDraft, setUsernameDraft] = useState(usernameFilter);
  useEffect(() => {
    setUsernameDraft(usernameFilter);
    setTransactionPage(1);
  }, [usernameFilter]);
  const [selectedCategories, setSelectedCategories] =
    useState<TransactionCategory[]>(readSavedFilters);
  const selectedReasons = useMemo(
    () => selectedReasonsFor(selectedCategories),
    [selectedCategories],
  );
  const includeDiscord = selectedCategories.includes("discord");
  const includeShop = selectedCategories.includes("purchases");
  const shopRedemptionScope =
    includeDiscord === includeShop ? undefined : includeDiscord ? "discord" : "shop";
  const rankingsQuery = useQuery({
    ...coinRankingsQueryOptions(),
    enabled: view === "rankings",
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const displayName = usePlayerDisplayNames();
  const { changeSort, sortDirection, sortKey } = useTableSort<CoinRankingSortKey>({
    initialKey: "netWorth",
    getDefaultDirection: (key) => (key === "rank" || key === "username" ? "asc" : "desc"),
  });
  const transactionsQuery = useQuery({
    ...coinTransactionsQueryOptions(
      selectedReasons,
      transactionPage,
      usernameFilter,
      shopRedemptionScope,
    ),
    enabled: view === "transactions" && selectedReasons.length > 0,
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  const rankings = useMemo(() => {
    const rows = (rankingsQuery.data ?? []).map((entry, index) => ({
      ...entry,
      label: displayName(entry.username).label,
      rank: index + 1,
    }));
    const direction = sortDirection === "asc" ? 1 : -1;
    return rows.sort((left, right) => {
      const comparison =
        sortKey === "username"
          ? left.label.localeCompare(right.label)
          : left[sortKey] - right[sortKey];
      return direction * comparison || left.rank - right.rank;
    });
  }, [displayName, rankingsQuery.data, sortDirection, sortKey]);
  const transactions = useMemo(
    () => transactionsQuery.data?.transactions ?? [],
    [transactionsQuery.data],
  );
  const transactionTotalPages = transactionsQuery.data?.totalPages ?? 1;
  const filteredTransactions = useMemo(
    () =>
      transactions.filter(
        (transaction) =>
          selectedCategories.includes(transactionCategory(transaction)) &&
          (!usernameFilter || transaction.username === usernameFilter),
      ),
    [selectedCategories, transactions, usernameFilter],
  );

  useEffect(() => {
    if (
      !transactionsQuery.isPlaceholderData &&
      transactionsQuery.data &&
      transactionPage > transactionTotalPages
    ) {
      setTransactionPage(transactionTotalPages);
    }
  }, [
    transactionPage,
    transactionTotalPages,
    transactionsQuery.data,
    transactionsQuery.isPlaceholderData,
  ]);

  useEffect(() => {
    if (
      view !== "transactions" ||
      selectedReasons.length === 0 ||
      !transactionsQuery.data ||
      transactionsQuery.isPlaceholderData ||
      transactionPage >= transactionTotalPages
    )
      return;
    void queryClient.prefetchQuery(
      coinTransactionsQueryOptions(
        selectedReasons,
        transactionPage + 1,
        usernameFilter,
        shopRedemptionScope,
      ),
    );
  }, [
    queryClient,
    selectedReasons,
    transactionPage,
    transactionTotalPages,
    transactionsQuery.data,
    transactionsQuery.isPlaceholderData,
    shopRedemptionScope,
    usernameFilter,
    view,
  ]);

  if (view === "rankings" && rankingsQuery.isPending && rankings.length === 0)
    return <RouteLoadingFallback />;

  const rankingsError = rankingsQuery.error
    ? getErrorMessage(rankingsQuery.error, "Unable to load coin rankings.")
    : "";
  const transactionsError = transactionsQuery.error
    ? getErrorMessage(transactionsQuery.error, "Unable to load coin transactions.")
    : "";

  const updateCategories = (categories: TransactionCategory[]) => {
    setTransactionPage(1);
    setSelectedCategories(categories);
    setBrowserStorageJson("local", filterStorageKey, { version: 3, categories });
  };
  const toggleCategory = (category: TransactionCategory, checked: boolean) =>
    updateCategories(
      checked
        ? [...selectedCategories, category]
        : selectedCategories.filter((entry) => entry !== category),
    );

  return (
    <div className="rankingsPage">
      <Seo
        title="Coin rankings"
        description="See Atomic Coin balances and recent transactions for Atomic Puzzles players."
        path="/rankings/coins"
      />
      <div className="panel rankingsPanel coinRankingsPanel">
        <h1 className="coinRankingsTitle">
          <img src={appAssetPath("/images/coins/gold-coin-stack-v2.webp")} alt="" />
          Coin Rankings
        </h1>

        <div className="coinRankingsViewTabs" role="tablist" aria-label="Coin activity view">
          <button
            type="button"
            role="tab"
            aria-selected={view === "rankings"}
            aria-controls="coin-rankings-view"
            onClick={() => setView("rankings")}
          >
            Rankings
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "transactions"}
            aria-controls="coin-transactions-view"
            onClick={() => setView("transactions")}
          >
            Transactions
          </button>
        </div>

        {view === "rankings" ? (
          <section id="coin-rankings-view" role="tabpanel">
            {rankingsError ? <InlineState kind="error">{rankingsError}</InlineState> : null}

            {!rankingsError && rankings.length === 0 ? (
              <InlineState kind="empty">No coin balances are available yet.</InlineState>
            ) : null}

            {!rankingsError && rankings.length > 0 ? (
              <>
                <div className="rankingsMeta coinRankingsMeta">
                  <Link className="rankingsMetaLink" to="/shop/how-coins-work">
                    How to earn coins
                  </Link>
                </div>

                <DataTable
                  wrapperClassName="rankingsTableWrap coinRankingsTableWrap"
                  className="rankingsTable coinLeaderboardTable"
                >
                  <thead>
                    <tr>
                      {rankingColumns.map(({ key, label }) => (
                        <SortableTableHeader
                          key={key}
                          {...(key === "rank" ? { accessibleLabel: "Rank" } : {})}
                          active={sortKey === key}
                          direction={sortDirection}
                          label={label}
                          onSort={() => changeSort(key)}
                          title={
                            key === "realizedPnl"
                              ? pnlExplanation
                              : key === "netWorth"
                                ? "Coin balance plus coins committed to open bets."
                                : undefined
                          }
                        />
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rankings.map((entry) => (
                      <tr key={entry.username}>
                        <td className="coinRankPosition">{entry.rank}</td>
                        <td>
                          <Link
                            className="rankingLink"
                            to="/@/$username/puzzles"
                            params={{ username: entry.username }}
                            title={entry.label !== entry.username ? entry.username : undefined}
                          >
                            {entry.label}
                          </Link>
                        </td>
                        <td className="coinAmount coinNetWorth" data-label="Net Worth">
                          {formatCoinBalance(entry.netWorth)}
                        </td>
                        <td className="coinAmount" data-label="Balance">
                          {formatCoinBalance(entry.balance)}
                        </td>
                        <td className="coinAmount" data-label="In Bets">
                          {formatCoinBalance(entry.inBets)}
                        </td>
                        <td
                          className="coinAmount"
                          data-label="P&L"
                          data-pnl={Math.sign(Math.round(entry.realizedPnl * 100))}
                          title={pnlExplanation}
                        >
                          {formatSignedCoinValue(entry.realizedPnl)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
              </>
            ) : null}
          </section>
        ) : (
          <section id="coin-transactions-view" role="tabpanel">
            <form
              className="coinTransactionUsernameFilter"
              onSubmit={(event) => {
                event.preventDefault();
                setUsernameFilter(usernameDraft.trim().toLowerCase());
                setTransactionPage(1);
              }}
            >
              <label htmlFor="coin-transaction-username">Player</label>
              <div>
                <input
                  id="coin-transaction-username"
                  type="text"
                  value={usernameDraft}
                  onChange={(event) => setUsernameDraft(event.target.value)}
                  placeholder="username"
                  autoComplete="off"
                  maxLength={100}
                  pattern="[A-Za-z0-9_-]+"
                />
                <button type="submit">Filter</button>
                {usernameFilter ? (
                  <button
                    type="button"
                    className="isSecondary"
                    onClick={() => {
                      setUsernameDraft("");
                      setUsernameFilter("");
                      setTransactionPage(1);
                    }}
                  >
                    Clear player
                  </button>
                ) : null}
              </div>
            </form>

            <fieldset className="coinTransactionFilters">
              <legend>Show transactions</legend>
              <div>
                {transactionFilters.map((filter) => (
                  <label key={filter.key}>
                    <input
                      type="checkbox"
                      checked={selectedCategories.includes(filter.key)}
                      onChange={(event) => toggleCategory(filter.key, event.target.checked)}
                    />
                    {filter.label}
                  </label>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    updateCategories(
                      selectedCategories.length < allTransactionCategories.length
                        ? allTransactionCategories
                        : [],
                    )
                  }
                >
                  {selectedCategories.length < allTransactionCategories.length
                    ? "Select all"
                    : "Clear all"}
                </button>
              </div>
            </fieldset>

            {selectedReasons.length > 0 && transactionsQuery.isPending ? (
              <InlineState role="status">Loading transactions…</InlineState>
            ) : null}
            {transactionsError ? <InlineState kind="error">{transactionsError}</InlineState> : null}
            {selectedReasons.length > 0 &&
            !transactionsQuery.isPending &&
            !transactionsError &&
            transactions.length === 0 ? (
              <InlineState kind="empty">No coin transactions are available yet.</InlineState>
            ) : null}
            {selectedReasons.length === 0 ||
            (!transactionsQuery.isPending &&
              !transactionsError &&
              transactions.length > 0 &&
              filteredTransactions.length === 0) ? (
              <InlineState kind="empty">No transactions match the selected filters.</InlineState>
            ) : null}

            {!transactionsError && filteredTransactions.length > 0 ? (
              <>
                <DataTable
                  wrapperClassName="rankingsTableWrap coinRankingsTableWrap"
                  className="rankingsTable coinTransactionsTable"
                >
                  <thead>
                    <tr>
                      <th scope="col">Player</th>
                      <th scope="col">Activity</th>
                      <th scope="col">Date</th>
                      <th scope="col">Coins</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTransactions.map((transaction) => (
                      <tr key={transaction.id}>
                        <td>
                          <Link
                            className="rankingLink"
                            to="/@/$username/puzzles"
                            params={{ username: transaction.username }}
                            title={transaction.username}
                          >
                            {displayName(transaction.username).label}
                          </Link>
                        </td>
                        <td>{transaction.description ?? transactionDescription(transaction)}</td>
                        <td>
                          <time dateTime={transaction.createdAt}>
                            {formatLocalDateTime(transaction.createdAt)}
                          </time>
                        </td>
                        <td
                          className={`coinTransactionAmount ${
                            transaction.amount > 0 ? "isPositive" : "isNegative"
                          }`}
                        >
                          {formatCoinAmount(transaction.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </DataTable>
                <div className="coinTransactionsPagination">
                  <PaginationRow
                    currentPage={transactionPage}
                    totalPages={transactionTotalPages}
                    onPageChange={setTransactionPage}
                    disabled={transactionsQuery.isFetching}
                    ariaLabel="Coin transaction pages"
                  />
                </div>
              </>
            ) : null}
          </section>
        )}
      </div>
    </div>
  );
};
