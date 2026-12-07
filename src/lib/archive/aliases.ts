import { normalizeUsername } from "../../utils/playerNames";
import { cachedRequest } from "../../utils/requestCache";
import { appendArchiveParam, fetchArchiveJson } from "./client";
import type { AliasRow } from "./types";

type CountGamesMode = "y" | "n" | "c" | "o" | "p";

type NormalizedAliasAccountRow = {
  username: string;
  alias: string;
  openings: string[];
  banned: boolean;
  bot: boolean;
  isCounted: boolean;
  accounts: AliasAccount[];
};

export type AliasAccountSource = "lichess" | "chesscom" | "pychess";

export type AliasAccount = {
  alias: string;
  displayAlias: string;
  source: AliasAccountSource;
  isCounted: boolean;
  banned: boolean;
  bot: boolean;
  closed?: true;
  atomic960Games?: number;
};

export type AliasIdentityRow = {
  username: string;
  aliases: string[];
  openings: string[];
  banned: boolean;
  bot: boolean;
  accounts: AliasAccount[];
};

export const getAliasIdentityUsernames = (
  username: string,
  identity: AliasIdentityRow | null | undefined,
): string[] => {
  const normalizedNames = [username, identity?.username, ...(identity?.aliases ?? [])]
    .map(normalizeUsername)
    .filter(Boolean);
  const accountNames = (identity?.accounts ?? []).flatMap((account) =>
    (account.source === "pychess" ? [account.alias] : [account.alias, account.displayAlias])
      .map((value) =>
        account.source === "pychess" ? String(value).trim() : normalizeUsername(value),
      )
      .filter(Boolean),
  );
  return [...new Set([...normalizedNames, ...accountNames])];
};

type AliasIdentityAccumulator = {
  username: string;
  aliases: Set<string>;
  openings: Set<string>;
  accounts: AliasAccount[];
  hasActiveAccount: boolean;
  hasBannedAccount: boolean;
  hasBannedCanonicalAccount: boolean;
  hasBotAccount: boolean;
  hasBotCanonicalAccount: boolean;
};

const COUNT_GAMES_MODES = new Set<CountGamesMode>(["y", "n", "c", "o", "p"]);
const aliasRowsCache = new Map<string, Promise<AliasIdentityRow[]>>();
const rawAliasRowsCache = new Map<string, Promise<AliasRow[]>>();
const canonicalProfileUsernameCache = new Map<string, Promise<string>>();
const profileAliasEntryCache = new Map<string, Promise<AliasIdentityRow | null>>();

const createLichessAccount = (
  alias: string,
  isCounted: boolean = true,
  banned: boolean = false,
  bot: boolean = false,
): AliasAccount => ({
  alias,
  displayAlias: alias,
  source: "lichess",
  isCounted,
  banned,
  bot,
});

const createChessComAccount = (
  alias: string,
  displayAlias: string,
  banned: boolean,
  bot: boolean,
): AliasAccount => ({
  alias,
  displayAlias,
  source: "chesscom",
  isCounted: true,
  banned,
  bot,
});

const createPyChessAccount = (alias: string, banned: boolean, bot: boolean): AliasAccount => ({
  alias,
  displayAlias: normalizeUsername(alias),
  source: "pychess",
  isCounted: true,
  banned,
  bot,
});

const normalizeCountGamesValue = (value: AliasRow["count_games"] | undefined): CountGamesMode => {
  const normalizedValue = String(value ?? "y")
    .trim()
    .toLowerCase() as CountGamesMode;
  return COUNT_GAMES_MODES.has(normalizedValue) ? normalizedValue : "y";
};

const createAliasAccounts = (
  alias: string,
  rawAlias: string,
  countGames: CountGamesMode,
  banned: boolean,
  bot: boolean,
): AliasAccount[] => {
  if (countGames === "p") return [createPyChessAccount(rawAlias.trim(), banned, bot)];

  const accounts: AliasAccount[] = [];
  const chessComDisplayAlias = normalizeUsername(rawAlias || alias);

  if (countGames !== "c") {
    accounts.push(createLichessAccount(alias, countGames !== "n", banned, bot));
  }

  if (countGames === "c" || countGames === "o") {
    accounts.push(createChessComAccount(alias, chessComDisplayAlias, banned, bot));
  }

  return accounts;
};

