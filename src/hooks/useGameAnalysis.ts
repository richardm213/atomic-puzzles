import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { applyGameAnalysisOpeningReview } from "../../shared/domain/gameAnalysis";
import type { ArchiveGame } from "../lib/archive/games";
import { coinQueryKeys, updateCachedCoinBalance } from "../lib/coins/coinQueries";
import { fetchGameAnalysis, requestGameAnalysis } from "../lib/gameAnalysis/gameAnalysis";
import { completedGameAnalysisPositions } from "../lib/gameAnalysis/preload";

const queryKey = (gameId: string) => ["game-analysis", gameId] as const;

export const useStoredGameAnalysis = (gameId: string) => {
  const query = useQuery({
    queryKey: queryKey(gameId),
    queryFn: () => fetchGameAnalysis(gameId),
    enabled: Boolean(gameId),
    staleTime: (state) => (state.state.data?.status === "ready" ? 5 * 60_000 : 4_000),
    refetchInterval: (state) => {
      const analysis = state.state.data;
      return analysis && (analysis.status === "queued" || analysis.status === "processing")
        ? 5_000
        : false;
    },
  });
  const analysis = query.data ?? null;
  const storedPositions = useMemo(() => completedGameAnalysisPositions(analysis), [analysis]);
  return { analysis, storedPositions, isLoading: query.isPending, loadError: query.error };
};

export const useGameAnalysis = (
  game: ArchiveGame | null | undefined,
  initialFen: string,
  username: string,
) => {
  const queryClient = useQueryClient();
  const gameId = game?.game_id ?? "";
  const stored = useStoredGameAnalysis(gameId);
  const record = stored.analysis;
  const analysis = useMemo(() => {
    if (!record?.result) return record;
    return {
      ...record,
      result: applyGameAnalysisOpeningReview(record.result, {
        wolfrandom: game?.mode === "wolfrandom",
      }),
    };
  }, [game?.mode, record]);
  const mutation = useMutation({
    mutationFn: async () => {
      if (!game?.moves) throw new Error("This game does not have a complete move list.");
      return requestGameAnalysis(game.game_id, initialFen, game.moves);
    },
    onSuccess: ({ analysis, balance }) => {
      queryClient.setQueryData(queryKey(gameId), analysis);
      if (balance !== null && username) {
        updateCachedCoinBalance(queryClient, username, balance);
        void queryClient.invalidateQueries({ queryKey: coinQueryKeys.rankings });
      }
    },
  });

  return {
    ...stored,
    analysis,
    request: mutation.mutate,
    isRequesting: mutation.isPending,
    requestError: mutation.error,
  };
};
