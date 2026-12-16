import "./GamePage.css";

import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate, useParams } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo } from "react";

import { archivedGameInitialFen } from "../../../shared/domain/chess/initialFen";
import { RouteLoadingFallback } from "../../components/RouteLoadingFallback/RouteLoadingFallback";
import { gameDetailQueryOptions } from "../../lib/games/queries";
import {
  buildExternalGameUrl,
  decodeRouteParam,
  inferExternalGameSource,
  isChessComSource,
  isPyChessSource,
} from "../../lib/matches/routes";
import { getErrorMessage } from "../../utils/errors";
import { AnalysisPage } from "../Analysis/Analysis";

declare module "@tanstack/history" {
  interface HistoryState {
    autoplayGameId?: string;
  }
}

export const GamePage = () => {
  const { gameId: gameIdParam } = useParams({ strict: false });
  const decodedGameId = decodeRouteParam(gameIdParam);
  const gameId = decodedGameId.replace(/^(?:chesscom|pychess):/i, "").trim();
  const navigate = useNavigate();
  const autoplayGameId = useLocation({ select: (location) => location.state.autoplayGameId });
  const autoplayNext = useCallback(
    (nextGameId: string) => {
      void navigate({
        to: "/game/$gameId",
        params: { gameId: nextGameId },
        state: { autoplayGameId: nextGameId },
      });
    },
    [navigate],
  );
  const hasValidGameId = Boolean(gameId);
  const gameQuery = useQuery({ ...gameDetailQueryOptions(gameId), enabled: hasValidGameId });
  const game = gameQuery.data;
  const initialFen = useMemo(() => (game ? archivedGameInitialFen(game) : null), [game]);
  const autoplayOnStart = Boolean(game && autoplayGameId === game.game_id);
  useEffect(() => {
    if (autoplayOnStart && window.history.state?.autoplayGameId === autoplayGameId) {
      // Consume the handoff so reloading or returning to this game opens it paused.
      const state = { ...window.history.state };
      delete state.autoplayGameId;
      window.history.replaceState(state, "");
    }
  }, [autoplayGameId, autoplayOnStart]);
  if (hasValidGameId && gameQuery.isPending) return <RouteLoadingFallback />;

  if (!game || !initialFen || !game.moves?.length) {
    const externalSource =
      game?.source ??
      (isPyChessSource(decodedGameId) ? "pychess" : inferExternalGameSource(decodedGameId));
    const externalUrl = buildExternalGameUrl(gameId, { source: externalSource });
    const externalLabel = isChessComSource(externalSource)
      ? "View on Chess.com"
      : isPyChessSource(externalSource)
        ? "View on PyChess"
        : "View on Lichess";
    const message = !hasValidGameId
      ? "This game link is missing a valid game id."
      : gameQuery.error
        ? getErrorMessage(gameQuery.error, "Unable to load this game.")
        : "Move-by-move analysis is not available for this archived game.";
    return (
      <div className="rankingsPage">
        <div className="panel gameUnavailablePanel">
          <h1>Game unavailable</h1>
          <p>{message}</p>
          {externalUrl ? (
            <a href={externalUrl} target="_blank" rel="noreferrer">
              {externalLabel}
            </a>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <AnalysisPage
      key={game.game_id}
      game={game}
      initialFen={initialFen}
      initialMoves={game.moves}
      autoplayOnStart={autoplayOnStart}
      onAutoplayNext={autoplayNext}
    />
  );
};
