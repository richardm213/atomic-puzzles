import { z } from "zod";

import {
  isMode,
  minimumProfileRatingGames,
  type Mode,
  modeOptions,
  rankingEligibilityByMode,
} from "../../src/constants/matches";
import type { PlayerOfDay } from "../../src/lib/archive/types";
import { createServerSupabase } from "../platform/environment";
import { getArchiveClient } from "./client";
import {
  decodePackedTimeline,
  ratingsWithMatchOrientation,
  timelineWithValidatedLengths,
} from "./gameTimeline";

type JsonRow = Record<string, unknown>;

const MODE_IDS = {
  hyperbullet: 0,
  bullet: 1,
  blitz: 2,
  wolfrandom: 3,
  atomic960: 4,
  rapid: 5,
  ultrabullet: 6,
} as const satisfies Record<Mode, number>;
const SOURCE_IDS = {
  lobby: 0,
  arena: 1,
  friend: 2,
  swiss: 3,
  chesscom: 4,
  pychess: 5,
} as const;
type ArchiveSchemaVersion = 2 | 3 | 4 | 5 | 7;
let schemaVersionPromise: Promise<ArchiveSchemaVersion> | null = null;

const getSchemaVersion = (): Promise<ArchiveSchemaVersion> => {
  schemaVersionPromise ??= getArchiveClient()
    .execute("select value from metadata where key='schema_version'")
    .then((result) => {
      const value = Number(result.rows[0]?.value);
      return value >= 7 ? 7 : value >= 5 ? 5 : value === 4 ? 4 : value === 3 ? 3 : 2;
    })
    .catch((error: unknown) => {
      schemaVersionPromise = null;
      throw error;
    });
  return schemaVersionPromise;
};
const modeNameSql = (column: string): string =>
  `case ${column} ${Object.entries(MODE_IDS)
    .map(([mode, id]) => `when ${id} then '${mode}'`)
    .join(" ")} else 'unknown' end`;
const monthlyRankedSql = (prefix = "") =>
  `${prefix}rank>0 and (${prefix}mode<>${MODE_IDS.ultrabullet} or ${prefix}games>=${rankingEligibilityByMode.ultrabullet.minGames})`;
const dailyPlayerMinimumGamesSql = modeOptions
  .map((mode) => `when ${MODE_IDS[mode]} then ${minimumProfileRatingGames(mode)}`)
  .join(" ");
const MAX_PAGE_SIZE = 200;
const MAX_PAGE_NUMBER = 100_000;
const MAX_ROW_LIMIT = 10_000;
const DEFAULT_SEARCH_LIMIT = 36;
const USERNAME_SEARCH_PATTERN = /^[a-z0-9_-]+$/;

const RESOURCE_PARAMETERS: Record<string, ReadonlySet<string>> = {
  game: new Set(["resource", "gameId"]),
  matches: new Set([
    "resource",
    "mode",
    "username",
    "pairA",
    "pairB",
    "matchId",
    "startTs",
    "endTs",
    "timeControl",
    "timeControlInitial",
    "timeControlIncrement",
    "sources",
    "ratingMin",
    "ratingMax",
    "ratingFilterType",
    "page",
    "pageSize",
    "includeTotal",
  ]),
  player_summary: new Set(["resource", "username"]),
  player_game_counts: new Set(["resource", "username"]),
  latest_match: new Set(["resource"]),
  aliases: new Set(["resource", "username", "query", "limit"]),
  weekly_ratings: new Set(["resource", "username", "mode"]),
  ratings: new Set(["resource", "username", "mode", "limit"]),
  player_directory: new Set(["resource", "limit"]),
  player_of_day: new Set(["resource"]),
  leaderboard: new Set(["resource", "month", "mode", "username", "limit"]),
  yearly_leaderboard: new Set(["resource", "year", "mode", "limit"]),
  leaderboard_counts: new Set(["resource"]),
  usernames: new Set(["resource", "query", "exact"]),
  health: new Set(["resource"]),
};

export class ArchiveRequestError extends Error {}

const enumIdParam = <T extends Record<string, number>>(
  params: URLSearchParams,
  key: string,
  values: T,
): T[keyof T] | null => {
  const value = String(params.get(key) ?? "")
    .trim()
    .toLowerCase();
  if (!value) return null;
  const id = values[value];
  if (id === undefined) throw new ArchiveRequestError(`Unsupported ${key}`);
  return id as T[keyof T];
};

const numberParam = (params: URLSearchParams, key: string): number | null => {
  const raw = params.get(key);
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new ArchiveRequestError(`${key} must be a finite number`);
  return value;
};

const boundedStringParam = (
  params: URLSearchParams,
  key: string,
  maximumLength: number,
): string => {
  const value = String(params.get(key) ?? "").trim();
  if (value.length > maximumLength) {
    throw new ArchiveRequestError(`${key} must be at most ${maximumLength} characters`);
  }
  return value;
};

const positiveIntegerParam = (
  params: URLSearchParams,
  key: string,
  fallback: number,
  maximum?: number,
): number => {
  const value = numberParam(params, key) ?? fallback;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new ArchiveRequestError(`${key} must be a positive integer`);
  }
  return maximum === undefined ? value : Math.min(value, maximum);
};

