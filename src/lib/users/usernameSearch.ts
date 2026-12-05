import type { UsernameRecord } from "../../../shared/domain/users";
import { normalizeUsername } from "../../utils/playerNames";
import { cachedRequest } from "../../utils/requestCache";
import { type AliasIdentityRow, fetchAliasRows, fetchProfileAliasRow } from "../archive/aliases";
import { appendArchiveParam, fetchArchiveJson } from "../archive/client";
import { getSupabaseClient } from "../supabase/client";
import { loadSupabaseRows } from "../supabase/rows";

const USERNAME_SUGGESTION_LIMIT = 8;
const usernameResolutionCache = new Map<string, Promise<string>>();
const usernameMatchCache = new Map<string, Promise<UsernameSearchMatches>>();
const usernameSuggestionCache = new Map<string, Promise<UsernameSearchSuggestion[]>>();

export type UsernameSearchSuggestion = {
  username: string;
  matchedName: string;
  matchType: "username" | "alias";
  banned: boolean;
  accountUsername: string | null;
  hasAtomicTourPoints: boolean;
};

type UsernameSearchSuggestionOptions = {
  excludePyChessAliases?: boolean;
  includeBannedAliases?: boolean;
  includeRelatedAliases?: boolean;
};

type UsernameSearchMatches = {
  suggestions: UsernameSearchSuggestion[];
  aliasRows: AliasIdentityRow[];
};

type RankedUsernameSearchSuggestion = UsernameSearchSuggestion & {
  rank: number;
};

const RELATED_ALIAS_RANK = 6;

type AtomicTourRankingRow = {
  snapshot_date?: string | null;
  player_name?: string | null;
  points?: number | string | null;
};

const fetchAtomicTourPlayersWithPoints = async (playerNames: string[]): Promise<Set<string>> => {
  if (!playerNames.length) return new Set();

  const supabase = getSupabaseClient();
  const latestRows = await loadSupabaseRows<AtomicTourRankingRow>(
    "atomic_tour_ranking_snapshots",
    supabase
      .from("atomic_tour_ranking_snapshots")
      .select("snapshot_date")
      .order("snapshot_date", { ascending: false })
      .limit(1),
  ).catch(() => []);
  const latestSnapshotDate = String(latestRows[0]?.snapshot_date ?? "").trim();
  if (!latestSnapshotDate) return new Set();

  const rankingRows = await loadSupabaseRows<AtomicTourRankingRow>(
    "atomic_tour_ranking_snapshots",
    supabase
      .from("atomic_tour_ranking_snapshots")
      .select("player_name,points")
      .eq("snapshot_date", latestSnapshotDate)
      .in("player_name", playerNames),
  ).catch(() => []);

  return new Set(
    rankingRows
      .filter((row) => Number(row.points) > 0)
      .map((row) => normalizeUsername(row.player_name))
      .filter(Boolean),
  );
};

const getSuggestionRank = (
  query: string,
  value: string,
  matchType: UsernameSearchSuggestion["matchType"],
): number | null => {
  if (!value.includes(query)) return null;

  const typeOffset = matchType === "username" ? 0 : 1;
  if (value === query) return typeOffset;
  if (value.startsWith(query)) return 2 + typeOffset;
  return 4 + typeOffset;
};

const addSuggestion = (
  suggestionsByMatchedName: Map<string, RankedUsernameSearchSuggestion>,
  suggestion: RankedUsernameSearchSuggestion,
): void => {
  const existingSuggestion = suggestionsByMatchedName.get(suggestion.matchedName);
  if (!existingSuggestion || suggestion.rank < existingSuggestion.rank) {
    suggestionsByMatchedName.set(suggestion.matchedName, suggestion);
  }
};

const compareNames = (
  first: RankedUsernameSearchSuggestion,
  second: RankedUsernameSearchSuggestion,
): number =>
  first.matchedName.length - second.matchedName.length ||
  first.matchedName.localeCompare(second.matchedName);

const editDistance = (query: string, name: string): number => {
  let previous = Array.from({ length: query.length + 1 }, (_, index) => index);
  for (const [index, character] of [...name].entries()) {
    const next = [index + 1];
    for (let j = 0; j < query.length; j++) {
      next.push(
        Math.min(next[j]! + 1, previous[j + 1]! + 1, previous[j]! + Number(query[j] !== character)),
      );
    }
    previous = next;
  }
  return previous[query.length]!;
};

