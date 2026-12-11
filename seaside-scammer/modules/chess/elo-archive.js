import { randomInt } from "node:crypto";
import { archiveQuery, archiveResource } from "../../atomic-puzzles.js";
import { openingGameBatches, openingMatches } from "./elo-openings.js";
import { tournamentMatches } from "./elo-tournaments.js";

const quizModes = [
  "ultrabullet",
  "hyperbullet",
  "bullet",
  "blitz",
  "rapid",
  "wolfrandom",
  "atomic960",
];
const indexedOpeningModes = ["blitz", "bullet", "hyperbullet"];
const lichessSources = "lobby,arena,friend,swiss";
const shorthand = new Map([["maxwellssilvrhammer", ["maxwell"]]]);

export const archiveNicknames = (username) => shorthand.get(username) ?? [];

export function nicknameAccount(nickname) {
  return [...shorthand].find(([, names]) => names.includes(nickname))?.[0];
}

export function parseEloClock(value) {
  const parts = /^(\d+(?:\.\d+)?|\d+:[0-5]\d)\+(\d+(?:\.\d+)?)$/.exec(value ?? "");
  if (!parts) return null;
  const [minutes, seconds = "0"] = parts[1].split(":");
  return { minutes: Number(minutes) + Number(seconds) / 60, increment: Number(parts[2]) };
}

function preferredModeForClock(clock) {
  const { minutes, increment } = parseEloClock(clock);
  const seconds = minutes * 60 + increment * 40;
  if (seconds < 30) return "ultrabullet";
  if (seconds < 60) return "hyperbullet";
  if (seconds < 180) return "bullet";
  if (seconds < 480) return "blitz";
  return "rapid";
}

export function hasArchivedTiming(game) {
  return game.clocks?.length === game.moves.length || game.move_ts?.length === game.moves.length;
}

export function isGuessableGame(game, allowMissingTiming = false) {
  return (
    game?.ratings_are_per_game === true &&
    Number.isFinite(game.p1_before_rating) &&
    game.p1_before_rating > 0 &&
    Number.isFinite(game.p2_before_rating) &&
    game.p2_before_rating > 0 &&
    typeof game.player_1 === "string" &&
    typeof game.player_2 === "string" &&
    parseEloClock(game.time_control) !== null &&
    Array.isArray(game.moves) &&
    game.moves.length >= 16 &&
    game.moves.length <= 120 &&
    (allowMissingTiming || hasArchivedTiming(game))
  );
}

function drawRandom(items, count) {
  const pool = [...items];
  return Array.from(
    { length: Math.min(count, pool.length) },
    () => pool.splice(randomInt(pool.length), 1)[0],
  );
}

async function loadGameCandidates(ids, eligible, load) {
  const games = await Promise.allSettled(ids.map((gameId) => load({ resource: "game", gameId })));
  const available = games.flatMap((result) =>
    result.status === "fulfilled" && eligible(result.value) ? [result.value] : [],
  );
  if (games.length && games.every((result) => result.status === "rejected")) throw games[0].reason;
  return available;
}

const archiveCounts = new Map();

function archiveYearBounds(year, now) {
  const currentYear = new Date(now).getUTCFullYear();
  const starts = year
    ? [year]
    : [
        2010,
        ...Array.from({ length: Math.max(0, currentYear - 2017 + 1) }, (_, index) => 2017 + index),
      ];
  return starts.map((start, index) => ({
    startTs: Date.UTC(start, 0, 1),
    endTs: Date.UTC(starts[index + 1] ?? start + 1, 0, 1) - 1,
  }));
}

async function archiveCount(load, params) {
  const key = JSON.stringify(params);
  const cached = archiveCounts.get(key);
  if (load === archiveResource && cached?.expiresAt > Date.now()) return cached.count;
  const { total } = await load(
    { ...params, pageSize: "1", includeTotal: "true" },
    { timeout: 15_000 },
  );
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("Invalid Turso match count.");
  if (load === archiveResource) {
    if (archiveCounts.size >= 256) archiveCounts.delete(archiveCounts.keys().next().value);
    archiveCounts.set(key, { count: total, expiresAt: Date.now() + 60 * 60_000 });
  }
  return total;
}