const optionalPositiveIntegerParam = (
  params: URLSearchParams,
  key: string,
  maximum: number,
): number => {
  if (!params.has(key)) return 0;
  if (!params.get(key)?.trim()) throw new ArchiveRequestError(`${key} must be a positive integer`);
  return positiveIntegerParam(params, key, 1, maximum);
};

const strictBooleanParam = (params: URLSearchParams, key: string, fallback: boolean): boolean => {
  const raw = params.get(key);
  if (raw === null) return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new ArchiveRequestError(`${key} must be true or false`);
};

const escapeLikePattern = (value: string): string => value.replace(/[\\%_]/g, "\\$&");

const validateResourceParameters = (params: URLSearchParams, resource: string): void => {
  const allowed = RESOURCE_PARAMETERS[resource];
  if (!allowed) throw new ArchiveRequestError("Unknown archive resource");
  for (const key of params.keys()) {
    if (!allowed.has(key)) throw new ArchiveRequestError(`Unexpected query parameter: ${key}`);
  }
};

const normalizedRows = (rows: Iterable<Record<string, unknown>>): JsonRow[] =>
  Array.from(rows, (row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [
        key,
        typeof value === "bigint" ? Number(value) : value,
      ]),
    ),
  );

const queryMatches = async (params: URLSearchParams) => {
  const mode = enumIdParam(params, "mode", MODE_IDS);
  const clauses: string[] = [];
  const args: Array<string | number> = [];
  const page = positiveIntegerParam(params, "page", 1);
  if (page > MAX_PAGE_NUMBER) {
    throw new ArchiveRequestError(`page must be at most ${MAX_PAGE_NUMBER}`);
  }
  const pageSize = positiveIntegerParam(params, "pageSize", 100, MAX_PAGE_SIZE);
  const includeTotal = strictBooleanParam(params, "includeTotal", true);
  const emptyPage = {
    rows: [],
    total: 0,
    page,
    pageSize,
    totalPages: 0,
    hasPreviousPage: page > 1,
    hasNextPage: false,
  };
  if (mode !== null) {
    clauses.push("m.mode = ?");
    args.push(mode);
  }
  const archive = getArchiveClient();
  const resolvePlayerId = async (username: string): Promise<number | null> => {
    const result = await archive.execute({
      sql: "select id from players where username=? limit 1",
      args: [username],
    });
    const value = Number(result.rows[0]?.id);
    return Number.isSafeInteger(value) ? value : null;
  };
  const username = boundedStringParam(params, "username", 100).toLowerCase();
  const pairA = boundedStringParam(params, "pairA", 100).toLowerCase();
  const pairB = boundedStringParam(params, "pairB", 100).toLowerCase();
  const matchId = boundedStringParam(params, "matchId", 128);
  if (Boolean(pairA) !== Boolean(pairB)) {
    throw new ArchiveRequestError("pairA and pairB must be supplied together");
  }
  let usernamePlayerId: number | null = null;
  if (username) {
    usernamePlayerId = await resolvePlayerId(username);
    if (usernamePlayerId === null) return emptyPage;
  }
  if (pairA && pairB) {
    const [playerAId, playerBId] = await Promise.all([
      resolvePlayerId(pairA),
      resolvePlayerId(pairB),
    ]);
    if (playerAId === null || playerBId === null) return emptyPage;
    clauses.push(
      "((m.player_1_id = ? and m.player_2_id = ?) or (m.player_1_id = ? and m.player_2_id = ?))",
    );
    args.push(playerAId, playerBId, playerBId, playerAId);
  }
  if (matchId) {
    clauses.push("m.match_id = ?");
    args.push(matchId);
  }
  const startTs = numberParam(params, "startTs");
  const endTs = numberParam(params, "endTs");
  if (startTs !== null && endTs !== null && startTs > endTs) {
    throw new ArchiveRequestError("startTs must be less than or equal to endTs");
  }
  if (startTs !== null) {
    clauses.push("m.start_ts >= ?");
    args.push(startTs);
  }
  if (endTs !== null) {
    clauses.push("m.start_ts <= ?");
    args.push(endTs);
  }
  const timeControl = boundedStringParam(params, "timeControl", 40);
  if (timeControl && timeControl.toLowerCase() !== "all") {
    clauses.push("tc.value = ?");
    args.push(timeControl);
  }
  const timeControlPart = (key: "timeControlInitial" | "timeControlIncrement"): string => {
    const value = boundedStringParam(params, key, 20);
    if (value && !/^\d+(?:\.\d*)?$/.test(value)) {
      throw new ArchiveRequestError(`${key} must be a non-negative number`);
    }
    return value ? String(Number(value)) : "";
  };
  const timeControlInitial = timeControlPart("timeControlInitial");
  const timeControlIncrement = timeControlPart("timeControlIncrement");
  if (timeControlInitial) {
    clauses.push("substr(tc.value, 1, instr(tc.value, '+') - 1) = ?");
    args.push(timeControlInitial);
  }
  if (timeControlIncrement) {
    clauses.push("substr(tc.value, instr(tc.value, '+') + 1) = ?");
    args.push(timeControlIncrement);
  }
  const sourcesSpecified = params.has("sources");
  const sourceValues = boundedStringParam(params, "sources", 100)
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  sourceValues.forEach((source) => {
    if (source !== "unknown" && !(source in SOURCE_IDS)) {
      throw new ArchiveRequestError("Unsupported source");
    }
  });
  const schemaVersion = await getSchemaVersion();
  const normalizedSchema = schemaVersion >= 3;
  const supportsPychess = schemaVersion !== 3;
  if (sourcesSpecified && sourceValues.length === 0) {
    clauses.push("0 = 1");
  } else if (sourceValues.length) {
    const includeUnknown = sourceValues.includes("unknown");
    const sourceIds = sourceValues.flatMap((source) => {
      if (source === "unknown") return [];
      if (!supportsPychess && source === "pychess") return [];
      return [SOURCE_IDS[source as keyof typeof SOURCE_IDS]];
    });
    const sourceClauses = [
      ...(sourceIds.length ? [`m.source in (${sourceIds.map(() => "?").join(",")})`] : []),
      ...(includeUnknown
        ? [supportsPychess ? "m.source not in (0,1,2,3,4,5)" : "m.source not in (0,1,2,3,4)"]
        : []),
    ];
    clauses.push(sourceClauses.length ? `(${sourceClauses.join(" or ")})` : "0 = 1");
    args.push(...sourceIds);
  }
  const ratingMin = numberParam(params, "ratingMin");
  const ratingMax = numberParam(params, "ratingMax");
  if ((ratingMin === null) !== (ratingMax === null)) {
    throw new ArchiveRequestError("ratingMin and ratingMax must be supplied together");
  }
  if (params.has("ratingFilterType") && ratingMin === null) {
    throw new ArchiveRequestError("ratingFilterType requires ratingMin and ratingMax");
  }
  if (ratingMin !== null && ratingMax !== null && ratingMin > ratingMax) {
    throw new ArchiveRequestError("ratingMin must be less than or equal to ratingMax");
  }
  if (ratingMin !== null && ratingMax !== null) {
    const ratingFilterType = params.get("ratingFilterType") ?? "both";
    if (ratingFilterType !== "both" && ratingFilterType !== "average") {
      throw new ArchiveRequestError("ratingFilterType must be both or average");
    }
    if (ratingFilterType === "average") {
      clauses.push("(m.p1_after_rating + m.p2_after_rating) between ? and ?");
      args.push(ratingMin * 20, ratingMax * 20);
    } else {
      clauses.push("m.p1_after_rating between ? and ? and m.p2_after_rating between ? and ?");
      args.push(ratingMin * 10, ratingMax * 10, ratingMin * 10, ratingMax * 10);
    }
  }
  const where = clauses.length ? clauses.join(" and ") : "1 = 1";
  const gamesSelection = normalizedSchema
    ? `(select group_concat(game_entry, '|') from (
          select g.game_id || ',,' || (g.result >> 1) || ',' || ((g.result & 1) + 1)${schemaVersion >= 5 ? " || ',' || gtc.value" : ""} game_entry
          from games g${schemaVersion >= 5 ? " join time_controls gtc on gtc.id=g.time_control_id" : ""} where g.match_id=m.id order by g.game_index)) games`
    : "m.games";
  const tournamentSelection = normalizedSchema ? "t.value tournament_id" : "m.tournament_id";
  const sourceSelection = supportsPychess
    ? "case m.source when 0 then 'lobby' when 1 then 'arena' when 2 then 'friend' when 3 then 'swiss' when 4 then 'chesscom' when 5 then 'pychess' else 'unknown' end"
    : "case m.source when 0 then 'lobby' when 1 then 'arena' when 2 then 'friend' when 3 then 'swiss' when 4 then 'chesscom' else 'unknown' end";
  const tournamentJoin = normalizedSchema ? " left join tournaments t on t.id=m.tournament_id" : "";
  const selectMatch = `select m.match_id,${modeNameSql("m.mode")} mode,p1.username player_1,p2.username player_2,m.start_ts,tc.value time_control,
      ${sourceSelection} source,
      ${tournamentSelection},${gamesSelection},m.p1_before_rating/10.0 p1_before_rating,m.p1_after_rating/10.0 p1_after_rating,
      m.p1_before_rd/10.0 p1_before_rd,m.p1_after_rd/10.0 p1_after_rd,m.p2_before_rating/10.0 p2_before_rating,
      m.p2_after_rating/10.0 p2_after_rating,m.p2_before_rd/10.0 p2_before_rd,m.p2_after_rd/10.0 p2_after_rd
      from matches m join players p1 on p1.id=m.player_1_id join players p2 on p2.id=m.player_2_id
      join time_controls tc on tc.id=m.time_control_id${tournamentJoin}`;
  let result;
  let total: number | null = null;
  const queryLimit = includeTotal ? pageSize : pageSize + 1;
  if (usernamePlayerId !== null) {
    const playerOneWhere = `${where} and m.player_1_id = ?`;
    // The extra player_1 predicate preserves OR semantics for the unlikely self-match case.
    const playerTwoWhere = `${where} and m.player_2_id = ? and m.player_1_id <> ?`;
    const playerOneArgs = [...args, usernamePlayerId];
    const playerTwoArgs = [...args, usernamePlayerId, usernamePlayerId];
    if (includeTotal) {
      const countResult = await archive.execute({
        sql: `select sum(total) as total from (
          select count(*) as total from matches m join time_controls tc on tc.id=m.time_control_id where ${playerOneWhere}
          union all
          select count(*) as total from matches m join time_controls tc on tc.id=m.time_control_id where ${playerTwoWhere})`,
        args: [...playerOneArgs, ...playerTwoArgs],
      });
      total = Number(countResult.rows[0]?.total ?? 0);
    }
    result = await archive.execute({
      sql: `select * from (
        ${selectMatch} where ${playerOneWhere}
        union all
        ${selectMatch} where ${playerTwoWhere}
      ) order by start_ts desc limit ? offset ?`,
      args: [...playerOneArgs, ...playerTwoArgs, queryLimit, (page - 1) * pageSize],
    });
  } else {
    if (includeTotal) {
      const countResult = await archive.execute({
        sql: `select count(*) as total from matches m join time_controls tc on tc.id=m.time_control_id where ${where}`,
        args,
      });
      total = Number(countResult.rows[0]?.total ?? 0);
    }
    result = await archive.execute({
      sql: `${selectMatch} where ${where} order by m.start_ts desc limit ? offset ?`,
      args: [...args, queryLimit, (page - 1) * pageSize],
    });
  }
  const rawRows = normalizedRows(result.rows);
  const hasNextPage = includeTotal ? page * pageSize < (total ?? 0) : rawRows.length > pageSize;
  const rows = rawRows.slice(0, pageSize).map((row) => ({
    ...row,
    games: String(row.games ?? "")
      .split("|")
      .filter(Boolean),
  }));
  const resolvedTotal = total ?? (page - 1) * pageSize + rows.length + (hasNextPage ? 1 : 0);
  const totalPages = includeTotal
    ? Math.ceil(resolvedTotal / pageSize)
    : page + (hasNextPage ? 1 : 0);
  return {
    rows,
    total: resolvedTotal,
    page,
    pageSize,
    totalPages,
    hasPreviousPage: page > 1,
    hasNextPage,
  };
};