const mergeAliasAccounts = (accounts: AliasAccount[] = []): AliasAccount[] => {
  const accountsByKey = new Map<string, AliasAccount>();

  accounts.forEach((account) => {
    const source = account.source;
    const alias =
      source === "pychess" ? String(account.alias).trim() : normalizeUsername(account.alias);
    if (!alias) return;

    const displayAlias =
      source !== "lichess"
        ? normalizeUsername(account.displayAlias || account.alias)
        : String(account.displayAlias || "").trim() || alias;
    accountsByKey.set(`${source}:${alias}`, {
      alias,
      displayAlias,
      source,
      isCounted: Boolean(account.isCounted),
      banned: Boolean(account.banned),
      bot: Boolean(account.bot),
      ...(account.closed && { closed: true }),
      ...(account.atomic960Games !== undefined && { atomic960Games: account.atomic960Games }),
    });
  });

  return [...accountsByKey.values()];
};

const parsePostgresArrayLiteral = (value: string): string[] => {
  const rawValue = value.trim();
  if (!rawValue || rawValue === "{}") return [];
  if (!rawValue.startsWith("{") || !rawValue.endsWith("}")) return [rawValue];

  const values: string[] = [];
  let currentValue = "";
  let isQuoted = false;
  let tokenWasQuoted = false;
  let isEscaped = false;

  const pushCurrentValue = () => {
    const nextValue = tokenWasQuoted ? currentValue : currentValue.trim();
    if (tokenWasQuoted || nextValue.toUpperCase() !== "NULL") values.push(nextValue);
    currentValue = "";
    tokenWasQuoted = false;
  };

  for (const char of rawValue.slice(1, -1)) {
    if (isEscaped) {
      currentValue += char;
      isEscaped = false;
      continue;
    }

    if (isQuoted) {
      if (char === "\\") {
        isEscaped = true;
        continue;
      }
      if (char === '"') {
        isQuoted = false;
        tokenWasQuoted = true;
        continue;
      }
      currentValue += char;
      continue;
    }

    if (char === '"') {
      isQuoted = true;
      tokenWasQuoted = true;
      continue;
    }

    if (char === ",") {
      pushCurrentValue();
      continue;
    }

    currentValue += char;
  }

  pushCurrentValue();
  return values;
};

const normalizeOpenings = (openings: unknown): string[] => {
  const openingValues = typeof openings === "string" ? parsePostgresArrayLiteral(openings) : [];

  return [
    ...new Set(
      openingValues
        .map((opening) =>
          String(opening || "")
            .trim()
            .toLowerCase(),
        )
        .filter(Boolean),
    ),
  ];
};

const isCountedMode = (countGames: CountGamesMode): boolean => countGames !== "n";

const normalizeAliasAccountRow = (
  row: AliasRow | null | undefined,
): NormalizedAliasAccountRow | null => {
  const username = normalizeUsername(row?.username);
  const rawAlias = String(row?.alias || "").trim();
  const countGames = normalizeCountGamesValue(row?.count_games);
  const alias = countGames === "p" ? rawAlias : normalizeUsername(row?.alias);

  if (!username || !alias) return null;

  return {
    username,
    alias,
    banned: Boolean(row?.banned),
    bot: row?.bot === true || row?.bot === 1,
    isCounted: isCountedMode(countGames),
    openings: normalizeOpenings(row?.openings),
    accounts: createAliasAccounts(
      alias,
      rawAlias,
      countGames,
      Boolean(row?.banned),
      row?.bot === true || row?.bot === 1,
    ).map((account) => {
      if (account.source === "pychess") {
        const atomic960Games = row?.atomic960_games;
        return atomic960Games == null ? account : { ...account, atomic960Games };
      }
      const status =
        countGames === "o" && account.source === "chesscom"
          ? row?.chesscom_account_status
          : row?.account_status;
      return status === "dead" ? { ...account, closed: true } : account;
    }),
  };
};

const notNull = <T>(value: T | null): value is T => value !== null;

const createAliasIdentityAccumulator = (username: string): AliasIdentityAccumulator => ({
  username,
  aliases: new Set(),
  openings: new Set(),
  accounts: [],
  hasActiveAccount: false,
  hasBannedAccount: false,
  hasBannedCanonicalAccount: false,
  hasBotAccount: false,
  hasBotCanonicalAccount: false,
});

