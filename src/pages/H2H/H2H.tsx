import "./H2H.css";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";

import { BannedPlayerMark } from "../../components/BannedPlayerMark/BannedPlayerMark";
import { GameAnalysisBatchControl } from "../../components/GameAnalysisBatchControl/GameAnalysisBatchControl";
import {
  isMode,
  type Mode,
  modeLabels,
  modeOptions,
  publicModeOptions,
  type SourceFilters,
} from "../../constants/matches";
import type { PlayerRatingRow } from "../../lib/archive/ratings";
import type { MatchCardData } from "../../lib/matches/types";
import type { RawMatchLike } from "../../lib/matches/types";

type H2HMatch = MatchCardData & {
  key: string;
  mode: Mode;
  source: import("../../lib/matches/filters").MatchSource;
  winner: string;
};

type PlayerSnapshotsByMode = Partial<Record<Mode, PlayerRatingRow>>;
import { LichessGameLink } from "../../components/LichessGameLink/LichessGameLink";
import { MatchDetails } from "../../components/MatchDetails/MatchDetails";
import { MatchPageLink } from "../../components/MatchPageLink/MatchPageLink";
import { PlayerLink } from "../../components/PlayerLink/PlayerLink";
import { Seo } from "../../components/Seo/Seo";
import { SourceFilterChecks } from "../../components/SourceFilterChecks/SourceFilterChecks";
import { usePersistedState } from "../../hooks/usePersistedState";
import { getTimeControlOptions } from "../../lib/matches/collection";
import { isSourceAllowedByFilters, parseDateInputBoundary } from "../../lib/matches/filters";
import { matchupToSlug, parseMatchupSlug } from "../../lib/matches/h2hRoutes";
import { h2hMatchupQueryOptions } from "../../lib/matches/queries";
import {
  readStoredSourceFilters,
  writeStoredSourceFilters,
} from "../../lib/matches/sourceFilterStorage";
import {
  ratingsForPlayers,
  sourceKeyFromMatch,
  sourceValueFromMatch,
  summarizeMatchGames,
} from "../../lib/matches/summaries";
import { normalizedGamesFromMatch, normalizedPlayersFromMatch } from "../../lib/matches/transforms";
import { resolveUsernameInputs } from "../../lib/users/usernameSearch";
import { toggleArrayValue } from "../../utils/arrays";
import { getBrowserStorageJson, setBrowserStorageJson } from "../../utils/browserStorage";
import { formatLocalDateTime, formatScore } from "../../utils/formatters";

const normalizeH2HMatches = (
  matches: RawMatchLike[] | null | undefined,
  mode: Mode,
  playerA: string,
  playerB: string,
): H2HMatch[] => {
  const playerALower = playerA.toLowerCase();
  const playerBLower = playerB.toLowerCase();

  return (Array.isArray(matches) ? matches : [])
    .map((match): H2HMatch | null => {
      const players = normalizedPlayersFromMatch(match);
      const includesBoth =
        players.some((player) => String(player).toLowerCase() === playerALower) &&
        players.some((player) => String(player).toLowerCase() === playerBLower);
      if (!includesBoth) return null;

      const resolvedA =
        players.find((player) => String(player).toLowerCase() === playerALower) || playerA;
      const resolvedB =
        players.find((player) => String(player).toLowerCase() === playerBLower) || playerB;
      const games = normalizedGamesFromMatch(match);
      const { scoreA, scoreB, mappedGames } = summarizeMatchGames(games, resolvedA, resolvedB);
      const winner = scoreA === scoreB ? "Draw" : scoreA > scoreB ? resolvedA : resolvedB;
      const firstGameId = String(games[0]?.id || "—");

      return {
        key: `${mode}-${String(match.match_id ?? match.start_ts ?? "")}-${firstGameId}-${resolvedA}-${resolvedB}`,
        matchId: String(match.match_id ?? ""),
        mode,
        startTs: Number(match.start_ts),
        timeControl: String(match.time_control ?? "—"),
        sourceValue: sourceValueFromMatch(match),
        source: sourceKeyFromMatch(match),
        firstGameId,
        playerA: resolvedA,
        playerB: resolvedB,
        scoreA,
        scoreB,
        winner,
        games: mappedGames,
        ...ratingsForPlayers(match, resolvedA, resolvedB),
      };
    })
    .filter((entry): entry is H2HMatch => entry !== null)
    .sort((a, b) => b.startTs - a.startTs);
};