async function randomMatchPages(scope, year, load, now, count) {
  const bounds = archiveYearBounds(year, now);
  const buckets = [];
  for (let index = 0; index < bounds.length; index += 3) {
    const batch = await Promise.all(
      bounds.slice(index, index + 3).map(async (range) => {
        const params = { ...scope, ...range };
        return { params, count: await archiveCount(load, params) };
      }),
    );
    buckets.push(...batch);
  }
  const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
  if (!total) return [];

  const pages = new Map();
  // Draw across all matches. Year boundaries keep deep offsets cheap and their counts give each match the same chance.
  for (let attempt = 0; attempt < count * 3 && pages.size < count; attempt++) {
    let offset = randomInt(total);
    for (const bucket of buckets) {
      if (offset >= bucket.count) {
        offset -= bucket.count;
        continue;
      }
      const pageSize = Math.max(32, Math.ceil(bucket.count / 100_000));
      const page = Math.floor(offset / pageSize) + 1;
      const key = `${bucket.params.startTs}:${page}`;
      pages.set(key, {
        ...bucket.params,
        page: String(page),
        pageSize: String(pageSize),
        includeTotal: "false",
      });
      break;
    }
  }
  const results = await Promise.all(
    [...pages.values()].map((params) => load(params, { timeout: 15_000 })),
  );
  if (results.some(({ rows }) => !Array.isArray(rows)))
    throw new Error("Invalid Turso match list.");
  return results.map(({ rows }) => rows);
}

export async function sampleEloGames(
  { previousId, recentGameIds = [], mode, timeControl, player, year, opening, tournaments } = {},
  load = archiveResource,
  now = Date.now(),
) {
  const startTs = year ? Date.UTC(year, 0, 1) : undefined;
  const latest = year ? Math.min(Date.UTC(year + 1, 0, 1) - 1, now) : now;
  if (startTs !== undefined && latest < startTs) return [];
  const eligible = (game) => {
    if (!isGuessableGame(game, Boolean(tournaments))) return false;
    if ((mode && game.mode !== mode) || (timeControl && game.time_control !== timeControl))
      return false;
    if (
      player &&
      ![game.player_1, game.player_2].some((name) => name.toLowerCase() === player.canonical)
    )
      return false;
    const playedAt = archivePlayedAt(game);
    if (year && (!playedAt || playedAt < startTs || playedAt > latest)) return false;
    return !opening || openingMatches(game, opening);
  };
  const excluded = new Set([previousId, ...recentGameIds]);
  const sample = (ids, count, pattern) => {
    const eligibleIds = [...new Set(ids)].filter((id) => id !== previousId && pattern.test(id));
    const fresh = eligibleIds.filter((id) => !excluded.has(id));
    return drawRandom(fresh.length ? fresh : eligibleIds, count);
  };
  const matchGameIds = (rows) =>
    rows.flatMap((row) => (row.games ?? []).map((entry) => entry.split(",")[0]));

  if (tournaments) {
    const linked = drawRandom([...new Set(await tournamentMatches(tournaments, player))], 24);
    for (let index = 0; index < linked.length; index += 6) {
      const matches = await Promise.allSettled(
        linked.slice(index, index + 6).map((matchId) =>
          load({
            resource: "matches",
            matchId,
            ...(mode ? { mode } : {}),
            pageSize: "5",
            includeTotal: "false",
          }),
        ),
      );
      const ids = matches.flatMap((result) =>
        result.status === "fulfilled" ? matchGameIds(result.value.rows ?? []) : [],
      );
      const games = await loadGameCandidates(
        sample(ids, opening ? 20 : 12, /^(?:chesscom:)?[a-z0-9]{6,14}$/i),
        eligible,
        load,
      );
      if (games.length) return games;
    }
    return [];
  }

  const preferredMode = mode ?? (timeControl ? preferredModeForClock(timeControl) : null);
  const modes = preferredMode
    ? [preferredMode]
    : drawRandom(opening ? indexedOpeningModes : quizModes, 4);
  for (const selectedMode of modes) {
    const pychess = selectedMode === "atomic960";
    const scope = {
      resource: "matches",
      mode: selectedMode,
      ...(timeControl ? { timeControl } : {}),
      ...(player ? { username: player.canonical } : {}),
      sources: pychess ? "pychess" : lichessSources,
    };
    let pages;
    try {
      pages = await randomMatchPages(scope, year, load, now, opening ? 4 : 3);
    } catch (error) {
      if (preferredMode || selectedMode === modes.at(-1)) throw error;
      continue;
    }
    const pattern = pychess ? /^[a-z0-9]{6,12}$/i : /^[a-z0-9]{8}$/i;
    const rows = pages.flat();
    const sampledGames = await loadGameCandidates(
      sample(matchGameIds(rows), opening ? 24 : 14, pattern),
      eligible,
      load,
    );
    if (sampledGames.length) return sampledGames;
    if (opening && indexedOpeningModes.includes(selectedMode) && rows.length) {
      // The opening explorer exposes a short list per query. Sample months from
      // the archive draw instead of asking for its default most-recent list.
      const months = drawRandom(rows, rows.length).flatMap(({ start_ts }) =>
        Number.isFinite(start_ts) ? [new Date(start_ts).toISOString().slice(0, 7)] : [],
      );
      const windows = [...new Set(months)].slice(0, 6).map((month) => ({
        startDate: month,
        endDate: month,
      }));
      const matches = [];
      for await (const ids of openingGameBatches(
        { opening, mode: selectedMode, year, player, windows },
        fetch,
        now,
      ))
        matches.push(...ids);
      const games = await loadGameCandidates(sample(matches, 22, pattern), eligible, load);
      if (games.length) return games;
    }
  }
  return [];
}

