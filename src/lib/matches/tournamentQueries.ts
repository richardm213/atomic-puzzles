import { queryOptions } from "@tanstack/react-query";

import { getSupabaseClient } from "../supabase/client";
import { loadSupabaseRows } from "../supabase/rows";
import {
  fetchPlayerCountryMap,
  fetchTournamentCatalog,
  fetchTournamentPlayerAppearances,
  getTournamentBracket,
  isLiveBracket,
} from "./tournaments";

export const tournamentQueryKeys = {
  all: ["tournaments"] as const,
  catalog: () => ["tournaments", "catalog"] as const,
  bracket: (tournamentId: string) => ["tournaments", "bracket", tournamentId] as const,
  champions: () => ["tournaments", "champions"] as const,
  player: (usernames: string[]) => ["tournaments", "player", ...usernames] as const,
  playerCountries: () => ["tournaments", "player-countries"] as const,
};

export const tournamentCatalogQueryOptions = () =>
  queryOptions({
    queryKey: tournamentQueryKeys.catalog(),
    queryFn: fetchTournamentCatalog,
    staleTime: 10 * 60 * 1_000,
  });

const LIVE_BRACKET_REFRESH_MS = 60_000;

export const tournamentBracketQueryOptions = (tournamentId: string) =>
  queryOptions({
    queryKey: tournamentQueryKeys.bracket(tournamentId),
    queryFn: () => getTournamentBracket(tournamentId),
    staleTime: isLiveBracket(tournamentId) ? LIVE_BRACKET_REFRESH_MS : 5 * 60 * 1_000,
    refetchInterval: isLiveBracket(tournamentId) ? LIVE_BRACKET_REFRESH_MS : false,
  });

export const tournamentPlayerQueryOptions = (usernames: string[]) =>
  queryOptions({
    queryKey: tournamentQueryKeys.player(usernames),
    queryFn: () => fetchTournamentPlayerAppearances(usernames),
    staleTime: 10 * 60 * 1_000,
  });

export const tournamentPlayerCountriesQueryOptions = () =>
  queryOptions({
    queryKey: tournamentQueryKeys.playerCountries(),
    queryFn: fetchPlayerCountryMap,
    staleTime: 10 * 60 * 1_000,
  });

export const tournamentChampionsQueryOptions = () =>
  queryOptions({
    queryKey: tournamentQueryKeys.champions(),
    queryFn: async () => {
      const rows = await loadSupabaseRows<{
        tournament_id?: string | null;
        player_name?: string | null;
      }>(
        "tournament_winners",
        getSupabaseClient().from("tournament_winners").select("tournament_id,player_name"),
      );
      return Object.fromEntries(
        rows
          .map((row) => [
            String(row?.tournament_id ?? "").trim(),
            String(row?.player_name ?? "").trim(),
          ])
          .filter(([tournamentId, champion]) => tournamentId && champion),
      );
    },
    staleTime: 10 * 60 * 1_000,
  });