const computeGameScore = (matches: H2HMatch[]): { playerA: number; playerB: number } => {
  return matches.reduce(
    (accumulator, match) => ({
      playerA: accumulator.playerA + Number(match.scoreA || 0),
      playerB: accumulator.playerB + Number(match.scoreB || 0),
    }),
    { playerA: 0, playerB: 0 },
  );
};

const formatScorePair = (leftScore: number, rightScore: number): string =>
  `${formatScore(leftScore)}\u00A0-\u00A0${formatScore(rightScore)}`;

const formatWinnerFirstScore = (match: H2HMatch): string => {
  if (match.winner === match.playerB) return formatScorePair(match.scoreB, match.scoreA);
  return formatScorePair(match.scoreA, match.scoreB);
};

const modeStatLabels = {
  rank: "Rank",
  rating: "Rating",
  rd: "RD",
  peak: "Peak",
};

const h2hSearchStorageKey = "atomic-puzzles:h2h-search";
const h2hModeFiltersStorageKey = "atomic-puzzles:h2h-mode-filters";
const defaultH2HModeFilters: Record<Mode, boolean> = {
  blitz: true,
  bullet: true,
  hyperbullet: true,
  ultrabullet: true,
  rapid: true,
  wolfrandom: true,
  atomic960: true,
};

const presetMatchups = [
  ["natso", "rabbier"],
  ["jakestatefarm", "sutcunuri"],
  ["rechesster", "judebaetorrens"],
  ["quasabianth", "maxwellssilvrhammer"],
  ["crepuscular", "maracker"],
  ["dandan2016", "tolya_starina0995"],
  ["renaudmerle", "theatomicstorm"],
  ["howlind", "sircachetes"],
  ["wolfram_ep", "rechesster"],
  ["maxwellssilvrhammer", "wolfram_ep"],
  ["ihatespammers", "natso"],
  ["maxwellssilvrhammer", "ihatespammers"],
  ["natso", "wolfram_ep"],
  ["lesha2002", "vlad_00"],
  ["crepuscular", "natso"],
  ["sutcunuri", "vlad_00"],
  ["chrisrapid", "natso"],
  ["fast-tsunami", "vlad_00"],
  ["pashpash", "wolfram_ep"],
  ["chrisrapid", "vlad_00"],
  ["fast-tsunami", "lesha2002"],
  ["hysterix", "natso"],
  ["jakestatefarm", "lesha2002"],
  ["catask", "sutcunuri"],
  ["liangeloball", "natso"],
  ["jakestatefarm", "vlad_00"],
  ["maxwellssilvrhammer", "opabinia"],
  ["jakestatefarm", "wolfram_ep"],
  ["onubense", "wolfram_ep"],
  ["onubense", "penguingim1"],
  ["onubense", "tipau"],
  ["arka50", "teentra"],
  ["grandlapin", "wolfram_ep"],
  ["gannet", "grandlapin"],
] as const;
const presetBatchSize = 8;

const h2hModeFiltersSchema = z
  .union([z.array(z.string()), z.record(z.string(), z.unknown())])
  .transform((value): Record<Mode, boolean> => {
    if (Array.isArray(value)) {
      return {
        ...defaultH2HModeFilters,
        ...Object.fromEntries(
          modeOptions
            .filter((mode) => mode !== "ultrabullet")
            .map((mode) => [mode, value.includes(mode)]),
        ),
      };
    }

    return {
      ...defaultH2HModeFilters,
      ...Object.fromEntries(
        modeOptions.map((mode) => [
          mode,
          typeof value[mode] === "boolean" ? value[mode] : defaultH2HModeFilters[mode],
        ]),
      ),
    };
  });

const storeLastSearch = (player1: string, player2: string): void => {
  setBrowserStorageJson("session", h2hSearchStorageKey, { player1, player2 });
};

const readLastSearch = (): { player1: string; player2: string } | null => {
  const saved = getBrowserStorageJson<{ player1?: unknown; player2?: unknown } | null>(
    "session",
    h2hSearchStorageKey,
    null,
  );
  if (!saved) return null;
  return {
    player1: typeof saved.player1 === "string" ? saved.player1 : "",
    player2: typeof saved.player2 === "string" ? saved.player2 : "",
  };
};