const spectatorChatSchema = z.array(z.object({ username: z.string(), text: z.string() }));

// Captures are optional while the archive importer rolls out the chat table.
const querySpectatorChat = async (gameId: string) => {
  try {
    const result = await getArchiveClient().execute({
      sql: "select messages from game_spectator_chat where game_id=? limit 1",
      args: [gameId],
    });
    const raw = result.rows[0]?.messages;
    return typeof raw === "string"
      ? (spectatorChatSchema.safeParse(JSON.parse(raw)).data ?? null)
      : null;
  } catch (error) {
    if (
      error instanceof SyntaxError ||
      (error instanceof Error &&
        /no such table: (?:main\.)?game_spectator_chat\b/i.test(error.message))
    )
      return null;
    throw error;
  }
};

const queryGame = async (params: URLSearchParams) => {
  const schemaVersion = await getSchemaVersion();
  if (schemaVersion < 3) {
    throw new ArchiveRequestError("Individual game data requires normalized matches schema");
  }
  const gameId = boundedStringParam(params, "gameId", 128);
  if (!gameId) throw new ArchiveRequestError("gameId is required");
  const sourceSelection =
    schemaVersion >= 4
      ? "case m.source when 0 then 'lobby' when 1 then 'arena' when 2 then 'friend' when 3 then 'swiss' when 4 then 'chesscom' when 5 then 'pychess' else 'unknown' end"
      : "case m.source when 0 then 'lobby' when 1 then 'arena' when 2 then 'friend' when 3 then 'swiss' when 4 then 'chesscom' else 'unknown' end";
  const gameTimeControlJoin =
    schemaVersion >= 5 ? " join time_controls gtc on gtc.id=g.time_control_id" : "";
  const gameTimeControlSelection = schemaVersion >= 5 ? "gtc.value" : "tc.value";
  const timelineSelection = schemaVersion >= 7 ? "g.timeline" : "g.moves,g.clocks,g.move_ts";
  const result = await getArchiveClient().execute({
    sql: `select g.game_id,g.game_index,g.result,${timelineSelection},g.initial_fen,
      ${schemaVersion >= 4 ? "g.ratings" : "null ratings"},
      m.match_id external_match_id,${modeNameSql("m.mode")} mode,m.start_ts,
      ${sourceSelection} source,
      p1.username player_1,p2.username player_2,${gameTimeControlSelection} time_control,t.value tournament,
      m.p1_before_rating/10.0 p1_before_rating,m.p1_after_rating/10.0 p1_after_rating,
      m.p1_before_rd/10.0 p1_before_rd,m.p1_after_rd/10.0 p1_after_rd,
      m.p2_before_rating/10.0 p2_before_rating,m.p2_after_rating/10.0 p2_after_rating,
      m.p2_before_rd/10.0 p2_before_rd,m.p2_after_rd/10.0 p2_after_rd
      from games g join matches m on m.id=g.match_id
      join players p1 on p1.id=m.player_1_id join players p2 on p2.id=m.player_2_id
      join time_controls tc on tc.id=m.time_control_id${gameTimeControlJoin} left join tournaments t on t.id=m.tournament_id
      where g.game_id=? limit 1`,
    args: [gameId],
  });
  const row = result.rows[0];
  if (!row) return null;
  const { timeline, ...normalized } = normalizedRows([row])[0] ?? {};
  const gameRatings = ratingsWithMatchOrientation(row);
  return {
    ...normalized,
    spectator_chat: await querySpectatorChat(gameId),
    ...(schemaVersion >= 7 ? decodePackedTimeline(timeline) : timelineWithValidatedLengths(row)),
    ratings_are_per_game: gameRatings !== null,
    p1_before_rating: gameRatings?.p1_before_rating ?? null,
    p1_after_rating: gameRatings?.p1_after_rating ?? null,
    p2_before_rating: gameRatings?.p2_before_rating ?? null,
    p2_after_rating: gameRatings?.p2_after_rating ?? null,
  };
};

