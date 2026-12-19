import { startTransition, useCallback, useEffect, useRef, useState } from "react";

import type {
  OpeningDatabaseGame,
  OpeningDatabaseMove,
} from "../components/OpeningDatabaseDisplay/OpeningDatabaseDisplay";
import type { BoardRules } from "../lib/chess/pgn";
import { getErrorMessage } from "../utils/errors";
import { toOpeningDatabaseGame, toOpeningDatabaseMove } from "../utils/openingDatabaseDisplay";
import type { ExplorerApiResponse, ExplorerRequestNavigation } from "../utils/openingExplorer";

type OpeningExplorerStatus = "idle" | "loading" | "ready" | "error";

export type OpeningExplorerRequest = {
  response: ExplorerApiResponse;
};

type OpeningExplorerState = {
  moves: OpeningDatabaseMove[];
  recentGames: OpeningDatabaseGame[];
  response: ExplorerApiResponse | null;
  status: OpeningExplorerStatus;
  error: string;
};

type UseOpeningExplorerOptions = {
  enabled?: boolean;
  rules?: BoardRules;
  fen: string;
  playerColor: "white" | "black";
  showPerformance: boolean;
  request: (
    signal: AbortSignal,
    navigation: ExplorerRequestNavigation,
  ) => Promise<OpeningExplorerRequest> | null;
  // Must include the position and every request filter, not just the FEN.
  cacheKey?: string | undefined;
  debounceMs?: number;
  timeoutMs?: number;
  timeoutMessage?: string;
  errorMessage?: string;
};

const CACHE_TTL_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 128;

const emptyState = (status: OpeningExplorerStatus): OpeningExplorerState => ({
  moves: [],
  recentGames: [],
  response: null,
  status,
  error: "",
});

export const useOpeningExplorer = ({
  enabled = true,
  rules = "atomic",
  fen,
  playerColor,
  showPerformance,
  request,
  cacheKey,
  debounceMs = 0,
  timeoutMs = 15_000,
  timeoutMessage = "Opening explorer took too long to respond.",
  errorMessage = "Opening explorer failed",
}: UseOpeningExplorerOptions): OpeningExplorerState => {
  const cacheRef = useRef(new Map<string, { result: OpeningExplorerRequest; expiresAt: number }>());
  const lastChangeAtRef = useRef<number | null>(null);
  const navigationRef = useRef<ExplorerRequestNavigation | null>(null);
  const requestKey = JSON.stringify([cacheKey ?? fen, fen, playerColor, showPerformance, rules]);
  const [stored, setStored] = useState(() => ({ key: requestKey, value: emptyState("idle") }));
  const setState = useCallback(
    (value: OpeningExplorerState) => setStored({ key: requestKey, value }),
    [requestKey],
  );

  useEffect(() => {
    if (!enabled) {
      lastChangeAtRef.current = null;
      setState(emptyState("idle"));
      return;
    }

    const controller = new AbortController();
    let timeout: number | undefined;
    let scheduled: number | undefined;
    const now = Date.now();
    const rapidNavigation =
      lastChangeAtRef.current !== null && now - lastChangeAtRef.current < debounceMs;
    lastChangeAtRef.current = now;

    const showResult = ({ response }: OpeningExplorerRequest) => {
      startTransition(() => {
        setState({
          moves: response.moves.map((move) =>
            toOpeningDatabaseMove(move, fen, { showPerformance, playerColor, rules }),
          ),
          recentGames: response.recentGames.map((game) => toOpeningDatabaseGame(game, fen)),
          response,
          status: "ready",
          error: "",
        });
      });
    };

    const cached = cacheKey ? cacheRef.current.get(cacheKey) : undefined;
    if (cached && cached.expiresAt > now) {
      // Refresh insertion order for bounded LRU eviction, not the expiry time.
      cacheRef.current.delete(cacheKey!);
      cacheRef.current.set(cacheKey!, cached);
      showResult(cached.result);
      return;
    }
    if (cacheKey) cacheRef.current.delete(cacheKey);
    setState(emptyState("loading"));

    const run = async () => {
      try {
        navigationRef.current ??= { session: crypto.randomUUID(), sequence: 0 };
        navigationRef.current.sequence += 1;
        const pendingRequest = request(controller.signal, { ...navigationRef.current });
        if (!pendingRequest) {
          setState(emptyState("ready"));
          return;
        }
        // The timeout starts when fetching, not during the navigation debounce.
        timeout = window.setTimeout(() => {
          controller.abort();
          setState({ ...emptyState("error"), error: timeoutMessage });
        }, timeoutMs);
        const result = await pendingRequest;
        // Also guard callbacks that ignore AbortSignal or resolve during cleanup.
        if (controller.signal.aborted) return;
        if (cacheKey) {
          cacheRef.current.set(cacheKey, { result, expiresAt: Date.now() + CACHE_TTL_MS });
          if (cacheRef.current.size > MAX_CACHE_ENTRIES) {
            const oldest = cacheRef.current.keys().next().value;
            if (oldest !== undefined) cacheRef.current.delete(oldest);
          }
        }
        showResult(result);
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        setState({
          ...emptyState("error"),
          error: getErrorMessage(error, errorMessage),
        });
      } finally {
        window.clearTimeout(timeout);
      }
    };

    // Leading + trailing debounce: isolated moves fetch immediately; a burst
    // fetches only its final position after a short pause. Never delay the board.
    if (rapidNavigation) scheduled = window.setTimeout(() => void run(), debounceMs);
    else void run();

    return () => {
      window.clearTimeout(scheduled);
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [
    cacheKey,
    debounceMs,
    enabled,
    errorMessage,
    fen,
    playerColor,
    request,
    showPerformance,
    rules,
    timeoutMessage,
    timeoutMs,
    setState,
  ]);

  // Consumers may schedule moves in their effects before our fetch effect clears the old result.
  // Never expose a ready result for a different position or set of filters during that render.
  return !enabled
    ? emptyState("idle")
    : stored.key === requestKey
      ? stored.value
      : emptyState("loading");
};