const indexRatingsRowsByTimeControl = (rows: PlayerRatingRow[]): PlayerSnapshotsByMode => {
  const snapshots: PlayerSnapshotsByMode = {};

  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const timeControl = String(row?.tc ?? "").toLowerCase();
    if (!isMode(timeControl)) return;
    snapshots[timeControl] = row;
  });

  return snapshots;
};

export const H2HPage = () => {
  const navigate = useNavigate();
  const { matchup } = useParams({ strict: false });
  const [player1Input, setPlayer1Input] = useState("");
  const [player2Input, setPlayer2Input] = useState("");
  const [modeFilters, setModeFilters] = usePersistedState(
    h2hModeFiltersStorageKey,
    h2hModeFiltersSchema,
    defaultH2HModeFilters,
  );
  const [filters, setFilters] = useState<{
    startDate: string;
    endDate: string;
    timeControl: string;
    sources: SourceFilters;
  }>({
    startDate: "",
    endDate: "",
    timeControl: "all",
    sources: readStoredSourceFilters(),
  });
  const [expandedMatchKeys, setExpandedMatchKeys] = useState<string[]>([]);
  const [visiblePresetCount, setVisiblePresetCount] = useState(presetBatchSize);
  const presetLoadMoreRef = useRef<HTMLDivElement | null>(null);
  const parsedRouteMatchup = useMemo(() => parseMatchupSlug(matchup), [matchup]);
  const isSearchPage = !parsedRouteMatchup;
  const routePlayer1 = parsedRouteMatchup?.player1.trim() ?? "";
  const routePlayer2 = parsedRouteMatchup?.player2.trim() ?? "";
  const matchupQuery = useQuery({
    ...h2hMatchupQueryOptions(routePlayer1, routePlayer2),
    select: ({
      matchesByMode,
      player1Ratings,
      player2Ratings,
      resolvedPlayer1,
      resolvedPlayer2,
    }) => {
      const matches = matchesByMode
        .flatMap((rawMatches, index) => {
          const mode = publicModeOptions[index];
          return mode
            ? normalizeH2HMatches(rawMatches, mode, resolvedPlayer1, resolvedPlayer2)
            : [];
        })
        .sort((a, b) => b.startTs - a.startTs);
      return {
        loadedPlayer1: resolvedPlayer1,
        loadedPlayer2: resolvedPlayer2,
        matches,
        playerSnapshots: {
          [resolvedPlayer1.toLowerCase()]: indexRatingsRowsByTimeControl(player1Ratings),
          [resolvedPlayer2.toLowerCase()]: indexRatingsRowsByTimeControl(player2Ratings),
        },
      };
    },
    enabled: Boolean(routePlayer1 && routePlayer2),
  });
  const searchMutation = useMutation({
    mutationFn: async ({ first, second }: { first: string; second: string }) => {
      if (!first || !second) throw new Error("Enter both usernames to search head-to-head.");
      const [resolvedFirst, resolvedSecond] = await resolveUsernameInputs([first, second]);
      if (!resolvedFirst || !resolvedSecond) throw new Error("Could not resolve both usernames.");
      storeLastSearch(resolvedFirst, resolvedSecond);
      await navigate({
        to: "/h2h/$matchup",
        params: { matchup: matchupToSlug(resolvedFirst, resolvedSecond) },
      });
    },
  });
  const loadedPlayer1 = matchupQuery.data?.loadedPlayer1 ?? routePlayer1;
  const loadedPlayer2 = matchupQuery.data?.loadedPlayer2 ?? routePlayer2;
  const playerSnapshots = useMemo(
    () => matchupQuery.data?.playerSnapshots ?? {},
    [matchupQuery.data?.playerSnapshots],
  );
  const matches = useMemo(() => matchupQuery.data?.matches ?? [], [matchupQuery.data?.matches]);
  const hasSearched = Boolean(parsedRouteMatchup);
  const loading = matchupQuery.isFetching || searchMutation.isPending;
  const queryError = searchMutation.error ?? matchupQuery.error;
  const error = queryError
    ? queryError instanceof Error
      ? queryError.message
      : String(queryError)
    : hasSearched && !loading && matchupQuery.data && matches.length === 0
      ? "No head-to-head matches found for the selected players."
      : "";

  const startDateTs = useMemo(() => parseDateInputBoundary(filters.startDate, "start"), [filters]);
  const endDateTs = useMemo(() => parseDateInputBoundary(filters.endDate, "end"), [filters]);
  const visibleModeOptions = useMemo(() => {
    const firstSnapshots = playerSnapshots[loadedPlayer1.toLowerCase()] ?? {};
    const secondSnapshots = playerSnapshots[loadedPlayer2.toLowerCase()] ?? {};
    const hasWolfrandomGames =
      Number(firstSnapshots.wolfrandom?.games ?? 0) > 0 ||
      Number(secondSnapshots.wolfrandom?.games ?? 0) > 0 ||
      matches.some((match) => match.mode === "wolfrandom");
    const hasAtomic960Games =
      Number(firstSnapshots.atomic960?.games ?? 0) > 0 ||
      Number(secondSnapshots.atomic960?.games ?? 0) > 0 ||
      matches.some((match) => match.mode === "atomic960");

    return publicModeOptions.filter(
      (mode) =>
        (mode !== "wolfrandom" || hasWolfrandomGames) &&
        (mode !== "atomic960" || hasAtomic960Games),
    );
  }, [loadedPlayer1, loadedPlayer2, matches, playerSnapshots]);

  const filteredMatches = useMemo(
    () =>
      matches.filter((match) => {
        if (!visibleModeOptions.includes(match.mode)) return false;
        if (match.startTs < startDateTs || match.startTs > endDateTs) return false;
        if (!modeFilters[match.mode]) return false;
        if (filters.timeControl !== "all" && match.timeControl !== filters.timeControl)
          return false;

        return isSourceAllowedByFilters(match.source, filters.sources);
      }),
    [endDateTs, filters, matches, modeFilters, startDateTs, visibleModeOptions],
  );
  const allGameIds = useMemo(
    () => matches.flatMap((match) => match.games.map((game) => game.id)).filter((id) => id !== "—"),
    [matches],
  );
  const filteredGameIds = useMemo(
    () =>
      filteredMatches
        .flatMap((match) => match.games.map((game) => game.id))
        .filter((id) => id !== "—"),
    [filteredMatches],
  );
  const filtersLimitGames = filteredGameIds.length !== allGameIds.length;

  const { initialOptions, incrementOptions } = useMemo(
    () => getTimeControlOptions(matches),
    [matches],
  );
  const timeControlOptions = useMemo(() => {
    const known = new Set(matches.map((match) => match.timeControl));
    return initialOptions.flatMap((initial) =>
      incrementOptions
        .map((increment) => `${initial}+${increment}`)
        .filter((timeControl) => known.has(timeControl)),
    );
  }, [incrementOptions, initialOptions, matches]);

  const scoresByMode = useMemo(
    () =>
      Object.fromEntries(
        visibleModeOptions.map((mode) => [
          mode,
          computeGameScore(filteredMatches.filter((match) => match.mode === mode)),
        ]),
      ),
    [filteredMatches, visibleModeOptions],
  );
  const combinedScore = useMemo(
    () => ({
      playerA: visibleModeOptions.reduce(
        (sum, mode) => sum + (scoresByMode[mode]?.playerA ?? 0),
        0,
      ),
      playerB: visibleModeOptions.reduce(
        (sum, mode) => sum + (scoresByMode[mode]?.playerB ?? 0),
        0,
      ),
    }),
    [scoresByMode, visibleModeOptions],
  );

  const handleSearch = () => {
    if (loading) return;
    const first = player1Input.trim();
    const second = player2Input.trim();
    searchMutation.mutate({ first, second });
  };

  useEffect(() => {
    if (!parsedRouteMatchup) {
      const savedSearch = readLastSearch();
      if (savedSearch) {
        setPlayer1Input(savedSearch.player1);
        setPlayer2Input(savedSearch.player2);
      }
      return;
    }

    const { player1, player2 } = parsedRouteMatchup;
    setPlayer1Input(player1);
    setPlayer2Input(player2);
    setExpandedMatchKeys([]);
  }, [parsedRouteMatchup]);

  useEffect(() => {
    const loadMoreTarget = presetLoadMoreRef.current;
    if (!isSearchPage || !loadMoreTarget || visiblePresetCount >= presetMatchups.length) return;
    if (!("IntersectionObserver" in window)) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setVisiblePresetCount((current) =>
          Math.min(current + presetBatchSize, presetMatchups.length),
        );
      },
      { rootMargin: "120px 0px" },
    );
    observer.observe(loadMoreTarget);
    return () => observer.disconnect();
  }, [isSearchPage, visiblePresetCount]);

  const handleChangePlayers = () => {
    if (loadedPlayer1 || loadedPlayer2) {
      storeLastSearch(loadedPlayer1, loadedPlayer2);
      setPlayer1Input(loadedPlayer1);
      setPlayer2Input(loadedPlayer2);
    }
    void navigate({ to: "/h2h" });
  };

  const player1Snapshot = playerSnapshots[loadedPlayer1.toLowerCase()] || {};
  const player2Snapshot = playerSnapshots[loadedPlayer2.toLowerCase()] || {};
  const setSourceFilter = (source: keyof SourceFilters, checked: boolean): void => {
    setFilters((current) => {
      const nextSources = { ...current.sources, [source]: checked };
      writeStoredSourceFilters(nextSources);
      return {
        ...current,
        sources: nextSources,
      };
    });
  };
  const setModeFilter = (mode: Mode, checked: boolean): void => {
    setModeFilters((current) => ({ ...current, [mode]: checked }));
  };

  const renderModeStats = (modeData: PlayerRatingRow | Record<string, never>) => (
    <>
      {(["rank", "rating", "rd", "peak"] as const).map((key) => (
        <p key={key} className="h2hModeMeta">
          <span>{modeStatLabels[key]}: </span>
          <strong>
            {(modeData as Record<string, unknown>)[key] !== undefined
              ? String((modeData as Record<string, unknown>)[key])
              : "—"}
          </strong>
        </p>
      ))}
    </>
  );

  const seoPath =
    loadedPlayer1 && loadedPlayer2 ? `/h2h/${matchupToSlug(loadedPlayer1, loadedPlayer2)}` : "/h2h";
  const seoTitle =
    loadedPlayer1 && loadedPlayer2
      ? `${loadedPlayer1} vs ${loadedPlayer2} Head-to-Head`
      : "Player Head-to-Head";
  const seoDescription =
    loadedPlayer1 && loadedPlayer2
      ? `Compare ${loadedPlayer1} and ${loadedPlayer2} across atomic chess matches, scores, and rating-mode splits.`
      : "Compare two atomic chess players side by side across recent results, total score, and time-control splits.";
  const visiblePresetMatchups = presetMatchups.slice(0, visiblePresetCount);
  const hasMorePresetMatchups = visiblePresetCount < presetMatchups.length;
  return (
    <div className="rankingsPage">
      <Seo title={seoTitle} description={seoDescription} path={seoPath} />
      <div className={`panel rankingsPanel h2hPanel${isSearchPage ? " h2hSearchPage" : ""}`}>
        {isSearchPage ? (
          <>
            <h1>Compare Player Records</h1>

            <div className="h2hSearchSurface">
              <form
                className="h2hSearchForm"
                onSubmit={(event) => {
                  event.preventDefault();
                  handleSearch();
                }}
              >
                <div className="h2hSearchGrid">
                  <label htmlFor="h2h-player-1">
                    Player 1
                    <input
                      id="h2h-player-1"
                      type="text"
                      inputMode="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder="username"
                      value={player1Input}
                      onChange={(event) => setPlayer1Input(event.target.value)}
                    />
                  </label>
                  <span className="h2hSearchVersus" aria-hidden="true">
                    vs
                  </span>
                  <label htmlFor="h2h-player-2">
                    Player 2
                    <input
                      id="h2h-player-2"
                      type="text"
                      inputMode="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder="username"
                      value={player2Input}
                      onChange={(event) => setPlayer2Input(event.target.value)}
                    />
                  </label>
                  <button
                    className="analyzeButton h2hSearchButton"
                    type="submit"
                    disabled={loading}
                  >
                    {loading ? "Searching..." : "Compare"}
                  </button>
                </div>
              </form>
            </div>
            {error ? <div className="errorText">{error}</div> : null}

            <section className="h2hPresets" aria-labelledby="h2h-presets-heading">
              <h2 id="h2h-presets-heading">Preset matchups</h2>
              <div className="h2hPresetGrid" id="h2h-preset-list">
                {visiblePresetMatchups.map(([first, second]) => (
                  <Link
                    key={`${first}-${second}`}
                    className="h2hPresetLink"
                    to="/h2h/$matchup"
                    params={{ matchup: matchupToSlug(first, second) }}
                  >
                    <span>{first}</span>
                    <strong>vs</strong>
                    <span>{second}</span>
                  </Link>
                ))}
              </div>
              {hasMorePresetMatchups ? (
                <div className="h2hPresetMore" ref={presetLoadMoreRef}>
                  <button
                    className="h2hPresetMoreButton"
                    type="button"
                    aria-controls="h2h-preset-list"
                    onClick={() =>
                      setVisiblePresetCount((current) =>
                        Math.min(current + presetBatchSize, presetMatchups.length),
                      )
                    }
                  >
                    Show more matchups
                  </button>
                </div>
              ) : null}
            </section>
          </>
        ) : (
          <>
            <div className="h2hTitleRow">
              <div>
                <h1>
                  {loadedPlayer1 && loadedPlayer2
                    ? `${loadedPlayer1} vs ${loadedPlayer2}`
                    : "Head-to-Head Record"}
                </h1>
              </div>
              <button
                className="analyzeButton h2hChangePlayersButton"
                type="button"
                onClick={handleChangePlayers}
              >
                Change players
              </button>
            </div>

            {error ? <div className="errorText">{error}</div> : null}

            {loading ? <div className="emptyRankings h2hEmptyState">Loading matchup...</div> : null}

            {hasSearched && loadedPlayer1 && loadedPlayer2 ? (
              <>
                <section className="h2hPlayerPanel">
                  <div className="h2hPlayerPanelTop">
                    <div className="h2hPlayerIdentity h2hPlayerIdentityLeft">
                      <span className="h2hPlayerLabel">Player 1</span>
                      <h2>
                        <PlayerLink
                          className="rankingLink h2hPlayerNameLink"
                          username={loadedPlayer1}
                        >
                          {loadedPlayer1}
                          <BannedPlayerMark username={loadedPlayer1} />
                        </PlayerLink>
                      </h2>
                    </div>
                    <div className="h2hScoreBlock h2hScoreBlockHero" aria-label="Overall score">
                      <span className="h2hModeScoreLabel">Overall</span>
                      <strong className="h2hModeCardScore h2hScoreLine">
                        {formatScorePair(combinedScore.playerA, combinedScore.playerB)}
                      </strong>
                    </div>
                    <div className="h2hPlayerIdentity h2hPlayerIdentityRight">
                      <span className="h2hPlayerLabel">Player 2</span>
                      <h2>
                        <PlayerLink
                          className="rankingLink h2hPlayerNameLink"
                          username={loadedPlayer2}
                        >
                          {loadedPlayer2}
                          <BannedPlayerMark username={loadedPlayer2} />
                        </PlayerLink>
                      </h2>
                    </div>
                  </div>

                  <div className="h2hModeGrid">
                    {visibleModeOptions.map((mode) => (
                      <div key={mode} className="h2hModeCard">
                        <div className="h2hModeCardBody">
                          <div className="h2hModeStatsGroup">
                            {renderModeStats(player1Snapshot[mode] || {})}
                          </div>
                          <div className="h2hScoreBlock h2hModeVersus">
                            <span className="h2hModeScoreLabel">{modeLabels[mode] ?? mode}</span>
                            <strong className="h2hModeCardScore h2hScoreLine">
                              {formatScorePair(
                                scoresByMode[mode]?.playerA ?? 0,
                                scoresByMode[mode]?.playerB ?? 0,
                              )}
                            </strong>
                          </div>
                          <div className="h2hModeStatsGroup h2hModeCardRightStats">
                            {renderModeStats(player2Snapshot[mode] || {})}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <form className="matchFilterPanel h2hFilterPanel">
                  <div className="h2hSectionHeading">
                    <h2>Filter Matchup</h2>
                  </div>

                  <div className="h2hFilterGrid">
                    <label htmlFor="h2h-start-date-filter">
                      From
                      <input
                        id="h2h-start-date-filter"
                        type="date"
                        value={filters.startDate}
                        onChange={(event) =>
                          setFilters((current) => ({ ...current, startDate: event.target.value }))
                        }
                      />
                    </label>
                    <label htmlFor="h2h-end-date-filter">
                      To
                      <input
                        id="h2h-end-date-filter"
                        type="date"
                        value={filters.endDate}
                        min={filters.startDate || undefined}
                        onChange={(event) =>
                          setFilters((current) => ({ ...current, endDate: event.target.value }))
                        }
                      />
                    </label>
                    <label htmlFor="h2h-time-control-filter">
                      Clock
                      <select
                        id="h2h-time-control-filter"
                        value={filters.timeControl}
                        onChange={(event) =>
                          setFilters((current) => ({
                            ...current,
                            timeControl: event.target.value,
                          }))
                        }
                      >
                        <option value="all">All</option>
                        {timeControlOptions.map((tc) => (
                          <option key={`tc-${tc}`} value={tc}>
                            {tc}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="opponentRatingFilter sourceFilterGroup h2hModeFilterGroup">
                    <span className="statusLabel">Time control</span>
                    <div className="sourceFilterChecks h2hModeFilterChecks">
                      {visibleModeOptions.map((mode) => (
                        <label key={mode} className="sourceFilterCheck h2hModeFilterCheck">
                          <input
                            type="checkbox"
                            checked={modeFilters[mode]}
                            onChange={(event) => setModeFilter(mode, event.target.checked)}
                          />
                          <span>{modeLabels[mode]}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <SourceFilterChecks values={filters.sources} onChange={setSourceFilter} />
                </form>

                <div className="h2hSectionHeading h2hBreakdownHeading h2hBreakdownActions">
                  <h2>Match Breakdown</h2>
                  <GameAnalysisBatchControl
                    games={filteredGameIds.map((id, index) => ({ id, number: index + 1 }))}
                    triggerLabel={
                      filtersLimitGames ? "Analyze filtered games" : "Analyze H2H games"
                    }
                    className="h2hAnalyzeControl"
                  />
                </div>

                <div className="h2hMatchesTableWrap">
                  <table className="h2hMatchesTable" aria-label="Head-to-head match history">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>TC</th>
                        <th>Winner</th>
                        <th>Score</th>
                        <th aria-label="Match actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMatches.map((match) => {
                        const isExpanded = expandedMatchKeys.includes(match.key);
                        const toggleMatch = () =>
                          setExpandedMatchKeys((current) => toggleArrayValue(current, match.key));

                        return (
                          <Fragment key={match.key}>
                            <tr
                              className={`h2hMatchTableRow${isExpanded ? " expanded" : ""}`}
                              tabIndex={0}
                              aria-expanded={isExpanded}
                              onClick={(event) => {
                                if ((event.target as Element).closest("a, button")) return;
                                toggleMatch();
                              }}
                              onKeyDown={(event) => {
                                if (event.target !== event.currentTarget) return;
                                if (event.key !== "Enter" && event.key !== " ") return;
                                event.preventDefault();
                                toggleMatch();
                              }}
                            >
                              <td>
                                <LichessGameLink
                                  gameId={match.firstGameId}
                                  source={match.sourceValue}
                                  mode={match.mode}
                                  className="rankingLink h2hMatchDate"
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  {formatLocalDateTime(match.startTs)}
                                </LichessGameLink>
                              </td>
                              <td>
                                <span className="h2hMatchTableType timeControlValue">
                                  <strong>{match.timeControl}</strong>
                                </span>
                              </td>
                              <td>
                                {match.winner === "Draw" ? (
                                  <span className="h2hMatchWinner">Draw</span>
                                ) : (
                                  <PlayerLink
                                    className="rankingLink h2hMatchWinner h2hMatchWinnerLink"
                                    username={match.winner}
                                    onClick={(event) => event.stopPropagation()}
                                  >
                                    {match.winner}
                                    <BannedPlayerMark username={match.winner} />
                                  </PlayerLink>
                                )}
                              </td>
                              <td>
                                <span className="h2hMatchTableScore">
                                  {formatWinnerFirstScore(match)}
                                </span>
                              </td>
                              <td>
                                <div className="tableRowActions">
                                  <MatchPageLink match={match} title="Open match page in new tab" />
                                </div>
                              </td>
                            </tr>
                            {isExpanded ? (
                              <tr className="matchDetailsRow h2hMatchDetailsRow">
                                <td colSpan={5}>
                                  <div className="matchDetailsInner h2hMatchDetails">
                                    <MatchDetails
                                      match={match}
                                      matchKey={match.key}
                                      showRunningScore
                                      stopPropagation={(event) => event.stopPropagation()}
                                    />
                                  </div>
                                </td>
                              </tr>
                            ) : null}
                          </Fragment>
                        );
                      })}
                      {filteredMatches.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="emptyRankings h2hEmptyState">
                            No matches found with the current filters.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
};
