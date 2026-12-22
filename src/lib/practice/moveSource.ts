import { z } from "zod";

import {
  buildOpeningExplorerUrl,
  type ExplorerApiResponse,
  fetchExplorerApiResponse,
  mergeExplorerApiResponses,
} from "../../utils/openingExplorer";
import { apiRequest } from "../api/postApi";
import { atomicLegalMoveCount } from "../chess/pgn";
import { PRACTICE_SEARCH_LIMITS, type PracticeEngineSettings } from "./engineSettings";

export { DEFAULT_PRACTICE_MOVE_SETTINGS } from "./engineSettings";

export const PRACTICE_AUTOMOVE_MIN_THINK_MS = 240;
export const PRACTICE_ATOMIC_DB_TIMEOUT_MS = 2_000;
const fetchGeneralPracticeExplorerResponse = (fen: string, signal: AbortSignal) =>
  fetchExplorerApiResponse(buildOpeningExplorerUrl({ fen, speeds: [0, 1] }), "practice", signal);

export const fetchPracticeExplorerResponse = async ({
  fen,
  opponentSource,
  opponentUsernames,
  opponentSide,
  playerContinuation,
  minGames,
  signal,
}: {
  fen: string;
  opponentSource: "general" | "player";
  opponentUsernames: string[];
  opponentSide: "white" | "black";
  playerContinuation: "general" | "engine";
  minGames: number;
  signal: AbortSignal;
}): Promise<{ response: ExplorerApiResponse }> => {
  if (opponentSource === "general") {
    return {
      response: await fetchGeneralPracticeExplorerResponse(fen, signal),
    };
  }

  const playerResponse = await Promise.all(
    opponentUsernames.map((opponentUsername) =>
      fetchExplorerApiResponse(
        buildOpeningExplorerUrl({
          fen,
          speeds: [0, 1],
          username: opponentUsername,
          color: opponentSide,
          minRating: 1700,
        }),
        "practice",
        signal,
      ),
    ),
  ).then(mergeExplorerApiResponses);

  if (
    playerContinuation === "general" &&
    playerResponse.moves.reduce((sum, move) => sum + move.games, 0) < minGames
  ) {
    return {
      response: await fetchGeneralPracticeExplorerResponse(fen, signal),
    };
  }

  return {
    response: playerResponse,
  };
};

export const practiceEngineSearchOptions = (
  fen: string,
  settings: PracticeEngineSettings,
  enabled: boolean,
  searchMoves?: readonly string[],
) => ({
  enabled,
  atomicDbEnabled: settings.atomicDbEnabled,
  debounceMs: 0,
  // Keep the time budget focused on a few credible alternatives. Searching every
  // legal move made even high strengths rely on shallow evaluations.
  lineCount: Math.min(settings.strength >= 8 ? 5 : 64, Math.max(1, atomicLegalMoveCount(fen))),
  plyCount: 5,
  fallbackToEngine: true,
  waitForAtomicDb: true,
  atomicDbTimeoutMs: PRACTICE_ATOMIC_DB_TIMEOUT_MS,
  allAtomicDbMoves: true,
  ...(searchMoves ? { searchMoves } : {}),
  candidateLimit: settings.strength >= 8 ? 5 : 64,
  engineThinkTimeMs: settings.maxThinkTimeMs,
  minimumThinkTimeMs: settings.maxThinkTimeMs,
  engineMaxDepth: PRACTICE_SEARCH_LIMITS[settings.speed - 1]!.depth,
});

export const fetchRandomPracticePlayer = (signal?: AbortSignal) =>
  apiRequest("/api/opening-explorer?randomPlayer=1", {
    errorMessage: "Could not select a random player",
    invalidMessage: "No random player is available",
    schema: z.object({ username: z.string().trim().min(1) }),
    headers: { "X-Explorer-Intent": "visible" },
    ...(signal ? { signal } : {}),
  });