export function archivePlayers(game) {
  const ordered = [
    {
      name: game.player_1,
      elo: Math.round(game.p1_before_rating),
      provisional: game.p1_before_rd >= 100,
    },
    {
      name: game.player_2,
      elo: Math.round(game.p2_before_rating),
      provisional: game.p2_before_rd >= 100,
    },
  ];
  if ((game.result & 1) === 1) ordered.reverse();
  return ordered;
}

export function formatArchiveRating({ elo, provisional }) {
  return `${elo}${provisional ? "?" : ""}`;
}

export function archiveGameUrl(game) {
  if (game.source === "chesscom") {
    const id = String(game.game_id).replace(/^chesscom:/i, "");
    return `https://www.chess.com/variants/atomic/game/${encodeURIComponent(id)}`;
  }
  const site = game.source === "pychess" ? "https://www.pychess.org" : "https://lichess.org";
  return `${site}/${encodeURIComponent(game.game_id)}`;
}

export function archivePlayedAt(game) {
  return (
    [game?.move_ts?.[0], game?.start_ts].find((time) => Number.isFinite(time) && time > 0) ?? null
  );
}

export function gameDateLabel(playedAt) {
  return playedAt ? ` · <t:${Math.floor(playedAt / 1_000)}:D>` : "";
}

export async function loadArchiveGame(gameId) {
  if (!/^(?:chesscom:)?[a-z0-9]{6,14}$/i.test(gameId ?? "")) return null;
  return archiveResource({ resource: "game", gameId });
}

export async function getEloAnswer(game, load = archiveQuery, discordNames = () => []) {
  const ordered = archivePlayers(game);
  const [white, black] = await Promise.all(
    ordered.map(async (player) => {
      const { name } = player;
      const rows = await load({ resource: "aliases", username: name });
      const canonical = (rows[0]?.username ?? name).toLowerCase();
      const nicknames = await discordNames(canonical);
      const aliases = new Set([
        name.toLowerCase(),
        canonical,
        ...archiveNicknames(canonical),
        ...nicknames.map((nickname) => nickname.toLowerCase()),
        ...rows.map(({ alias }) => alias?.toLowerCase()).filter(Boolean),
      ]);
      return { ...player, aliases: [...aliases] };
    }),
  );
  return {
    white,
    black,
    gameId: game.game_id,
    url: archiveGameUrl(game),
    playedAt: archivePlayedAt(game),
  };
}
