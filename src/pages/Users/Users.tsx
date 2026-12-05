import "./Users.css";

import { faChevronDown, faShieldHalved } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Fragment, useMemo, useState } from "react";
import { z } from "zod";

import { DataTable } from "../../components/DataTable/DataTable";
import { SortableTableHeader } from "../../components/DataTable/SortableTableHeader";
import { InlineState } from "../../components/InlineState/InlineState";
import { PlayerLink } from "../../components/PlayerLink/PlayerLink";
import { RouteLoadingFallback } from "../../components/RouteLoadingFallback/RouteLoadingFallback";
import { Seo } from "../../components/Seo/Seo";
import { modeLabels } from "../../constants/matches";
import { usePersistedState } from "../../hooks/usePersistedState";
import { useTableSort } from "../../hooks/useTableSort";
import type { PlayerDirectoryRow, PlayerRatingRow } from "../../lib/archive/ratings";
import { type AliasLookup, buildAliasesLookup } from "../../lib/users/aliasesLookup";
import { aliasRowsQueryOptions } from "../../lib/users/aliasQueries";
import { userRatingsQueryOptions } from "../../lib/users/userQueries";
import { getErrorMessage } from "../../utils/errors";
import { getOpeningDisplayLabel, normalizeOpeningKey } from "../../utils/openings";

const HIGH_RD_THRESHOLD = 100;
const RATING_DISPLAY_STORAGE_KEY = "atomic-users-rating-display-mode";
const ratingDisplayOptions = ["current", "peak"] as const;
type RatingDisplayMode = (typeof ratingDisplayOptions)[number];
const ratingDisplayModeSchema = z.enum(ratingDisplayOptions);

type RatingCell = { display: string | number; sortValue: number | null };
type RatingCells = { current: RatingCell; peak: RatingCell };
const userRatingModes = ["blitz", "bullet", "hyperbullet"] as const;
type UserRatingMode = (typeof userRatingModes)[number];

type UserRow = {
  username: string;
  banned: boolean;
  bot: boolean;
  blitz: RatingCells;
  bullet: RatingCells;
  hyperbullet: RatingCells;
  aliasCount: number;
  aliases: string[];
  openings: string[];
};

type UserSortKey = "username" | "openings" | "aliasCount" | UserRatingMode;

const isUserRatingMode = (mode: string): mode is UserRatingMode =>
  userRatingModes.some((candidate) => candidate === mode);

const userColumns: { key: UserSortKey; label: string }[] = [
  { key: "username", label: "Player" },
  ...userRatingModes.map((key) => ({ key, label: modeLabels[key] })),
  { key: "openings", label: "Openings" },
  { key: "aliasCount", label: "Aliases" },
];

const emptyRatingCells: RatingCells = {
  current: { display: "?", sortValue: null },
  peak: { display: "?", sortValue: null },
};

const roundToTenth = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.round(numeric * 10) / 10 : null;
};

const normalizeRatingCell = (
  ratingValue: unknown,
  rdValue: unknown,
  hideForHighRd = true,
): RatingCell => {
  const rating = roundToTenth(ratingValue);
  const rd = Number(rdValue);
  const hidden =
    rating === null || (hideForHighRd && Number.isFinite(rd) && rd >= HIGH_RD_THRESHOLD);

  return {
    display: hidden ? "?" : rating,
    sortValue: hidden ? null : rating,
  };
};

const normalizeRatingCells = (row: PlayerRatingRow, showEstimate: boolean): RatingCells => {
  const rd = Number(row?.rd);
  return {
    current: normalizeRatingCell(row?.rating, rd, !showEstimate),
    peak: normalizeRatingCell(row?.peak, rd, false),
  };
};

const compareNullableNumbers = (
  a: number | null | undefined,
  b: number | null | undefined,
  directionMultiplier: number,
): number => {
  const aMissing = a === null || a === undefined;
  const bMissing = b === null || b === undefined;

  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  if (a === b) return 0;
  return directionMultiplier * (a - b);
};