const queryAliases = async (params: URLSearchParams): Promise<JsonRow[]> => {
  const requested = boundedStringParam(params, "username", 100);
  const search = boundedStringParam(params, "query", 100).toLowerCase();
  if (search && !USERNAME_SEARCH_PATTERN.test(search)) {
    throw new ArchiveRequestError("query contains unsupported username characters");
  }
  if (requested && search) {
    throw new ArchiveRequestError("username and query cannot be supplied together");
  }
  const archive = getArchiveClient();
  const limit =
    optionalPositiveIntegerParam(params, "limit", MAX_ROW_LIMIT) ||
    (search ? DEFAULT_SEARCH_LIMIT : MAX_ROW_LIMIT);
  let canonical = requested.toLowerCase();
  if (requested) {
    const resolved = await archive.execute({
      sql: `select p.username from aliases a join players p on p.id=a.player_id
        where a.alias=? or (a.count_games<>'p' and lower(a.alias)=?)
        order by case when a.alias=? then 0 else 1 end limit 1`,
      args: [requested, requested.toLowerCase(), requested],
    });
    canonical = String(resolved.rows[0]?.username ?? canonical);
  }
  const schema = await archive.execute(`select
    exists(select 1 from pragma_table_info('aliases') where name='bot') as bot,
    exists(select 1 from sqlite_schema where name='alias_account_statuses' and type='table')
      as account_statuses`);
  const botSelection = schema.rows[0]?.bot ? "a.bot" : "0 as bot";
  const includeAccountStatuses = requested && schema.rows[0]?.account_statuses;
  const statusJoin = includeAccountStatuses
    ? `left join alias_account_statuses status on
        status.platform=case a.count_games when 'c' then 'chesscom' when 'p' then 'pychess'
          else 'lichess' end
        and status.alias_key=case when a.count_games='p' then a.alias else lower(a.alias) end`
    : "";
  const statusSelection = includeAccountStatuses
    ? `,status.status as account_status,status.atomic960_games,
        case when a.count_games='o' then (select s.status from alias_account_statuses s
          where s.platform='chesscom' and s.alias_key=lower(a.alias)) end as chesscom_account_status`
    : "";
  const prefixPattern = `${escapeLikePattern(search)}%`;
  const searchPattern = `%${prefixPattern}`;
  const result = await archive.execute(
    search
      ? {
          sql: `select a.alias,p.username,a.banned,${botSelection},a.count_games,a.openings from aliases a
            join players p on p.id=a.player_id
            where p.id in (
              select a2.player_id from aliases a2 join players p2 on p2.id=a2.player_id
              where p2.username like ? escape '\\' or a2.alias like ? escape '\\'
              group by a2.player_id
              order by min(case
                when p2.username=? or a2.alias=? collate nocase then 0
                when p2.username like ? escape '\\' or a2.alias like ? escape '\\' then 1
                else 2
              end),length(p2.username),p2.username limit ?
            ) order by p.username,a.alias`,
          args: [searchPattern, searchPattern, search, search, prefixPattern, prefixPattern, limit],
        }
      : {
          sql: `select a.alias,p.username,a.banned,${botSelection},a.count_games,a.openings${statusSelection}
            from aliases a join players p on p.id=a.player_id ${statusJoin}
            ${canonical ? "where p.username=?" : ""}
            order by p.username,a.alias limit ?`,
          args: canonical ? [canonical, limit] : [limit],
        },
  );
  return normalizedRows(result.rows).map((row) => ({
    ...row,
    banned: Boolean(row.banned),
    bot: Boolean(row.bot),
  }));
};

