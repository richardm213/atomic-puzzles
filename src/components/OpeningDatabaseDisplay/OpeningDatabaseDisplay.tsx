import type { CSSProperties } from "react";

import { inferExternalGameSource } from "../../lib/matches/routes";
import { formatGameCount } from "../../utils/formatters";
import type { ExplorerApiResponse } from "../../utils/openingExplorer";
import { LichessGameLink } from "../LichessGameLink/LichessGameLink";

const WIN_RATE_LABEL_MIN_PERCENT = 14;

export type OpeningDatabaseMove = {
  uci: string;
  move: string;
  games: number;
  whiteWins: number;
  draws: number;
  blackWins: number;
  white: number;
  draw: number;
  black: number;
  avgOpponentRating: number | null;
  performanceRating: number | null;
};

export type OpeningDatabaseGame = {
  uci: string;
  move: string;
  gameId: string;
  archived: boolean;
  playedOn: string;
  whiteName: string;
  blackName: string;
  whiteRating: number | null;
  blackRating: number | null;
  result: string;
  resultClass: "white" | "draw" | "black";
};

type OpeningDatabaseDisplayProps = {
  moves: OpeningDatabaseMove[];
  recentGames: OpeningDatabaseGame[];
  summary?: ExplorerApiResponse["summary"];
  status: "idle" | "loading" | "ready" | "error";
  error: string;
  emptyMessage: string;
  showPerformance: boolean;
  orientation: "white" | "black";
  currentPly: number;
  onPlayMove: (uci: string) => void;
  onHoverMove: (uci: string | null) => void;
  showInlineError?: boolean;
};

const visibleWinRateLabel = (rate: number): string =>
  rate >= WIN_RATE_LABEL_MIN_PERCENT ? `${rate}%` : "";

const WinRateBar = ({
  white,
  draw,
  black,
  avgOpponentRating,
  summary = false,
}: {
  white: number;
  draw: number;
  black: number;
  avgOpponentRating?: number | null;
  summary?: boolean;
}) => {
  const results = `White ${white}%, draw ${draw}%, black ${black}%`;
  const label = summary
    ? `Shown moves: ${results}`
    : `${results}, average opponent rating ${avgOpponentRating ?? "unavailable"}`;
  return (
    <div
      className={`analysisWinRateBar ${summary ? "analysisSummaryWinRateBar" : ""}`}
      role="img"
      aria-label={label}
      title={label}
      style={
        {
          "--white-rate": `${white}%`,
          "--draw-rate": `${draw}%`,
          "--black-rate": `${black}%`,
        } as CSSProperties
      }
    >
      <span className="white" aria-hidden="true">
        <span>{visibleWinRateLabel(white)}</span>
      </span>
      <span className="draw" aria-hidden="true">
        <span>{visibleWinRateLabel(draw)}</span>
      </span>
      <span className="black" aria-hidden="true">
        <span>{visibleWinRateLabel(black)}</span>
      </span>
    </div>
  );
};