export const buildUserRows = (
  ratingRows: PlayerRatingRow[],
  aliasesLookup: AliasLookup,
  bannedAccounts?: ReadonlyMap<string, string[]>,
): UserRow[] => {
  const rowsByUsername = new Map<string, UserRow>();
  const emptyRow = (username: string): UserRow => {
    const aliasEntry = aliasesLookup.get(username);
    const aliases = bannedAccounts?.get(username) ?? aliasEntry?.aliases ?? [];
    return {
      username,
      banned: Boolean(aliasEntry?.banned),
      bot: Boolean(aliasEntry?.bot),
      blitz: emptyRatingCells,
      bullet: emptyRatingCells,
      hyperbullet: emptyRatingCells,
      aliasCount: aliases.length,
      aliases,
      openings: aliasEntry?.openings ?? [],
    };
  };

  ratingRows.forEach((row) => {
    const username = String(row?.username ?? "").trim();
    const mode = String(row?.tc ?? "").toLowerCase();
    if (!username || !isUserRatingMode(mode) || (bannedAccounts && !bannedAccounts.has(username))) {
      return;
    }
    const existing = rowsByUsername.get(username) ?? emptyRow(username);
    existing[mode] =
      !bannedAccounts && (existing.banned || existing.bot)
        ? emptyRatingCells
        : normalizeRatingCells(row, Boolean(bannedAccounts));
    rowsByUsername.set(username, existing);
  });
  bannedAccounts?.forEach((_aliases, username) => {
    if (!rowsByUsername.has(username)) rowsByUsername.set(username, emptyRow(username));
  });

  return [...rowsByUsername.values()];
};

export const expandPlayerDirectoryRows = (rows: PlayerDirectoryRow[]): PlayerRatingRow[] =>
  rows.flatMap((row) =>
    userRatingModes.map((mode) => ({
      username: row.username,
      tc: mode,
      rating: row[`${mode}_rating`] ?? null,
      peak: row[`${mode}_peak`] ?? null,
      rd: row[`${mode}_rd`] ?? null,
      peak_date: null,
      games: null,
      rank: null,
      top20_wins: null,
    })),
  );