const queryRatings = async (params: URLSearchParams) => {
  const clauses: string[] = [];
  const args: Array<string | number> = [];
  const mode = enumIdParam(params, "mode", MODE_IDS);
  if (mode !== null) {
    clauses.push("r.mode=?");
    args.push(mode);
  }
  const username = boundedStringParam(params, "username", 100).toLowerCase();
  if (username) {
    clauses.push("p.username=?");
    args.push(username);
  }
  const limit = optionalPositiveIntegerParam(params, "limit", MAX_ROW_LIMIT) || MAX_ROW_LIMIT;
  const result = await getArchiveClient().execute({
    sql: `select p.username,r.rating/10.0 rating,r.peak/10.0 peak,r.peak_date,r.rd/10.0 rd,r.games,
      ${modeNameSql("r.mode")} tc,
      r.rank,r.top20_wins from player_ratings r join players p on p.id=r.username_id
      ${clauses.length ? `where ${clauses.join(" and ")}` : ""} order by r.rank limit ?`,
    args: [...args, limit],
  });
  return normalizedRows(result.rows);
};

const queryPlayerDirectory = async (params: URLSearchParams) => {
  const limit = optionalPositiveIntegerParam(params, "limit", MAX_ROW_LIMIT) || MAX_ROW_LIMIT;
  const result = await getArchiveClient().execute({
    sql: `select p.username,
      max(case when r.mode=0 then r.rating/10.0 end) hyperbullet_rating,
      max(case when r.mode=0 then r.peak/10.0 end) hyperbullet_peak,
      max(case when r.mode=0 then r.rd/10.0 end) hyperbullet_rd,
      max(case when r.mode=6 then r.rating/10.0 end) ultrabullet_rating,
      max(case when r.mode=6 then r.peak/10.0 end) ultrabullet_peak,
      max(case when r.mode=6 then r.rd/10.0 end) ultrabullet_rd,
      max(case when r.mode=1 then r.rating/10.0 end) bullet_rating,
      max(case when r.mode=1 then r.peak/10.0 end) bullet_peak,
      max(case when r.mode=1 then r.rd/10.0 end) bullet_rd,
      max(case when r.mode=2 then r.rating/10.0 end) blitz_rating,
      max(case when r.mode=2 then r.peak/10.0 end) blitz_peak,
      max(case when r.mode=2 then r.rd/10.0 end) blitz_rd,
      max(case when r.mode=5 then r.rating/10.0 end) rapid_rating,
      max(case when r.mode=5 then r.peak/10.0 end) rapid_peak,
      max(case when r.mode=5 then r.rd/10.0 end) rapid_rd,
      max(case when r.mode=4 then r.rating/10.0 end) atomic960_rating,
      max(case when r.mode=4 then r.peak/10.0 end) atomic960_peak,
      max(case when r.mode=4 then r.rd/10.0 end) atomic960_rd
      from player_ratings r join players p on p.id=r.username_id
      where r.mode in (0,1,2,4,5,6)
      group by p.id,p.username order by p.username limit ?`,
    args: [limit],
  });
  return normalizedRows(result.rows);
};

