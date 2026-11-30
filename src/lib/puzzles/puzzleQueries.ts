import { queryOptions } from "@tanstack/react-query";

import { fetchPuzzleProgressRowsForUsername } from "../supabase/puzzleProgress";
import {
  fetchPuzzleCreatorLeaderboard,
  fetchPuzzleLeaderboard,
  fetchPuzzleRankingTrophies,
  fetchPuzzleRatingEventsForUsername,
  fetchPuzzleUserRating,
} from "../supabase/puzzleUserRatings";
import { playerNameQueryKeys, playerNicknamesQueryOptions } from "../users/playerNameQueries";
import { loadPuzzleCatalog } from "./puzzleLibrary";

export const puzzleQueryKeys = {
  catalog: ["puzzles", "catalog"] as const,
  progress: ["puzzle-progress"] as const,
  userRating: ["puzzle-user-rating"] as const,
  ratingEvents: ["puzzle-rating-events"] as const,
  nicknames: playerNameQueryKeys.nicknames,
};

export const puzzleCatalogQueryOptions = (includeOpeningIntros = false) =>
  queryOptions({
    queryKey: includeOpeningIntros
      ? [...puzzleQueryKeys.catalog, "opening-intros"]
      : puzzleQueryKeys.catalog,
    queryFn: () => loadPuzzleCatalog(includeOpeningIntros),
    staleTime: 10 * 60 * 1_000,
  });

export const puzzlePlayerNicknamesQueryOptions = playerNicknamesQueryOptions;

export const puzzleProgressForUserQueryOptions = (username: string) =>
  queryOptions({
    queryKey: [...puzzleQueryKeys.progress, "user", username] as const,
    queryFn: () => fetchPuzzleProgressRowsForUsername(username),
  });

export const puzzleUserRatingQueryOptions = (username: string) =>
  queryOptions({
    queryKey: [...puzzleQueryKeys.userRating, username] as const,
    queryFn: () => fetchPuzzleUserRating(username),
    staleTime: 30_000,
  });

export const puzzleLeaderboardQueryOptions = (period: "monthly" | "all", month: string) =>
  queryOptions({
    queryKey: ["puzzle-rankings", period, period === "monthly" ? month : "all"] as const,
    queryFn: () => fetchPuzzleLeaderboard(period, month),
    staleTime: 30_000,
  });

export const puzzleCreatorLeaderboardQueryOptions = (period: "monthly" | "all", month: string) =>
  queryOptions({
    queryKey: ["puzzle-creator-rankings", period, period === "monthly" ? month : "all"] as const,
    queryFn: () => fetchPuzzleCreatorLeaderboard(period, month),
    staleTime: 30_000,
  });

export const puzzleRankingTrophiesQueryOptions = () =>
  queryOptions({
    queryKey: ["puzzle-ranking-trophies"] as const,
    queryFn: fetchPuzzleRankingTrophies,
    staleTime: 10 * 60 * 1_000,
  });

export const puzzleRatingEventsQueryOptions = (username: string) =>
  queryOptions({
    queryKey: [...puzzleQueryKeys.ratingEvents, username] as const,
    queryFn: () => fetchPuzzleRatingEventsForUsername(username),
    staleTime: 30_000,
  });