const UsersTablePage = ({ bannedOnly = false }: { bannedOnly?: boolean }) => {
  const { changeSort, sortDirection, sortKey, toggleDirection } = useTableSort<UserSortKey>({
    initialKey: "blitz",
    getDefaultDirection: (key) => (key === "username" ? "asc" : "desc"),
  });
  const [ratingDisplayMode, setRatingDisplayMode] = usePersistedState<RatingDisplayMode>(
    RATING_DISPLAY_STORAGE_KEY,
    ratingDisplayModeSchema,
    "current",
  );
  const [activeOpeningFilter, setActiveOpeningFilter] = useState("");
  const [expandedAliases, setExpandedAliases] = useState("");
  const ratingsQuery = useQuery(userRatingsQueryOptions());
  const aliasesQuery = useQuery(aliasRowsQueryOptions());
  const rows = useMemo(() => {
    const identities = aliasesQuery.data ?? [];
    const bannedAccounts = bannedOnly ? new Map<string, string[]>() : undefined;
    if (bannedAccounts) {
      for (const { username, accounts } of identities) {
        const bannedAliases = [
          ...new Set(
            accounts.filter(({ banned }) => banned).map(({ alias }) => alias.toLowerCase()),
          ),
        ];
        if (bannedAliases.length) bannedAccounts.set(username, bannedAliases);
      }
    }
    return buildUserRows(
      expandPlayerDirectoryRows(ratingsQuery.data ?? []),
      buildAliasesLookup(identities),
      bannedAccounts,
    );
  }, [aliasesQuery.data, ratingsQuery.data, bannedOnly]);
  const loading = ratingsQuery.isPending || aliasesQuery.isPending;
  const queryError = ratingsQuery.error ?? aliasesQuery.error;
  const error = queryError ? getErrorMessage(queryError, "Failed to load users.") : "";

  const filteredRows = useMemo(() => {
    if (!activeOpeningFilter) return rows;

    return rows.filter((row) =>
      row.openings.map(normalizeOpeningKey).includes(activeOpeningFilter),
    );
  }, [activeOpeningFilter, rows]);

  const sortedRows = useMemo(() => {
    const directionMultiplier = sortDirection === "asc" ? 1 : -1;

    return [...filteredRows].sort((a, b) => {
      if (sortKey === "username") {
        const usernameCompare = directionMultiplier * a.username.localeCompare(b.username);
        if (usernameCompare !== 0) return usernameCompare;
        return a.aliasCount - b.aliasCount;
      }

      if (sortKey === "aliasCount") {
        const aliasCompare = compareNullableNumbers(
          a.aliasCount,
          b.aliasCount,
          directionMultiplier,
        );
        if (aliasCompare !== 0) return aliasCompare;
        return a.username.localeCompare(b.username);
      }

      if (sortKey === "openings") {
        const openingCompare = compareNullableNumbers(
          a.openings.length,
          b.openings.length,
          directionMultiplier,
        );
        if (openingCompare !== 0) return openingCompare;
        return a.username.localeCompare(b.username);
      }

      const ratingCompare = compareNullableNumbers(
        a[sortKey][ratingDisplayMode].sortValue,
        b[sortKey][ratingDisplayMode].sortValue,
        directionMultiplier,
      );
      if (ratingCompare !== 0) return ratingCompare;

      return a.username.localeCompare(b.username);
    });
  }, [filteredRows, ratingDisplayMode, sortDirection, sortKey]);

  if (loading && rows.length === 0) return <RouteLoadingFallback />;

  return (
    <div className="rankingsPage">
      <Seo
        title={bannedOnly ? "Banned Accounts" : "Players"}
        description={
          bannedOnly
            ? "Browse banned atomic accounts and their estimated ratings."
            : "Browse atomic player ratings, peaks, openings, and linked account aliases."
        }
        path={bannedOnly ? "/users/banned" : "/users"}
      />
      <div className="panel rankingsPanel usersPanel usersDirectoryPanel">
        <header className="usersHeader">
          <h1>{bannedOnly ? "Banned Accounts" : "Player Directory"}</h1>
          <nav className="usersPageLinks" aria-label="Related player pages">
            <Link className="rankingsMetaLink" to="/rankings">
              Rankings
            </Link>
            <Link className="rankingsMetaLink" to={bannedOnly ? "/users" : "/users/banned"}>
              {bannedOnly ? "Player directory" : "Banned users"}
            </Link>
          </nav>
        </header>

        {error ? <InlineState kind="error">{error}</InlineState> : null}
        {bannedOnly ? (
          <InlineState className="usersBanNotice">
            <FontAwesomeIcon icon={faShieldHalved} aria-hidden="true" />
            <span>
              Banned accounts are excluded from the rankings. Ratings shown here are estimates.
            </span>
          </InlineState>
        ) : null}

        <div className="usersToolbar">
          <div className="usersRatingControl">
            <span id="users-rating-label">{bannedOnly ? "Estimated ratings" : "Ratings"}</span>
            <div
              className="usersDisplayModeGroup"
              role="group"
              aria-labelledby="users-rating-label"
            >
              {ratingDisplayOptions.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={ratingDisplayMode === option}
                  onClick={() => setRatingDisplayMode(option)}
                >
                  {option === "peak" ? "Peak" : "Current"}
                </button>
              ))}
            </div>
          </div>

          <div className="usersSortControl">
            <label htmlFor="users-sort">Sort by</label>
            <select
              id="users-sort"
              value={sortKey}
              onChange={(event) => {
                const key = userColumns.find((column) => column.key === event.target.value)?.key;
                if (key) changeSort(key);
              }}
            >
              {userColumns.map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={toggleDirection}
              aria-label={sortDirection === "asc" ? "Sort descending" : "Sort ascending"}
            >
              {sortDirection === "asc" ? "↑" : "↓"}
            </button>
          </div>
        </div>

        <div className="usersMeta">
          <div className="usersResultCount">
            <span aria-live="polite">
              {loading
                ? "Loading players…"
                : activeOpeningFilter
                  ? `${filteredRows.length} of ${rows.length} players`
                  : `${rows.length} players`}
            </span>
            {activeOpeningFilter ? (
              <button
                className="atomicOpeningTag"
                type="button"
                onClick={() => setActiveOpeningFilter("")}
                aria-label={`Clear ${getOpeningDisplayLabel(activeOpeningFilter)} filter`}
                aria-pressed="true"
              >
                {getOpeningDisplayLabel(activeOpeningFilter)} <span aria-hidden="true">×</span>
              </button>
            ) : null}
          </div>
          {!bannedOnly ? (
            <details className="usersHelp">
              <summary>Don&apos;t see yourself here?</summary>
              <p>
                Message <strong>seaside_tiramisu</strong> on Lichess to be added to the rating
                system. Your account should be at least six months old, unless you are genuinely new
                to atomic. If you are using a newer account but have played before, send your old
                accounts along with the new one.
              </p>
            </details>
          ) : null}
        </div>

        {!error && !loading && rows.length === 0 ? (
          <InlineState kind="empty">No players available.</InlineState>
        ) : null}

        {!error && !loading && rows.length > 0 && filteredRows.length === 0 ? (
          <InlineState kind="empty">
            No players found for {getOpeningDisplayLabel(activeOpeningFilter)}.
          </InlineState>
        ) : null}

        {!error && !loading && filteredRows.length > 0 ? (
          <DataTable
            wrapperClassName="usersTableWrap"
            className="usersTable"
            role="table"
            aria-label={
              ratingDisplayMode === "peak"
                ? "Player directory peak ratings"
                : "Player directory current ratings"
            }
          >
            <colgroup>
              {userColumns.map(({ key }) => (
                <col
                  key={key}
                  className={isUserRatingMode(key) ? "usersRatingColumn" : `usersColumn-${key}`}
                />
              ))}
            </colgroup>
            <thead>
              <tr>
                {userColumns.map(({ key, label }) => (
                  <SortableTableHeader
                    key={key}
                    active={sortKey === key}
                    direction={sortDirection}
                    label={label}
                    onSort={() => changeSort(key)}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((row) => {
                const aliasesOpen = expandedAliases === row.username;
                return (
                  <Fragment key={row.username}>
                    <tr role="row" className="usersPlayerRow">
                      <th scope="row" className="usersPlayerCell">
                        <PlayerLink className="rankingLink" username={row.username}>
                          {row.username}
                        </PlayerLink>
                        {row.banned ? (
                          <span className="usersClassificationTag usersClassificationTagCheater">
                            Cheater
                          </span>
                        ) : null}
                        {row.bot ? <span className="usersClassificationTag">Bot</span> : null}
                      </th>
                      {userRatingModes.map((mode) => (
                        <td className="usersRatingCell" key={mode}>
                          <span className="usersCompactLabel">{modeLabels[mode]}</span>
                          {row[mode][ratingDisplayMode].display}
                        </td>
                      ))}
                      <td className="usersOpeningsCell">
                        <span className="usersCompactLabel">Openings</span>
                        {row.openings.length > 0 ? (
                          <div className="usersOpeningTags">
                            {row.openings.map((opening) => {
                              const openingKey = normalizeOpeningKey(opening);
                              return (
                                <button
                                  type="button"
                                  key={openingKey}
                                  className="atomicOpeningTag"
                                  aria-pressed={activeOpeningFilter === openingKey}
                                  onClick={() =>
                                    setActiveOpeningFilter((current) =>
                                      current === openingKey ? "" : openingKey,
                                    )
                                  }
                                >
                                  {getOpeningDisplayLabel(opening)}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="usersMissing">—</span>
                        )}
                      </td>
                      <td className="usersAliasCell">
                        <span className="usersCompactLabel">Aliases</span>
                        {row.aliasCount > 0 ? (
                          <button
                            type="button"
                            className="usersAliasToggle"
                            aria-label={`Aliases for ${row.username}, ${row.aliasCount}`}
                            aria-expanded={aliasesOpen}
                            onClick={() => setExpandedAliases(aliasesOpen ? "" : row.username)}
                          >
                            {row.aliasCount}
                            <FontAwesomeIcon icon={faChevronDown} aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="usersMissing">0</span>
                        )}
                      </td>
                    </tr>
                    {aliasesOpen ? (
                      <tr role="row" className="usersAliasRow">
                        <td colSpan={userColumns.length}>
                          <ul className="usersAliasList" aria-label={`Aliases for ${row.username}`}>
                            {row.aliases.map((alias) => (
                              <li key={alias}>{alias.toLowerCase()}</li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </DataTable>
        ) : null}
      </div>
    </div>
  );
};

export const UsersPage = () => <UsersTablePage />;
export const BannedUsersPage = () => <UsersTablePage bannedOnly />;