const queryPlayerOfDay = async (timestamp: number): Promise<PlayerOfDay | null> => {
  const day = new Date(timestamp).toISOString().slice(0, 10);
  const supabase = createServerSupabase("Player of the day");
  const { data: saved, error: readError } = await supabase
    .from("daily_player_features")
    .select("username,summary,reward_recipient,reward_transfer_id")
    .eq("featured_on", day)
    .maybeSingle();
  if (readError) throw readError;
  if (saved?.summary && (!saved.reward_recipient || saved.reward_transfer_id)) {
    return saved.summary as PlayerOfDay;
  }

  let username = saved?.username as string | undefined;
  if (!username) {
    const { rows } = await getArchiveClient().execute(`
      select distinct lower(p.username) username from player_ratings r
      join players p on p.id=r.username_id
      where r.games>=case r.mode ${dailyPlayerMinimumGamesSql} end
      order by username
    `);
    const { data, error } = await supabase.rpc("draw_daily_player", {
      p_day: day,
      p_usernames: rows.map((row) => String(row.username)),
    });
    if (error) throw error;
    if (!data) return null;
    username = data as string;
  }

  let result = saved?.summary as PlayerOfDay | null | undefined;
  let lichessNames: string[] = [];
  if (!result) {
    const params = new URLSearchParams({ username });
    const [accounts, ratings, summary] = await Promise.all([
      queryAliases(params),
      queryRatings(params),
      queryPlayerSummary(username),
    ]);
    const identity = accounts.filter((row) => row.username === username);
    const canonicalBanned = identity.some(
      (row) => row.banned && String(row.alias).toLowerCase() === username,
    );
    const bestRating = ratings
      .filter((row) => Number(row.games) > 0 && Number(row.rating) > 0)
      .sort((a, b) => Number(b.rating) - Number(a.rating))[0];
    const alternateNames = (excludedSources: string[]) => [
      ...new Set(
        identity
          .filter((row) => !excludedSources.includes(String(row.count_games)))
          .map((row) => String(row.alias).trim().toLowerCase())
          .filter((alias) => alias && alias !== username),
      ),
    ];
    lichessNames = [username, ...alternateNames(["p", "c"])];
    result = {
      username,
      banned: canonicalBanned || (identity.length > 0 && identity.every((row) => row.banned)),
      aliases: alternateNames(["p"]),
      rating:
        bestRating && isMode(bestRating.tc)
          ? { tc: bestRating.tc, value: Number(bestRating.rating) }
          : null,
      firstPlayedAt: summary.start_ts,
      games: summary.total_games,
    };
  }

  const { data, error } = await supabase.rpc("finish_daily_player", {
    p_day: day,
    p_summary: result,
    p_lichess_names: lichessNames,
  });
  if (error) throw error;
  return data as PlayerOfDay;
};

