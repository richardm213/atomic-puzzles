import {
  faArrowLeft,
  faArrowRight,
  faCheck,
  faPause,
  faPlay,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";

import { BoardClock } from "../../components/BoardClock/BoardClock";
import { MaterialDifferencePieces } from "../../components/MaterialDifferencePieces/MaterialDifferencePieces";
import { lichessIcons } from "../../components/PlayerHoverCard/lichessIcons";
import { PlayerLink } from "../../components/PlayerLink/PlayerLink";
import { modeLabels } from "../../constants/matches";
import { useKeyboardShortcutSettings } from "../../context/AppSettings";
import { useBoardActionShortcuts } from "../../hooks/useBoardActionShortcuts";
import { useBoardItemShortcuts } from "../../hooks/useBoardItemShortcuts";
import { gameClockAtPly } from "../../lib/archive/gameClock";
import type { ArchiveGame } from "../../lib/archive/games";
import { decodeGameResult } from "../../lib/archive/games";
import { materialCountFromFen } from "../../lib/chess/materialCount";
import { gameTerminationLabel } from "../../lib/games/termination";
import { keyboardShortcutAria, keyboardShortcutHint } from "../../lib/keyboardShortcuts";
import { loadRawMatchById } from "../../lib/matches/data";
import { buildExternalGameUrl } from "../../lib/matches/routes";
import { tournamentGameScore } from "../../lib/matches/tournamentGameScore";
import { getTournamentRouteId } from "../../lib/matches/tournaments";
import { formatLocalDateTime, formatScore } from "../../utils/formatters";
import { GameReplayClock } from "./GameReplayClock";
import type { GameReplayTurn, useGameAutoplay } from "./useGameAutoplay";
import { useGameTournament } from "./useGameTournament";

const ratingForPlayer = (game: ArchiveGame, username: string) =>
  username === game.player_1
    ? { before: game.p1_before_rating, after: game.p1_after_rating, beforeRd: game.p1_before_rd }
    : { before: game.p2_before_rating, after: game.p2_after_rating, beforeRd: game.p2_before_rd };

const formatRating = (rating: number): string => String(Math.round(rating));

const formatRatingChange = (change: number): string => (change > 0 ? `+${change}` : String(change));

const gameModeIcons = {
  hyperbullet: lichessIcons.ultraBullet,
  ultrabullet: lichessIcons.ultraBullet,
  bullet: lichessIcons.bullet,
  blitz: lichessIcons.blitz,
  rapid: lichessIcons.rapid,
  wolfrandom: lichessIcons.blitz,
  atomic960: lichessIcons.chess960,
} as const;

const PlayerRating = ({
  game,
  username,
  showResult,
}: {
  game: ArchiveGame;
  username: string;
  showResult: boolean;
}) => {
  if (game.ratings_are_per_game !== true) return null;
  const { before, after, beforeRd } = ratingForPlayer(game, username);
  const change = before !== null && after !== null ? after - before : null;
  const roundedChange = change === null ? null : Math.round(change);
  const formattedChange = roundedChange === null ? null : formatRatingChange(roundedChange);

  if (before === null) return null;

  return (
    <span className="gameAnalysisRating">
      <span>{`${formatRating(before)}${(beforeRd ?? 0) >= 100 ? "?" : ""}`}</span>
      {showResult && roundedChange !== null && formattedChange !== null ? (
        <span
          className={`gameAnalysisRatingChange ${roundedChange > 0 ? "positive" : roundedChange < 0 ? "negative" : "neutral"}`}
          aria-label={`Rating change ${formattedChange}`}
        >
          {formattedChange}
        </span>
      ) : null}
    </span>
  );
};

type GameColor = "white" | "black";

export const GameAnalysisHeader = ({
  game,
  showResult = true,
  replay,
}: {
  game: ArchiveGame;
  showResult?: boolean;
  replay?:
    | {
        orientation: GameColor;
        fen: string;
        ply: number;
        sideToMove: GameColor | undefined;
        turn: GameReplayTurn | null;
      }
    | undefined;
}) => {
  const { white, black } = decodeGameResult(game);
  const { tournamentLocation, match } = useGameTournament(game);
  const matchScore =
    match && match.games.length > 2
      ? tournamentGameScore(
          match,
          game.game_id,
          tournamentLocation?.match,
          tournamentLocation?.tournament.seriesKey === "awc" ? 10 : undefined,
        )
      : null;

  const scores = showResult ? matchScore?.scores : matchScore?.scoresBefore;
  const material = replay ? materialCountFromFen(replay.fen) : null;
  const replayClock = (color: GameColor) => {
    if (!replay) return null;
    const clock = gameClockAtPly(game, replay.ply, color, replay.sideToMove);
    const active = clock.active && !showResult;
    return (
      <div className="gameReplayPlayerStatus">
        <BoardClock
          color={color}
          active={active}
          ariaLabel={
            showResult ? `${color === "white" ? white : black} final clock` : clock.ariaLabel
          }
          value={
            active && replay.turn && clock.remainingMs !== null ? (
              <GameReplayClock remainingMs={clock.remainingMs} turn={replay.turn} />
            ) : (
              clock.value
            )
          }
        />
      </div>
    );
  };
  const player = (username: string, color: GameColor) => {
    const score = scores?.get(username.toLowerCase());
    const clinched = showResult && matchScore?.clinchedBy === username.toLowerCase();
    const pieces = color === "white" ? material?.whitePieces : material?.blackPieces;
    const advantage = material?.advantage === color ? material.difference : 0;
    return (
      <div
        className={`gameAnalysisPlayer${matchScore ? " gameAnalysisPlayer--withScore" : ""}${clinched ? " gameAnalysisPlayer--clinched" : ""}`}
      >
        <span className={`playerColorMarker ${color}`} aria-label={`${color} pieces`} />
        <div className="gameAnalysisPlayerIdentity">
          <PlayerLink username={username} className="gameAnalysisPlayerName">
            {username}
          </PlayerLink>
          {pieces?.length ? (
            <span className="gameReplayMaterial">
              <MaterialDifferencePieces pieces={pieces} side={color} compact />
              {advantage > 0 ? <span>+{advantage}</span> : null}
            </span>
          ) : null}
        </div>
        <PlayerRating game={game} username={username} showResult={showResult} />
        {score !== undefined ? (
          <span
            className="gameAnalysisMatchScore"
            aria-label={`${username}: ${formatScore(score)} match points`}
            title={`Match score ${showResult ? "after" : "before"} game ${matchScore!.gameNumber}`}
          >
            {clinched ? (
              <span
                role="img"
                aria-label="Match clinched"
                title={`${username} clinched the match in this game`}
              >
                <FontAwesomeIcon icon={faCheck} aria-hidden="true" />
              </span>
            ) : null}
            {formatScore(score)}
          </span>
        ) : null}
      </div>
    );
  };

  return (
    <header className="gameAnalysisHeader">
      <div className="gameAnalysisMetaRow">
        <a
          className="gameAnalysisModeIcon"
          href={buildExternalGameUrl(game.game_id, { source: game.source })}
          target="_blank"
          rel="noreferrer"
          aria-label={`View original ${modeLabels[game.mode]} game`}
          title="View original game"
        >
          {gameModeIcons[game.mode]}
        </a>
        <div className="gameAnalysisMeta">
          <div className="gameAnalysisMetaPrimary">
            <span>{game.time_control}</span>
            <strong>{modeLabels[game.mode]}</strong>
          </div>
          {tournamentLocation ? (
            <Link
              className="gameAnalysisTournamentLink"
              to="/tournaments/$tournamentId"
              params={{
                tournamentId: getTournamentRouteId(tournamentLocation.tournament.id),
              }}
              title={`Open ${tournamentLocation.tournament.title}`}
            >
              {tournamentLocation.tournament.title} {tournamentLocation.roundLabel}
            </Link>
          ) : null}
          <span className="gameAnalysisDate">{formatLocalDateTime(game.start_ts)}</span>
        </div>
      </div>
      <div className="gameAnalysisPlayers">
        {replay?.orientation === "white" ? (
          <>
            {replayClock("black")}
            {player(black, "black")}
            {player(white, "white")}
            {replayClock("white")}
          </>
        ) : (
          <>
            {replayClock("white")}
            {player(white, "white")}
            {player(black, "black")}
            {replayClock("black")}
          </>
        )}
      </div>
      {showResult ? <p className="gameAnalysisResult">{gameTerminationLabel(game)}</p> : null}
    </header>
  );
};

export const useGameMatchNavigation = (game: ArchiveGame | undefined, puzzleDraftOpen: boolean) => {
  const matchId = game?.external_match_id ?? "";
  const matchQuery = useQuery({
    queryKey: ["games", "match-crosstable", matchId],
    queryFn: () => loadRawMatchById(matchId),
    enabled: Boolean(matchId),
    staleTime: 10 * 60 * 1_000,
  });
  const games = matchQuery.data?.games ?? [];
  const currentIndex = games.findIndex((matchGame) => matchGame.id === game?.game_id);
  return {
    currentIndex,
    previousGameId: !puzzleDraftOpen ? games[currentIndex - 1]?.id : undefined,
    nextGameId: !puzzleDraftOpen && currentIndex >= 0 ? games[currentIndex + 1]?.id : undefined,
    hasMatchNavigation: games.length > 1 && currentIndex >= 0,
    loadingMatch: Boolean(matchId && matchQuery.isPending),
  };
};

export const GameMatchNavigation = ({
  match,
  puzzleDraftOpen = false,
  replay,
}: {
  match: ReturnType<typeof useGameMatchNavigation>;
  puzzleDraftOpen?: boolean;
  replay?: ReturnType<typeof useGameAutoplay>;
}) => {
  const navigate = useNavigate();
  const { currentIndex, previousGameId, nextGameId, hasMatchNavigation } = match;
  const { playing, canToggle, toggle } = replay ?? {};
  const settings = useKeyboardShortcutSettings();
  const replayHint = keyboardShortcutHint(settings, "toggleGameAutoplay");
  const replayLabel = playing ? "Pause game replay" : "Play game replay";
  useBoardActionShortcuts(
    toggle ? { toggleGameAutoplay: toggle } : {},
    !puzzleDraftOpen && Boolean(canToggle || playing),
    true,
  );

  const { previousHint, nextHint, previousAria, nextAria } = useBoardItemShortcuts({
    onPrevious: previousGameId
      ? () => {
          void navigate({ to: "/game/$gameId", params: { gameId: previousGameId } });
        }
      : undefined,
    onNext: nextGameId
      ? () => {
          void navigate({ to: "/game/$gameId", params: { gameId: nextGameId } });
        }
      : undefined,
  });

  if (!hasMatchNavigation && !replay) return null;

  return (
    <nav className="gameAnalysisGameNavigation" aria-label="Game replay and navigation">
      {replay ? (
        <button
          type="button"
          className="gameAnalysisGameNavigationButton"
          aria-label={replayLabel}
          aria-keyshortcuts={keyboardShortcutAria(settings, "toggleGameAutoplay")}
          title={replayHint ? `${replayLabel} (${replayHint})` : replayLabel}
          disabled={puzzleDraftOpen || (!canToggle && !playing)}
          onClick={toggle}
        >
          <FontAwesomeIcon icon={playing ? faPause : faPlay} aria-hidden="true" />
        </button>
      ) : null}
      {hasMatchNavigation ? (
        previousGameId ? (
          <Link
            className="gameAnalysisGameNavigationButton"
            to="/game/$gameId"
            params={{ gameId: previousGameId }}
            aria-label={`Previous game, game ${currentIndex}`}
            title={`Previous game, game ${currentIndex}${previousHint ? ` (${previousHint})` : ""}`}
            aria-keyshortcuts={previousAria}
          >
            <FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" />
          </Link>
        ) : (
          <button
            type="button"
            className="gameAnalysisGameNavigationButton"
            aria-label={
              puzzleDraftOpen
                ? "Previous game unavailable while creating a puzzle"
                : "No previous game"
            }
            title={
              puzzleDraftOpen
                ? "Finish creating the puzzle to switch games"
                : `No previous game${previousHint ? ` (${previousHint})` : ""}`
            }
            disabled
          >
            <FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" />
          </button>
        )
      ) : null}
      {hasMatchNavigation ? (
        nextGameId ? (
          <Link
            className="gameAnalysisGameNavigationButton"
            to="/game/$gameId"
            params={{ gameId: nextGameId }}
            aria-label={`Next game, game ${currentIndex + 2}`}
            title={`Next game, game ${currentIndex + 2}${nextHint ? ` (${nextHint})` : ""}`}
            aria-keyshortcuts={nextAria}
          >
            <FontAwesomeIcon icon={faArrowRight} aria-hidden="true" />
          </Link>
        ) : (
          <button
            type="button"
            className="gameAnalysisGameNavigationButton"
            aria-label={
              puzzleDraftOpen ? "Next game unavailable while creating a puzzle" : "No next game"
            }
            title={
              puzzleDraftOpen
                ? "Finish creating the puzzle to switch games"
                : `No next game${nextHint ? ` (${nextHint})` : ""}`
            }
            disabled
          >
            <FontAwesomeIcon icon={faArrowRight} aria-hidden="true" />
          </button>
        )
      ) : null}
    </nav>
  );
};
