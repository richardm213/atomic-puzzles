import { faCircleInfo } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";

import { DataTable } from "../../components/DataTable/DataTable";
import { SortableTableHeader } from "../../components/DataTable/SortableTableHeader";
import { InlineState } from "../../components/InlineState/InlineState";
import { PlayerLink } from "../../components/PlayerLink/PlayerLink";
import { Seo } from "../../components/Seo/Seo";
import {
  defaultMode,
  isMode,
  isPublicMode,
  type Mode,
  modeLabels,
  publicModeOptions,
  rankingEligibilityByMode,
  yearlyRankingEligibilityByMode,
  yearlyRankingMaxRdByMode,
} from "../../constants/matches";
import { useAppSettings } from "../../context/AppSettings";
import { useRankingsByMonth } from "../../hooks/useRankingsByMonth";
import { useTableSort } from "../../hooks/useTableSort";
import { monthDateFromMonthKey } from "../../lib/archive/leaderboard";
import { formatRankingUpdatedAt } from "../../lib/rankings/formatRankingUpdatedAt";
import {
  latestRankingMatchQueryOptions,
  rankingsForMonthQueryOptions,
  rankingsForYearQueryOptions,
} from "../../lib/rankings/rankingsQueries";
import type { AliasLookup } from "../../lib/users/aliasesLookup";
import { aliasesLookupQueryOptions } from "../../lib/users/aliasQueries";
import { getErrorMessage } from "../../utils/errors";
import { getOpeningDisplayLabel, normalizeOpeningKey } from "../../utils/openings";
import { normalizeUsername } from "../../utils/playerNames";

const monthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const monthlyRankingColumns = [
  { key: "rank", label: "#" },
  { key: "username", label: "Player" },
  { key: "score", label: "Rating" },
  { key: "rd", label: "RD" },
  { key: "games", label: "Games" },
];
const yearlyRankingColumns = monthlyRankingColumns.filter((column) => column.key !== "rd");
type RankingPeriod = "monthly" | "yearly";
const emptyAliasLookup: AliasLookup = new Map();

const getOpeningsForPlayer = (aliasesLookup: AliasLookup, username: string): string[] => {
  const entry = aliasesLookup.get(username) ?? aliasesLookup.get(normalizeUsername(username));
  if (!Array.isArray(entry?.openings)) return [];

  return [
    ...new Set(entry.openings.map((opening) => normalizeOpeningKey(opening)).filter(Boolean)),
  ];
};

const getFirstChessComAlias = (aliasesLookup: AliasLookup, username: string): string => {
  const entry = aliasesLookup.get(username) ?? aliasesLookup.get(normalizeUsername(username));
  return entry?.chessComAliases[0] ?? "";
};

const getFirstPyChessAlias = (aliasesLookup: AliasLookup, username: string): string => {
  const entry = aliasesLookup.get(username) ?? aliasesLookup.get(normalizeUsername(username));
  return (entry?.pyChessAliases[0] ?? "").toLowerCase();
};

const monthLabelFromDate = (date: Date): string =>
  date.toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

const monthKeyFromDate = (date: Date): string =>
  date.toLocaleString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

const monthNameFromDate = (date: Date): string =>
  date.toLocaleString("en-US", {
    month: "short",
    timeZone: "UTC",
  });

const readableMonthLabel = (monthKey: string): string => {
  const date = monthDateFromMonthKey(monthKey);
  if (!date) return monthKey || "Unknown month";
  return monthLabelFromDate(date);
};

const isEligibleForRankings = (
  player: import("../../lib/rankings/rankingsByMonth").RankingPlayer,
  mode: import("../../constants/matches").Mode,
): boolean => {
  const requirement = rankingEligibilityByMode[mode];
  if (!requirement) return true;

  const games = Number(player?.games);
  const rd = Number(player?.rd);
  return (
    games >= requirement.minGames &&
    (requirement.maxRd === null || (Number.isFinite(rd) && rd < requirement.maxRd))
  );
};