// Weekly aggregates are maintained by the matches pipeline, not recomputed here.
// Include the incomplete week and retain missing weeks as missing observations.
const queryWeeklyRatings = async (params: URLSearchParams) => {
  const username = boundedStringParam(params, "username", 100).toLowerCase();
  if (!username) throw new ArchiveRequestError("Weekly ratings require a username");
  const mode = enumIdParam(params, "mode", MODE_IDS);
  const result = await getArchiveClient().execute({
    sql: `select p.username,r.week,r.rating/10.0 rating,r.rd/10.0 rd,r.games,
      ${modeNameSql("r.mode")} tc from weekly_ratings r
      join players p on p.id=r.username_id
      where p.username=?${mode !== null ? " and r.mode=?" : ""} order by r.week,r.mode`,
    args: mode !== null ? [username, mode] : [username],
  });
  return normalizedRows(result.rows);
};

const queryLeaderboard = async (params: URLSearchParams) => {
  const clauses: string[] = [monthlyRankedSql("l.")];
  const args: Array<string | number> = [];
  const month = boundedStringParam(params, "month", 10);
  if (month && !/^\d{4}-(?:0[1-9]|1[0-2])-01$/.test(month)) {
    throw new ArchiveRequestError("month must be the first day of a month in YYYY-MM-01 format");
  }
  if (month) {
    clauses.push("l.month=?");
    args.push(month);
  }
  const mode = enumIdParam(params, "mode", MODE_IDS);
  if (mode !== null) {
    clauses.push("l.mode=?");
    args.push(mode);
  }
  const username = boundedStringParam(params, "username", 100).toLowerCase();
  if (username) {
    clauses.push("p.username=?");
    args.push(username);
  }
  const limit = optionalPositiveIntegerParam(params, "limit", MAX_ROW_LIMIT) || MAX_ROW_LIMIT;
  const where = clauses.length ? `where ${clauses.join(" and ")}` : "";
  const result = await getArchiveClient().execute({
    sql: `select p.username,l.month,l.rank,l.rating/10.0 rating,l.rd/10.0 rd,l.games,
      ${modeNameSql("l.mode")} tc
      from lb l join players p on p.id=l.username_id ${where} order by l.month,l.mode,l.rank limit ?`,
    args: [...args, limit],
  });
  return normalizedRows(result.rows);
};

const queryLeaderboardCounts = async () => {
  const result = await getArchiveClient().execute(`select month month_value,
    ${modeNameSql("mode")} mode,
    count(*) player_count from lb where ${monthlyRankedSql()} group by month,mode`);
  return normalizedRows(result.rows);
};

const queryYearlyLeaderboard = async (params: URLSearchParams) => {
  const clauses: string[] = ["l.rank>0"];
  const args: Array<string | number> = [];
  const yearValue = numberParam(params, "year");
  if (
    yearValue !== null &&
    (!Number.isSafeInteger(yearValue) || yearValue < 2000 || yearValue > 3000)
  ) {
    throw new ArchiveRequestError("year must be an integer from 2000 through 3000");
  }
  const year = yearValue ?? 0;
  if (!year) throw new ArchiveRequestError("yearly leaderboard requires a year");
  clauses.push("l.year=?");
  args.push(year);
  const mode = enumIdParam(params, "mode", MODE_IDS);
  if (mode !== null) {
    clauses.push("l.mode=?");
    args.push(mode);
  }
  const where = clauses.length ? `where ${clauses.join(" and ")}` : "";
  const limit = optionalPositiveIntegerParam(params, "limit", MAX_ROW_LIMIT) || MAX_ROW_LIMIT;
  const result = await getArchiveClient().execute({
    sql: `select p.username,l.year,l.rank,l.rating/10.0 rating,l.games,
      ${modeNameSql("l.mode")} tc from yearly_lb l join players p on p.id=l.username_id
      ${where} order by l.year,l.mode,l.rank limit ?`,
    args: [...args, limit],
  });
  return normalizedRows(result.rows);
};

const queryUsernames = async (params: URLSearchParams) => {
  const query = boundedStringParam(params, "query", 100).toLowerCase();
  const exact = boundedStringParam(params, "exact", 100).toLowerCase();
  if (
    (query && !USERNAME_SEARCH_PATTERN.test(query)) ||
    (exact && !USERNAME_SEARCH_PATTERN.test(exact))
  ) {
    throw new ArchiveRequestError("username search contains unsupported characters");
  }
  if (exact) {
    const result = await getArchiveClient().execute({
      sql: "select username from players where username=? limit 1",
      args: [exact],
    });
    return normalizedRows(result.rows);
  }
  if (query.length < 3) return [];
  const escapedQuery = escapeLikePattern(query);
  const result = await getArchiveClient().execute({
    sql: `select username from players where username like ? escape '\\'
      order by case when username=? then 0 when username like ? escape '\\' then 1 else 2 end,
      length(username),username limit 36`,
    args: [`%${escapedQuery}%`, query, `${escapedQuery}%`],
  });
  return normalizedRows(result.rows);
};

export type AchievementRatingPeak = {
  mode: "hyperbullet" | "bullet" | "blitz";
  rating: number;
};