const addAliasAccountRow = (
  accumulator: AliasIdentityAccumulator,
  row: NormalizedAliasAccountRow,
): void => {
  accumulator.accounts.push(...row.accounts);
  if (row.banned || row.bot) {
    if (row.bot) {
      accumulator.hasBotAccount = true;
      accumulator.hasBotCanonicalAccount ||= row.alias === row.username;
    }
    if (!row.banned) return;
    accumulator.hasBannedAccount = true;
    accumulator.hasBannedCanonicalAccount ||= row.alias === row.username;
    return;
  }

  accumulator.hasActiveAccount = true;
  if (row.alias !== accumulator.username) accumulator.aliases.add(row.alias);
  row.openings.forEach((opening) => accumulator.openings.add(opening));
};

const buildAliasIdentityRow = (
  username: string,
  rows: NormalizedAliasAccountRow[],
): AliasIdentityRow | null => {
  if (!username || rows.length === 0) return null;

  const accumulator = rows.reduce((nextAccumulator, row) => {
    addAliasAccountRow(nextAccumulator, row);
    return nextAccumulator;
  }, createAliasIdentityAccumulator(username));

  return {
    username: accumulator.username,
    aliases: [...accumulator.aliases],
    openings: [...accumulator.openings],
    banned:
      accumulator.hasBannedCanonicalAccount ||
      (!accumulator.hasActiveAccount && accumulator.hasBannedAccount),
    bot:
      accumulator.hasBotCanonicalAccount ||
      (!accumulator.hasActiveAccount && accumulator.hasBotAccount),
    accounts: mergeAliasAccounts(accumulator.accounts),
  };
};

const addGroupedAliasRow = (
  rowsByUsername: Map<string, NormalizedAliasAccountRow[]>,
  row: NormalizedAliasAccountRow,
): void => {
  const existingRows = rowsByUsername.get(row.username);
  if (existingRows) {
    existingRows.push(row);
    return;
  }

  rowsByUsername.set(row.username, [row]);
};

export const buildAliasIdentityRowsFromArchiveRows = (
  rows: AliasRow[] = [],
): AliasIdentityRow[] => {
  const rowsByUsername = new Map<string, NormalizedAliasAccountRow[]>();

  rows.forEach((rawRow) => {
    const row = normalizeAliasAccountRow(rawRow);
    if (row) addGroupedAliasRow(rowsByUsername, row);
  });

  return Array.from(rowsByUsername.entries())
    .map(([username, identityRows]) => buildAliasIdentityRow(username, identityRows))
    .filter(notNull);
};

const getFirstAliasIdentityRow = (rows: AliasRow[]): AliasIdentityRow | null =>
  buildAliasIdentityRowsFromArchiveRows(rows)[0] ?? null;

const fetchRawAliasRows = async (query = ""): Promise<AliasRow[]> =>
  cachedRequest(rawAliasRowsCache, ["aliases-raw", query], async () => {
    const params = new URLSearchParams({ resource: "aliases" });
    const normalizedQuery = normalizeUsername(query);
    if (normalizedQuery) params.set("query", normalizedQuery);
    return fetchArchiveJson<AliasRow[]>(params);
  });

const fetchAliasIdentityRowForUsername = async (
  username: string,
): Promise<AliasIdentityRow | null> => {
  const params = new URLSearchParams({ resource: "aliases" });
  appendArchiveParam(params, "username", username);
  const rows = await fetchArchiveJson<AliasRow[]>(params);
  const exactAggregateRow = getFirstAliasIdentityRow(rows);
  return exactAggregateRow;
};

const resolveCanonicalProfileUsername = async (value: string): Promise<string> =>
  cachedRequest(canonicalProfileUsernameCache, ["canonical-profile-username", value], async () => {
    const requestedUsername = String(value).trim();
    const username = normalizeUsername(requestedUsername);
    if (!requestedUsername) return "";

    const identityRow = await fetchProfileAliasRow(requestedUsername);
    return identityRow?.username || username;
  });

export const resolveProfileUsernameFromAliases = async (value: string): Promise<string> =>
  resolveCanonicalProfileUsername(value);

export const fetchProfileAliasRow = async (value: string): Promise<AliasIdentityRow | null> =>
  cachedRequest(profileAliasEntryCache, ["profile-alias-entry", value], async () => {
    const username = String(value).trim();
    if (!username) return null;

    return fetchAliasIdentityRowForUsername(username);
  });

export const fetchAliasRows = async (query = ""): Promise<AliasIdentityRow[]> =>
  // Let failed archive reads reject so neither cache retains an empty success
  // and React Query can retry after a temporary Turso/API failure.
  cachedRequest(aliasRowsCache, ["aliases", query], async () =>
    buildAliasIdentityRowsFromArchiveRows(await fetchRawAliasRows(query)),
  );