const orderRelatedSuggestions = (
  suggestions: RankedUsernameSearchSuggestion[],
  query: string,
  limit: number,
): RankedUsernameSearchSuggestion[] => {
  const byUsername = new Map<string, RankedUsernameSearchSuggestion[]>();
  for (const suggestion of suggestions) {
    const group = byUsername.get(suggestion.username) ?? [];
    group.push(suggestion);
    byUsername.set(suggestion.username, group);
  }

  const matches = suggestions
    .filter(({ rank }) => rank < RELATED_ALIAS_RANK)
    .sort(
      (first, second) =>
        Math.floor(first.rank / 2) - Math.floor(second.rank / 2) ||
        first.matchedName.length - second.matchedName.length ||
        first.rank - second.rank ||
        first.matchedName.localeCompare(second.matchedName),
    );
  const ordered: RankedUsernameSearchSuggestion[] = [];
  for (const bestMatch of matches) {
    const group = byUsername.get(bestMatch.username);
    if (!group) continue;
    byUsername.delete(bestMatch.username);
    ordered.push(bestMatch);

    const canonical = group.find((suggestion) => suggestion.matchType === "username");
    if (canonical && canonical !== bestMatch) ordered.push(canonical);
    const aliases = group
      .filter((suggestion) => suggestion.matchType === "alias" && suggestion !== bestMatch)
      .map((suggestion) => ({
        suggestion,
        distance: editDistance(query, normalizeUsername(suggestion.matchedName)),
      }))
      .sort(
        (first, second) =>
          first.suggestion.rank - second.suggestion.rank ||
          first.distance - second.distance ||
          compareNames(first.suggestion, second.suggestion),
      );
    ordered.push(...aliases.map(({ suggestion }) => suggestion));
    if (ordered.length >= limit) break;
  }
  return ordered.slice(0, limit);
};

const fetchMatchingUsernames = async (query: string): Promise<string[]> => {
  const supabase = getSupabaseClient();
  const params = new URLSearchParams({ resource: "usernames" });
  appendArchiveParam(params, "query", query);
  const [archiveRows, userRows] = await Promise.all([
    fetchArchiveJson<UsernameRecord[]>(params),
    loadSupabaseRows<UsernameRecord>(
      "users",
      supabase.from("users").select("username").ilike("username", `%${query}%`).limit(12),
    ).catch(() => []),
  ]);

  return [
    ...new Set(
      [...archiveRows, ...userRows].map((row) => normalizeUsername(row.username)).filter(Boolean),
    ),
  ];
};

const findUsernameSuggestions = async (
  query: string,
  limit: number,
  options: UsernameSearchSuggestionOptions,
): Promise<UsernameSearchMatches> => {
  const suggestionsByMatchedName = new Map<string, RankedUsernameSearchSuggestion>();
  const [aliasRows, usernames] = await Promise.all([
    fetchAliasRows(query),
    fetchMatchingUsernames(query),
  ]);

  const pyChessNames = new Set<string>();
  const otherNames = new Set<string>();
  if (options.excludePyChessAliases) {
    for (const row of aliasRows) {
      otherNames.add(row.username);
      for (const account of row.accounts) {
        const names = account.source === "pychess" ? pyChessNames : otherNames;
        names.add(normalizeUsername(account.alias));
        names.add(normalizeUsername(account.displayAlias));
      }
    }
  }
  const isPyChessOnly = (name: string) => pyChessNames.has(name) && !otherNames.has(name);

  aliasRows.forEach((row) => {
    const members = new Map([row.username, ...row.aliases].map((name) => [name, row.banned]));
    if (options.includeBannedAliases) {
      for (const account of row.accounts) {
        if (account.banned && !account.bot && !members.has(account.alias)) {
          members.set(account.alias, true);
        }
      }
    }

    members.forEach((banned, name) => {
      const normalizedMatchedName = normalizeUsername(name);
      if (isPyChessOnly(normalizedMatchedName)) return;
      const matchType = name === row.username ? "username" : "alias";
      const rank = getSuggestionRank(query, normalizedMatchedName, matchType);
      if (rank === null && !options.includeRelatedAliases) return;

      const pyChessAccount = options.excludePyChessAliases
        ? undefined
        : row.accounts.find(
            (account) =>
              account.source === "pychess" &&
              (normalizeUsername(account.alias) === normalizedMatchedName ||
                normalizeUsername(account.displayAlias) === normalizedMatchedName),
          );
      const matchedName = pyChessAccount
        ? String(pyChessAccount.alias).trim()
        : normalizedMatchedName;

      addSuggestion(suggestionsByMatchedName, {
        username: row.username,
        matchedName,
        matchType,
        banned,
        accountUsername: null,
        hasAtomicTourPoints: false,
        rank: rank ?? RELATED_ALIAS_RANK,
      });
    });
  });

  usernames.forEach((username) => {
    const knownSuggestion = suggestionsByMatchedName.get(username);
    if (
      isPyChessOnly(username) ||
      knownSuggestion?.banned ||
      (knownSuggestion && options.includeRelatedAliases)
    )
      return;
    const rank = getSuggestionRank(query, username, "username");
    if (rank === null) return;

    addSuggestion(suggestionsByMatchedName, {
      username,
      matchedName: username,
      matchType: "username",
      banned: false,
      accountUsername: null,
      hasAtomicTourPoints: false,
      rank,
    });
  });

  const candidates = [...suggestionsByMatchedName.values()];
  const suggestions = options.includeRelatedAliases
    ? orderRelatedSuggestions(candidates, query, limit)
    : candidates
        .sort((first, second) => first.rank - second.rank || compareNames(first, second))
        .slice(0, limit);

  return {
    suggestions: suggestions.map(({ rank: _rank, ...suggestion }) => suggestion),
    aliasRows,
  };
};