export const queryAchievementRatingPeaks = async (
  username: string,
): Promise<AchievementRatingPeak[]> => {
  const normalizedUsername = username.trim().toLowerCase();
  if (!normalizedUsername) return [];
  const result = await getArchiveClient().execute({
    sql: `select ${modeNameSql("qualified.mode")} mode,max(qualified.rating) / 10.0 rating
      from (
        select m.mode,m.p1_before_rating rating from matches m
        where m.player_1_id=(select id from players where username=? limit 1)
          and m.mode in (0,1,2) and m.p1_before_rd < 600
        union all
        select m.mode,m.p1_after_rating rating from matches m
        where m.player_1_id=(select id from players where username=? limit 1)
          and m.mode in (0,1,2) and m.p1_after_rd < 600
        union all
        select m.mode,m.p2_before_rating rating from matches m
        where m.player_2_id=(select id from players where username=? limit 1)
          and m.mode in (0,1,2) and m.p2_before_rd < 600
        union all
        select m.mode,m.p2_after_rating rating from matches m
        where m.player_2_id=(select id from players where username=? limit 1)
          and m.mode in (0,1,2) and m.p2_after_rd < 600
      ) qualified
      group by qualified.mode`,
    args: [normalizedUsername, normalizedUsername, normalizedUsername, normalizedUsername],
  });
  return normalizedRows(result.rows).flatMap((row) => {
    const mode = String(row.mode);
    const rating = Number(row.rating);
    if (
      (mode !== "hyperbullet" && mode !== "bullet" && mode !== "blitz") ||
      !Number.isFinite(rating)
    ) {
      return [];
    }
    return [{ mode, rating }];
  });
};

const queryPlayerSummary = async (username: string) => {
  const schemaVersion = await getSchemaVersion();
  const normalizedSchema = schemaVersion >= 3;
  const playerIdSql = `(select coalesce(
    (select a.player_id from aliases a where a.alias=? or (a.count_games<>'p' and lower(a.alias)=?)
      order by case when a.alias=? then 0 else 1 end limit 1),
    (select p.id from players p where p.username=? limit 1)
  ))`;
  const gameCountSql = normalizedSchema
    ? "count(g.game_id)"
    : "sum(case when trim(coalesce(m.games, ''), '|') = '' then 0 else length(trim(m.games, '|')) - length(replace(trim(m.games, '|'), '|', '')) + 1 end)";
  const result = await getArchiveClient().execute({
    sql: `select min(m.start_ts) start_ts,coalesce(${gameCountSql},0) total_games
      from matches m${normalizedSchema ? " join games g on g.match_id=m.id" : ""}
      where m.player_1_id=${playerIdSql} or m.player_2_id=${playerIdSql}`,
    args: [username, username, username, username, username, username, username, username],
  });
  const row = result.rows[0];
  return {
    start_ts: row?.start_ts === null || row?.start_ts === undefined ? null : Number(row.start_ts),
    total_games: Number(row?.total_games) || 0,
  };
};

export const queryArchiveResource = async (
  params: URLSearchParams,
  timestamp = Date.now(),
): Promise<unknown> => {
  const resource = boundedStringParam(params, "resource", 50);
  validateResourceParameters(params, resource);
  if (resource === "game") return queryGame(params);
  if (resource === "matches") return queryMatches(params);
  if (resource === "player_summary") {
    const username = boundedStringParam(params, "username", 100).toLowerCase();
    if (!USERNAME_SEARCH_PATTERN.test(username)) {
      throw new ArchiveRequestError("Valid username is required");
    }
    return queryPlayerSummary(username);
  }
  if (resource === "player_game_counts") {
    const username = boundedStringParam(params, "username", 100).toLowerCase();
    if (!username) throw new ArchiveRequestError("Username is required");
    const schemaVersion = await getSchemaVersion();
    const normalizedSchema = schemaVersion >= 3;
    const result = await getArchiveClient().execute({
      sql: `select ${modeNameSql("m.mode")} mode,
        ${normalizedSchema ? "count(g.game_id)" : "sum(case when trim(coalesce(m.games, ''), '|') = '' then 0 else length(trim(m.games, '|')) - length(replace(trim(m.games, '|'), '|', '')) + 1 end)"} games
        from matches m${normalizedSchema ? " join games g on g.match_id=m.id" : ""}
        where (m.player_1_id = (select id from players where username = ?)
          or m.player_2_id = (select id from players where username = ?))
          and m.mode in (0, 1, 2, 4, 5, 6)
        group by m.mode`,
      args: [username, username],
    });
    return normalizedRows(result.rows);
  }

  if (resource === "latest_match") {
    const result = await getArchiveClient().execute(
      "select max(start_ts) as start_ts from matches",
    );
    const timestamp = result.rows[0]?.start_ts;
    return { start_ts: timestamp === null || timestamp === undefined ? null : Number(timestamp) };
  }
  if (resource === "aliases") return queryAliases(params);
  if (resource === "weekly_ratings") return queryWeeklyRatings(params);
  if (resource === "ratings") return queryRatings(params);
  if (resource === "player_directory") return queryPlayerDirectory(params);
  if (resource === "player_of_day") return queryPlayerOfDay(timestamp);
  if (resource === "leaderboard") return queryLeaderboard(params);
  if (resource === "yearly_leaderboard") return queryYearlyLeaderboard(params);
  if (resource === "leaderboard_counts") return queryLeaderboardCounts();
  if (resource === "usernames") return queryUsernames(params);
  if (resource === "health") {
    return { ok: true, schemaVersion: String(await getSchemaVersion()) };
  }
  throw new ArchiveRequestError("Unknown archive resource");
};
