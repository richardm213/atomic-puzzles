import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { atomicChessLeagueSeasons } from "../../../src/lib/matches/atomicChessLeague.ts";
import { site } from "../../atomic-puzzles.js";

const compact = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const abbreviation = (name) =>
  name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && word !== "the")
    .map((word) => word[0])
    .join("");
let catalogRequest;
let catalogExpiresAt = 0;

function loadCatalog() {
  if (catalogRequest && Date.now() < catalogExpiresAt) return catalogRequest;
  catalogExpiresAt = Date.now() + 300_000;
  catalogRequest = (async () => {
    let url = process.env.VITE_SUPABASE_URL;
    let key = process.env.VITE_SUPABASE_ANON_KEY;
    if (!url || !key) {
      const env = parseEnv(readFileSync(new URL("../../../.env.local", import.meta.url), "utf8"));
      url ||= env.VITE_SUPABASE_URL;
      key ||= env.VITE_SUPABASE_ANON_KEY;
    }
    const endpoint = new URL("/rest/v1/tournament_catalog", url);
    endpoint.searchParams.set("select", "id,series_key,series_name,title,year,match_mode");
    endpoint.searchParams.set("status", "eq.available");
    const response = await fetch(endpoint, {
      headers: { apikey: key },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok)
      throw new Error(`Tournament catalog lookup returned HTTP ${response.status}.`);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Invalid tournament catalog.");
    return rows;
  })().catch((error) => {
    catalogRequest = undefined;
    throw error;
  });
  return catalogRequest;
}

export async function findEloTournaments(name, year, load = loadCatalog) {
  const key = compact(name);
  const rows = (await load()).filter((row) => !year || row.year === year);
  const exact = rows.filter((row) => compact(row.id) === key);
  if (exact.length) return exact;

  const matching = rows.filter(
    ({ series_key, series_name, title }) =>
      [
        compact(series_key),
        compact(series_name),
        abbreviation(series_name),
        compact(title),
      ].includes(key) ||
      (series_key === "wolfarena" && ["wr", "wra", "wrarena"].includes(key)),
  );
  if (!matching.length) return [];
  const latest = Math.max(...matching.map((event) => event.year));
  return matching.filter((event) => event.year === latest);
}

async function linkedMatches(event, fetcher) {
  const season = atomicChessLeagueSeasons.find((entry) => event.id === `acl-s${entry.number}`);
  if (season) {
    return season.divisions.flatMap((division) =>
      division.rounds.flatMap((round) =>
        round.matchups.flatMap((matchup) =>
          matchup.boards.map((board) => ({
            id: board.matchId,
            players: [board.player1, board.player2],
          })),
        ),
      ),
    );
  }

  const params = new URLSearchParams({ resource: "tournament-bracket", tournamentId: event.id });
  const result = await fetcher(`${site}/api/public-data?${params}`, {
    signal: AbortSignal.timeout(6_000),
  });
  if (!result.ok) throw new Error(`Tournament bracket lookup returned HTTP ${result.status}.`);
  const { rows } = await result.json();
  if (!Array.isArray(rows)) throw new Error("Invalid tournament bracket.");
  return rows.map((row) => ({ id: row.match_id, players: [row.p1, row.p2] }));
}

export async function tournamentMatches(events, player, fetcher = fetch) {
  const rows = (await Promise.all(events.map((event) => linkedMatches(event, fetcher)))).flat();
  const linked = rows.filter(({ id }) => typeof id === "string" && id.length > 0);
  if (!player) return linked.map(({ id }) => id);

  const names = new Set([player.canonical, player.requested, ...player.aliases]);
  const expected = linked.filter(({ players }) =>
    players.some((name) => names.has(name?.toLowerCase())),
  );
  return (expected.length ? expected : linked).map(({ id }) => id);
}