const loadSuggestionLinks = async ({
  suggestions,
  aliasRows,
}: UsernameSearchMatches): Promise<UsernameSearchSuggestion[]> => {
  const aliasRowsByUsername = new Map(aliasRows.map((row) => [row.username, row]));
  const accountCandidatesBySuggestion = suggestions.map((suggestion) => {
    const identity = aliasRowsByUsername.get(suggestion.username);
    if (suggestion.banned || identity?.bot) return [];

    return [
      suggestion.matchedName,
      suggestion.username,
      ...(identity?.accounts ?? [])
        .filter((account) => account.source === "lichess" && !account.banned && !account.bot)
        .map((account) => account.alias),
    ]
      .map(normalizeUsername)
      .filter(Boolean);
  });
  const accountCandidates = [...new Set(accountCandidatesBySuggestion.flat())];
  const tourCandidatesBySuggestion = suggestions.map((suggestion) => {
    const identity = aliasRowsByUsername.get(suggestion.username);
    return [
      suggestion.matchedName,
      suggestion.username,
      ...(identity?.aliases ?? []),
      ...(identity?.accounts ?? []).flatMap((account) => [account.alias, account.displayAlias]),
    ]
      .map(normalizeUsername)
      .filter(Boolean);
  });
  const tourCandidates = [...new Set(tourCandidatesBySuggestion.flat())];
  const [registeredRows, atomicTourPlayersWithPoints] = await Promise.all([
    accountCandidates.length
      ? loadSupabaseRows<UsernameRecord>(
          "users",
          getSupabaseClient().from("users").select("username").in("username", accountCandidates),
        ).catch(() => [])
      : [],
    fetchAtomicTourPlayersWithPoints(tourCandidates),
  ]);
  const registeredUsernames = new Set(
    registeredRows.map((row) => normalizeUsername(row.username)).filter(Boolean),
  );

  return suggestions.map((suggestion, index) => ({
    ...suggestion,
    accountUsername:
      accountCandidatesBySuggestion[index]?.find((username) => registeredUsernames.has(username)) ??
      null,
    hasAtomicTourPoints:
      tourCandidatesBySuggestion[index]?.some((username) =>
        atomicTourPlayersWithPoints.has(username),
      ) ?? false,
  }));
};

export const searchUsernameSuggestions = async (
  value: string,
  limit = USERNAME_SUGGESTION_LIMIT,
  options: UsernameSearchSuggestionOptions = {},
  onMatches?: (suggestions: UsernameSearchSuggestion[]) => void,
): Promise<UsernameSearchSuggestion[]> => {
  const query = normalizeUsername(value);
  if (query.length < 3 || !/^[a-z0-9_-]+$/.test(query)) return [];

  const key = { query, limit, options };
  const matches = await cachedRequest(usernameMatchCache, key, () =>
    findUsernameSuggestions(query, limit, options),
  );
  onMatches?.(matches.suggestions);
  return cachedRequest(usernameSuggestionCache, key, () => loadSuggestionLinks(matches));
};

export const resolveUsernameInput = async (value: string): Promise<string> =>
  cachedRequest(usernameResolutionCache, ["resolved-username", value], async () => {
    const exactUsername = String(value).trim();
    const username = normalizeUsername(exactUsername);
    if (!exactUsername) return "";

    const identity = await fetchProfileAliasRow(exactUsername);
    if (identity?.username) return identity.username;
    return username;
  });

export const resolveUsernameInputs = async (values: string[] = []): Promise<string[]> =>
  Promise.all(values.map((value) => resolveUsernameInput(value)));