const earliestLeaderboardMonth = new Date(Date.UTC(2016, 0, 1));
const earliestWolfrandomLeaderboardMonth = new Date(Date.UTC(2026, 6, 1));
const latestWolfrandomLeaderboardMonth = new Date(Date.UTC(2026, 8, 1));

const supportsWolfrandomLeaderboard = (monthKey: string): boolean => {
  const month = monthDateFromMonthKey(monthKey);
  return Boolean(
    month &&
    month >= earliestWolfrandomLeaderboardMonth &&
    month <= latestWolfrandomLeaderboardMonth,
  );
};

const allLeaderboardMonths = (): string[] => {
  const months: string[] = [];
  const cursor = new Date(earliestLeaderboardMonth);
  const now = new Date();
  const nowUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  while (cursor <= nowUtc) {
    months.push(monthKeyFromDate(cursor));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  return months;
};

const allLeaderboardYears = (): string[] => {
  const now = new Date();
  const years: string[] = [];
  for (
    let year = now.getUTCFullYear();
    year >= earliestLeaderboardMonth.getUTCFullYear();
    year -= 1
  ) {
    years.push(String(year));
  }
  return years;
};

const getInitialRankingsFilters = (selectedPeriod: RankingPeriod, locationSearch = "") => {
  if (typeof window === "undefined") {
    return {
      selectedYear: "",
      selectedMonthName: "",
      selectedMode: defaultMode,
      selectedPeriod,
    };
  }

  const searchParams = new window.URLSearchParams(locationSearch || window.location.search);
  const selectedYear = String(searchParams.get("year") || "").trim();
  const selectedMonthName = String(searchParams.get("month") || "").trim();
  const requestedMode = String(searchParams.get("mode") || "")
    .trim()
    .toLowerCase();
  return {
    selectedYear,
    selectedMonthName,
    selectedMode: isPublicMode(requestedMode) ? requestedMode : defaultMode,
    selectedPeriod,
  };
};

const updateRankingsUrl = (
  selectedYear: string,
  selectedMonthName: string,
  selectedMode: string,
  selectedPeriod: RankingPeriod,
): void => {
  if (typeof window === "undefined" || !selectedYear || !selectedMode) return;

  const searchParams = new window.URLSearchParams(window.location.search);
  searchParams.set("year", selectedYear);
  if (selectedPeriod === "monthly" && selectedMonthName) {
    searchParams.set("month", selectedMonthName);
  } else {
    searchParams.delete("month");
  }
  searchParams.set("mode", selectedMode);
  searchParams.delete("period");
  const nextSearch = searchParams.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
  window.history.replaceState({}, "", nextUrl);
};

const LeaderboardView = ({ selectedPeriod }: { selectedPeriod: RankingPeriod }) => {
  const queryClient = useQueryClient();
  const { hideRankingsOpenings, showChessComRankings } = useAppSettings();
  const locationSearch = useRouterState({ select: (state) => state.location.searchStr });
  const initialFilters = useMemo(
    () => getInitialRankingsFilters(selectedPeriod, locationSearch),
    [locationSearch, selectedPeriod],
  );
  const [selectedYear, setSelectedYear] = useState(initialFilters.selectedYear);
  const [selectedMonthName, setSelectedMonthName] = useState(initialFilters.selectedMonthName);
  const [selectedMode, setSelectedMode] = useState<Mode>(initialFilters.selectedMode);
  const { changeSort, sortDirection, sortKey } = useTableSort<string>({
    initialKey: "rank",
    initialDirection: "asc",
    getDefaultDirection: (key) => (key === "rank" ? "asc" : "desc"),
  });
  const [activeOpeningFilter, setActiveOpeningFilter] = useState("");
  const hasInitializedFiltersRef = useRef(false);

  const allMonthKeys = useMemo(() => allLeaderboardMonths(), []);
  const monthOptions = useMemo(() => [...allMonthKeys].reverse(), [allMonthKeys]);
  const yearOptions = useMemo(() => allLeaderboardYears(), []);

  const selectedMonth = useMemo(() => {
    if (!selectedMonthName || !selectedYear) return "";
    return `${selectedMonthName} ${selectedYear}`;
  }, [selectedMonthName, selectedYear]);
  const { rankingsByMonth, error: monthlyError } = useRankingsByMonth(
    selectedPeriod === "monthly" ? selectedMonth : "",
  );
  const availableModeOptions = useMemo(() => {
    const selectedMonthRankings = rankingsByMonth.get(selectedMonth);
    const selectedMonthHasLoaded = rankingsByMonth.has(selectedMonth);
    const selectedMonthHasAtomic960 = (selectedMonthRankings?.atomic960.players.length ?? 0) > 0;

    return publicModeOptions.filter((mode) => {
      if (selectedPeriod === "yearly") {
        return true;
      }
      if (mode === "wolfrandom") {
        return supportsWolfrandomLeaderboard(selectedMonth);
      }
      if (mode === "atomic960") {
        return !selectedMonthHasLoaded || selectedMonthHasAtomic960;
      }
      return true;
    });
  }, [rankingsByMonth, selectedMonth, selectedPeriod]);
  const numericYear = Number(selectedYear);
  const yearlyRankingsQuery = useQuery({
    ...rankingsForYearQueryOptions(numericYear),
    enabled: selectedPeriod === "yearly" && Number.isInteger(numericYear),
  });
  const error =
    selectedPeriod === "monthly"
      ? monthlyError
      : yearlyRankingsQuery.error
        ? getErrorMessage(yearlyRankingsQuery.error, "Failed to load yearly leaderboard data")
        : "";
  const latestMatchQuery = useQuery(latestRankingMatchQueryOptions());
  const latestMatchTimestamp = latestMatchQuery.data?.start_ts;
  const updatedAtLabel = formatRankingUpdatedAt(latestMatchTimestamp);
  const aliasesQuery = useQuery(aliasesLookupQueryOptions());
  const aliasesLookup = aliasesQuery.data ?? emptyAliasLookup;
  const aliasesLoaded = !aliasesQuery.isPending;

  useEffect(() => {
    if (initialFilters.selectedPeriod === "yearly") {
      const requestedYear = Number(initialFilters.selectedYear);
      if (Number.isInteger(requestedYear) && requestedYear >= 2016) {
        setSelectedYear(String(requestedYear));
        setSelectedMonthName(monthNames[0] ?? "Jan");
        hasInitializedFiltersRef.current = true;
        return;
      }
    }
    const firstWithData =
      monthOptions.find((month) => rankingsByMonth.has(month)) || monthOptions[0] || "";
    const firstDate = monthDateFromMonthKey(firstWithData);
    if (!firstDate) return;

    if (hasInitializedFiltersRef.current) return;

    const fallbackYear = String(firstDate.getUTCFullYear());
    const fallbackMonthName = monthNameFromDate(firstDate);
    const requestedMonthKey =
      initialFilters.selectedYear && initialFilters.selectedMonthName
        ? `${initialFilters.selectedMonthName} ${initialFilters.selectedYear}`
        : "";
    const hasRequestedMonth = requestedMonthKey && monthOptions.includes(requestedMonthKey);

    if (hasInitializedFiltersRef.current) {
      if (hasRequestedMonth) {
        setSelectedYear(initialFilters.selectedYear);
        setSelectedMonthName(initialFilters.selectedMonthName);
        setSelectedMode(initialFilters.selectedMode);
      }
      return;
    }

    setSelectedYear(hasRequestedMonth ? initialFilters.selectedYear : fallbackYear);
    setSelectedMonthName(hasRequestedMonth ? initialFilters.selectedMonthName : fallbackMonthName);
    setSelectedMode(initialFilters.selectedMode);
    hasInitializedFiltersRef.current = true;
  }, [
    initialFilters.selectedMonthName,
    initialFilters.selectedMode,
    initialFilters.selectedPeriod,
    initialFilters.selectedYear,
    monthOptions,
    rankingsByMonth,
  ]);

  const availableMonthsForYear = useMemo(() => {
    if (!selectedYear) return monthNames;
    const availableSet = new Set(
      monthOptions
        .filter((monthKey) => monthKey.endsWith(` ${selectedYear}`))
        .map((monthKey) => monthKey.split(" ")[0]),
    );
    const monthsForYear = monthNames.filter((monthName) => availableSet.has(monthName));
    return monthsForYear.length > 0 ? monthsForYear : monthNames;
  }, [monthOptions, selectedYear]);

  useEffect(() => {
    if (!selectedMonthName || !selectedYear) return;
    if (availableMonthsForYear.includes(selectedMonthName)) return;
    setSelectedMonthName(availableMonthsForYear[0] ?? monthNames[0] ?? "");
  }, [availableMonthsForYear, selectedMonthName, selectedYear]);

  useEffect(() => {
    if (availableModeOptions.includes(selectedMode)) return;
    setSelectedMode(defaultMode);
  }, [availableModeOptions, selectedMode]);

  useEffect(() => {
    updateRankingsUrl(selectedYear, selectedMonthName, selectedMode, selectedPeriod);
  }, [selectedMonthName, selectedMode, selectedPeriod, selectedYear]);

  const selectedPeriodData =
    selectedPeriod === "monthly" ? rankingsByMonth.get(selectedMonth) : yearlyRankingsQuery.data;
  const selectedModeData = selectedPeriodData?.[selectedMode] ?? {
    players: [] as import("../../lib/rankings/rankingsByMonth").RankingPlayer[],
  };
  const selectedMonthIndex = allMonthKeys.indexOf(selectedMonth);
  const hasPreviousMonth = selectedMonthIndex > 0;
  const hasNextMonth = selectedMonthIndex >= 0 && selectedMonthIndex < allMonthKeys.length - 1;
  const eligibilityMinimum =
    selectedPeriod === "yearly"
      ? yearlyRankingEligibilityByMode[selectedMode]
      : rankingEligibilityByMode[selectedMode]?.minGames;
  const players = useMemo(
    () =>
      selectedPeriod === "yearly"
        ? selectedModeData.players
        : selectedModeData.players.filter((player) => isEligibleForRankings(player, selectedMode)),
    [selectedMode, selectedModeData.players, selectedPeriod],
  );
  const activeModeOpeningFilter =
    selectedMode === "wolfrandom" || selectedMode === "atomic960" || hideRankingsOpenings
      ? ""
      : activeOpeningFilter;
  const showChessComPlayers = showChessComRankings && selectedMode !== "atomic960";
  const filteredPlayers = useMemo(() => {
    return players.filter((player) => {
      if (
        activeModeOpeningFilter &&
        !getOpeningsForPlayer(aliasesLookup, player.username).includes(activeModeOpeningFilter)
      ) {
        return false;
      }

      return !showChessComPlayers || Boolean(getFirstChessComAlias(aliasesLookup, player.username));
    });
  }, [activeModeOpeningFilter, aliasesLookup, players, showChessComPlayers]);

  const selectMonthKey = (monthKey: string): void => {
    const monthDate = monthDateFromMonthKey(monthKey);
    if (!monthDate) return;
    setSelectedYear(String(monthDate.getUTCFullYear()));
    setSelectedMonthName(monthNameFromDate(monthDate));
  };

  const handlePreviousMonth = () => {
    if (!hasPreviousMonth) return;
    const prev = allMonthKeys[selectedMonthIndex - 1];
    if (prev) selectMonthKey(prev);
  };

  const handleNextMonth = () => {
    if (!hasNextMonth) return;
    const next = allMonthKeys[selectedMonthIndex + 1];
    if (next) selectMonthKey(next);
  };

  const selectedYearIndex = yearOptions.indexOf(selectedYear);
  const hasPreviousYear = selectedYearIndex >= 0 && selectedYearIndex < yearOptions.length - 1;
  const hasNextYear = selectedYearIndex > 0;
  const handlePreviousYear = () => {
    if (hasPreviousYear) setSelectedYear(yearOptions[selectedYearIndex + 1] ?? selectedYear);
  };
  const handleNextYear = () => {
    if (hasNextYear) setSelectedYear(yearOptions[selectedYearIndex - 1] ?? selectedYear);
  };

  useEffect(() => {
    if (selectedPeriod === "monthly") {
      const adjacentMonths = [
        allMonthKeys[selectedMonthIndex - 1],
        allMonthKeys[selectedMonthIndex + 1],
      ].filter((month): month is string => Boolean(month));
      adjacentMonths.forEach((month) => {
        void queryClient.prefetchQuery(rankingsForMonthQueryOptions(month));
      });
      return;
    }

    const adjacentYears = [
      Number(yearOptions[selectedYearIndex - 1]),
      Number(yearOptions[selectedYearIndex + 1]),
    ].filter((year) => Number.isInteger(year) && year >= 2016);
    adjacentYears.forEach((year) => {
      void queryClient.prefetchQuery(rankingsForYearQueryOptions(year));
    });
  }, [
    allMonthKeys,
    queryClient,
    selectedMonthIndex,
    selectedPeriod,
    selectedYearIndex,
    yearOptions,
  ]);

  const sortedPlayers = useMemo(() => {
    const directionMultiplier = sortDirection === "asc" ? 1 : -1;
    const sorted = [...filteredPlayers].sort((a, b) => {
      if (sortKey === "username") {
        const aUsername =
          selectedMode === "atomic960"
            ? getFirstPyChessAlias(aliasesLookup, a.username) || a.username
            : showChessComPlayers
              ? getFirstChessComAlias(aliasesLookup, a.username)
              : a.username;
        const bUsername =
          selectedMode === "atomic960"
            ? getFirstPyChessAlias(aliasesLookup, b.username) || b.username
            : showChessComPlayers
              ? getFirstChessComAlias(aliasesLookup, b.username)
              : b.username;
        return directionMultiplier * aUsername.localeCompare(bUsername);
      }

      const aValue = (a as unknown as Record<string, number | null>)[sortKey] ?? 0;
      const bValue = (b as unknown as Record<string, number | null>)[sortKey] ?? 0;
      const aNumber = aValue;
      const bNumber = bValue;
      if (aNumber === bNumber) return a.rank - b.rank;
      return directionMultiplier * (aNumber - bNumber);
    });

    return sorted;
  }, [aliasesLookup, filteredPlayers, selectedMode, showChessComPlayers, sortDirection, sortKey]);
  const rankingColumns = selectedPeriod === "yearly" ? yearlyRankingColumns : monthlyRankingColumns;

  return (
    <div className="rankingsPage">
      <Seo
        title={selectedPeriod === "yearly" ? "Yearly atomic rankings" : "Monthly atomic rankings"}
        description={
          selectedPeriod === "yearly"
            ? "Browse yearly atomic chess rankings based on average qualifying post-game rating across all six rating pools."
            : "Browse monthly atomic chess rankings by mode, with merged aliases and rating eligibility rules."
        }
        path={selectedPeriod === "yearly" ? "/rankings/yearly" : "/rankings"}
      />
      <div className="panel rankingsPanel rankingsLeaderboardPanel">
        <h1>{selectedPeriod === "yearly" ? "Yearly" : "Monthly"} Rankings</h1>
        {updatedAtLabel && typeof latestMatchTimestamp === "number" ? (
          <p className="rankingsUpdatedAt">
            <span>Last updated</span>
            <time dateTime={new Date(latestMatchTimestamp).toISOString()}>{updatedAtLabel}</time>
          </p>
        ) : null}
        <div className={`controls rankingsControls ${selectedPeriod}`}>
          <label htmlFor="year-select">
            Year
            <select
              id="year-select"
              value={selectedYear}
              onChange={(event) => setSelectedYear(event.target.value)}
            >
              {yearOptions.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </label>

          {selectedPeriod === "monthly" ? (
            <label htmlFor="month-select">
              Month
              <select
                id="month-select"
                value={selectedMonthName}
                onChange={(event) => setSelectedMonthName(event.target.value)}
              >
                {availableMonthsForYear.map((monthName) => (
                  <option key={monthName} value={monthName}>
                    {monthName}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="rankingsModeControl" htmlFor="mode-select">
            Mode
            <select
              id="mode-select"
              value={selectedMode}
              onChange={(event) => {
                if (isMode(event.target.value)) setSelectedMode(event.target.value);
              }}
            >
              {availableModeOptions.map((mode) => (
                <option key={mode} value={mode}>
                  {modeLabels[mode] ?? mode}
                </option>
              ))}
            </select>
          </label>
        </div>

        {error ? <InlineState kind="error">{error}</InlineState> : null}

        <div className="rankingsMeta">
          <div
            className="monthStepControls"
            aria-label={selectedPeriod === "yearly" ? "Year navigation" : "Month navigation"}
          >
            <button
              type="button"
              className="monthStepButton"
              aria-label={selectedPeriod === "yearly" ? "Previous year" : "Previous month"}
              onClick={selectedPeriod === "yearly" ? handlePreviousYear : handlePreviousMonth}
              disabled={selectedPeriod === "yearly" ? !hasPreviousYear : !hasPreviousMonth}
            >
              <span aria-hidden="true">←</span>
            </button>
            <span className="currentMonthLabel">
              {selectedPeriod === "yearly"
                ? selectedYear
                : readableMonthLabel(selectedMonth || monthOptions[0] || "")}
            </span>
            <button
              type="button"
              className="monthStepButton"
              aria-label={selectedPeriod === "yearly" ? "Next year" : "Next month"}
              onClick={selectedPeriod === "yearly" ? handleNextYear : handleNextMonth}
              disabled={selectedPeriod === "yearly" ? !hasNextYear : !hasNextMonth}
            >
              <span aria-hidden="true">→</span>
            </button>
          </div>
          <div className="rankingsMetaDetails">
            <div className="rankingsMetaSummary">
              <span className="rankedCount">
                {activeModeOpeningFilter || showChessComPlayers
                  ? `${filteredPlayers.length} of ${players.length} ranked`
                  : `${players.length} ranked`}
                {selectedPeriod === "monthly" && selectedMode !== "wolfrandom" ? (
                  <Link className="rankingsMetaLink" to="/rankings/how-ratings-work">
                    <FontAwesomeIcon icon={faCircleInfo} aria-hidden="true" />
                    How are ratings calculated?
                  </Link>
                ) : null}
                {selectedPeriod === "yearly" ? (
                  <Link
                    className="rankingsMetaLink"
                    to="/rankings/how-ratings-work"
                    hash="yearly-rankings"
                  >
                    <FontAwesomeIcon icon={faCircleInfo} aria-hidden="true" />
                    How are yearly ratings determined?
                  </Link>
                ) : null}
              </span>
              {selectedMode === "wolfrandom" ? (
                <span className="rankingsWolfrandomHelp">
                  <button type="button" className="rankingsWolfrandomTrigger">
                    <FontAwesomeIcon icon={faCircleInfo} aria-hidden="true" />
                    What is Wolfrandom?
                  </button>
                  <span className="rankingsWolfrandomTooltip" role="tooltip">
                    Wolfrandom is a new atomic variant designed to shift the focus away from opening
                    theory. For more information, check out the
                    <a
                      href="https://lichess.org/team/wolfrandom-atomic-game"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Wolfrandom Lichess team
                    </a>
                    .
                  </span>
                </span>
              ) : null}
            </div>
            {eligibilityMinimum ? (
              <p
                className="rankingsEligibilityNote"
                aria-label={`${modeLabels[selectedMode]} eligibility`}
              >
                {selectedPeriod === "yearly"
                  ? `Requirement: ${eligibilityMinimum}+ games with RD below ${yearlyRankingMaxRdByMode[selectedMode]} this year.`
                  : selectedMode === "atomic960"
                    ? `Requirement: RD below ${rankingEligibilityByMode.atomic960.maxRd}.`
                    : `Requirements: ${eligibilityMinimum}+ games this month${
                        rankingEligibilityByMode[selectedMode]?.maxRd === null
                          ? "."
                          : ` and RD below ${rankingEligibilityByMode[selectedMode]?.maxRd}.`
                      }`}
              </p>
            ) : null}
          </div>
        </div>

        {showChessComPlayers && aliasesQuery.isError ? (
          <InlineState kind="error">
            Unable to load Chess.com aliases. Please reload to try again.
          </InlineState>
        ) : showChessComPlayers && !aliasesLoaded ? (
          <InlineState kind="info" role="status" aria-live="polite">
            Loading Chess.com aliases...
          </InlineState>
        ) : filteredPlayers.length === 0 ? (
          <InlineState kind="empty">
            {activeModeOpeningFilter
              ? `No ranked players found for ${getOpeningDisplayLabel(activeModeOpeningFilter)}.`
              : showChessComPlayers
                ? "No ranked players with a Chess.com alias were found."
                : `No leaderboard entries available for this ${selectedPeriod === "yearly" ? "year" : "month"}.`}
          </InlineState>
        ) : (
          <DataTable
            wrapperClassName="rankingsTableWrap"
            className="rankingsTable rankingsRatingsTable"
          >
            <thead>
              <tr>
                {rankingColumns.map((column) => (
                  <SortableTableHeader
                    key={column.key}
                    {...(column.key === "rank" ? { accessibleLabel: "Rank" } : {})}
                    active={sortKey === column.key}
                    direction={sortDirection}
                    label={column.label}
                    onSort={() => changeSort(column.key)}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {sortedPlayers.map((player) => {
                const displayUsername =
                  selectedMode === "atomic960"
                    ? getFirstPyChessAlias(aliasesLookup, player.username) || player.username
                    : showChessComPlayers
                      ? getFirstChessComAlias(aliasesLookup, player.username)
                      : player.username;

                return (
                  <tr
                    key={`${selectedPeriod}-${selectedYear}-${selectedMonth}-${player.rank}-${player.username}`}
                  >
                    <td>{player.rank}</td>
                    <td>
                      <div className="rankingPlayerCell">
                        <PlayerLink className="rankingLink" username={player.username}>
                          {displayUsername}
                        </PlayerLink>
                        {selectedMode !== "wolfrandom" &&
                        selectedMode !== "atomic960" &&
                        !hideRankingsOpenings ? (
                          <div
                            className="rankingOpeningTags"
                            aria-label={`${displayUsername} openings`}
                          >
                            {getOpeningsForPlayer(aliasesLookup, player.username).map((opening) => (
                              <button
                                type="button"
                                key={`${player.username}-${opening}`}
                                className={`rankingOpeningTag atomicOpeningTag${
                                  activeOpeningFilter === opening ? " active" : ""
                                }`}
                                aria-pressed={activeOpeningFilter === opening}
                                onClick={() =>
                                  setActiveOpeningFilter((current) =>
                                    current === opening ? "" : opening,
                                  )
                                }
                              >
                                {getOpeningDisplayLabel(opening)}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </td>
                    <td>{player.score.toFixed(1)}</td>
                    {selectedPeriod === "monthly" ? <td>{player.rd?.toFixed(1) ?? "—"}</td> : null}
                    <td>{player.games ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
        )}
      </div>
    </div>
  );
};

export const RankingsPage = () => <LeaderboardView selectedPeriod="monthly" />;

export const YearlyRankingsPage = () => <LeaderboardView selectedPeriod="yearly" />;