export const OpeningDatabaseDisplay = ({
  moves,
  recentGames,
  summary: positionSummary,
  status,
  error,
  emptyMessage,
  showPerformance,
  orientation,
  currentPly,
  onPlayMove,
  onHoverMove,
  showInlineError = true,
}: OpeningDatabaseDisplayProps) => {
  const columnCount = showPerformance ? 4 : 3;
  const summary =
    positionSummary ??
    moves.reduce(
      (total, move) => ({
        games: total.games + move.games,
        whiteWins: total.whiteWins + move.whiteWins,
        draws: total.draws + move.draws,
        blackWins: total.blackWins + move.blackWins,
      }),
      { games: 0, whiteWins: 0, draws: 0, blackWins: 0 },
    );
  const resultCount = summary.whiteWins + summary.draws + summary.blackWins;
  const summaryWhite = resultCount > 0 ? Math.round((summary.whiteWins / resultCount) * 100) : 0;
  const summaryDraw = resultCount > 0 ? Math.round((summary.draws / resultCount) * 100) : 0;
  const summaryBlack = resultCount > 0 ? Math.max(0, 100 - summaryWhite - summaryDraw) : 0;

  return (
    <>
      <table className={`analysisExplorerTable ${showPerformance ? "withPerformance" : ""}`}>
        <colgroup>
          <col className="analysisExplorerMoveColumn" />
          <col className="analysisExplorerGamesColumn" />
          {showPerformance ? <col className="analysisExplorerPerformanceColumn" /> : null}
          <col className="analysisExplorerWinRateColumn" />
        </colgroup>
        <thead>
          <tr>
            <th>Move</th>
            <th>Games</th>
            {showPerformance ? <th>Perf</th> : null}
            <th>
              <span className="analysisExplorerResultsHeading">
                <span>White</span>
                <span>Draw</span>
                <span>Black</span>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {showInlineError && status === "error" ? (
            <tr>
              <td colSpan={columnCount} className="analysisExplorerState">
                {error}
              </td>
            </tr>
          ) : null}
          {status === "ready" && moves.length === 0 ? (
            <tr>
              <td colSpan={columnCount} className="analysisExplorerState">
                {emptyMessage}
              </td>
            </tr>
          ) : null}
          {moves.map((move) => (
            // The row expands the pointer target; the contained button remains the semantic,
            // keyboard-accessible control for the move.
            <tr key={move.uci} className="analysisExplorerRow" onClick={() => onPlayMove(move.uci)}>
              <td>
                <button
                  type="button"
                  className="analysisExplorerMove analysisExplorerMoveButton"
                  aria-label={`Play ${move.move}`}
                  onPointerEnter={() => onHoverMove(move.uci)}
                  onPointerLeave={() => onHoverMove(null)}
                  onFocus={() => onHoverMove(move.uci)}
                  onBlur={() => onHoverMove(null)}
                  onClick={(event) => {
                    event.stopPropagation();
                    onPlayMove(move.uci);
                  }}
                >
                  {move.move}
                </button>
              </td>
              <td>{formatGameCount(move.games)}</td>
              {showPerformance ? (
                <td
                  className="analysisPerformanceCell"
                  title={
                    move.performanceRating
                      ? `Performance rating estimate: ${move.performanceRating}`
                      : "Performance rating unavailable"
                  }
                >
                  {move.performanceRating ?? "-"}
                </td>
              ) : null}
              <td>
                <WinRateBar
                  white={move.white}
                  draw={move.draw}
                  black={move.black}
                  avgOpponentRating={move.avgOpponentRating}
                />
              </td>
            </tr>
          ))}
        </tbody>
        {status === "ready" && moves.length > 0 ? (
          <tfoot>
            <tr className="analysisExplorerSummaryRow">
              <td>
                <span className="analysisExplorerSummaryMove">Σ</span>
              </td>
              <td>{formatGameCount(summary.games)}</td>
              {showPerformance ? <td>-</td> : null}
              <td>
                <WinRateBar white={summaryWhite} draw={summaryDraw} black={summaryBlack} summary />
              </td>
            </tr>
          </tfoot>
        ) : null}
      </table>

      {status === "ready" && recentGames.length > 0 ? (
        <div className="analysisRecentGames" aria-label="Recent games">
          <span>Recent games</span>
          <ol>
            {recentGames.map((game) => (
              <li key={game.gameId}>
                <LichessGameLink
                  gameId={game.gameId}
                  source={inferExternalGameSource(game.gameId)}
                  openInAtomicPuzzles={game.archived ? undefined : false}
                  orientation={orientation}
                  ply={currentPly + (game.uci ? 1 : 0)}
                  className=""
                  title={`${game.whiteName} vs ${game.blackName}`}
                  onPointerEnter={() => onHoverMove(game.uci || null)}
                  onPointerLeave={() => onHoverMove(null)}
                  onFocus={() => onHoverMove(game.uci || null)}
                  onBlur={() => onHoverMove(null)}
                >
                  <span className="analysisRecentRatings">
                    <span>{game.whiteRating ?? "-"}</span>
                    <span>{game.blackRating ?? "-"}</span>
                  </span>
                  <span className="analysisRecentPlayers">
                    <span>{game.whiteName}</span>
                    <span>{game.blackName}</span>
                  </span>
                  <span className={`analysisRecentResult ${game.resultClass}`}>{game.result}</span>
                  <span className="analysisRecentDate">{game.playedOn.slice(0, 7)}</span>
                  <span className="analysisRecentMove">{game.move}</span>
                </LichessGameLink>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </>
  );
};
