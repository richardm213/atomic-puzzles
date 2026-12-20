import {
  type BranchLine,
  continuationsAt,
  defaultLineAt as defaultBranchAt,
  resolveBranchNavigation,
} from "../../lib/analysis/continuationOptions";
import type { BoardLineRef, BoardView, PlaybackCommand } from "../../types/chessboard";
import type { BoardHistory } from "./boardHistory";

type PlaybackLine = {
  line: BoardLineRef;
  history: BoardHistory;
};
type PlaybackBranch = PlaybackLine & BranchLine;

export type PlaybackTarget = {
  position: BoardView["position"];
  line?: PlaybackLine;
};

const playbackBranch = ({ history, line }: PlaybackLine): PlaybackBranch => ({
  history,
  line,
  moves: history.plies.slice(1).map((step) => ({ key: step.key ?? "", move: step.san ?? "" })),
});

export const createPlaybackContext = (
  history: BoardHistory,
  view: BoardView,
  canBrowseIntro: boolean,
  lines: PlaybackLine[],
) => ({
  current: playbackBranch({ history, line: view.line }),
  view,
  canBrowseIntro,
  // The same move path from a different FEN is a different line.
  lines: lines
    .filter((line) => line.history.plies[0]?.fen === history.plies[0]?.fen)
    .map(playbackBranch),
});

type PlaybackContext = ReturnType<typeof createPlaybackContext>;

export const defaultLineAt = (
  lines: PlaybackContext["lines"],
  history: BoardHistory,
  ply: number,
) =>
  defaultBranchAt(
    lines.filter((line) => line.history.plies[0]?.fen === history.plies[0]?.fen),
    playbackBranch({ history, line: { source: "history" } }),
    ply,
  );

export const continuationLineForMove = (
  { current, lines }: PlaybackContext,
  key: string,
): PlaybackLine | undefined => {
  const ply = current.history.index;
  const choice = continuationsAt(lines, current, ply).find((option) => option.key === key);
  return choice && defaultBranchAt(lines, choice.line, ply + 1);
};

export const resolvePlayback = (
  { current, view, canBrowseIntro, lines }: PlaybackContext,
  command: PlaybackCommand,
): PlaybackTarget | null => {
  if (!current.history.plies.length) return null;
  const ply = view.position === "beforeIntro" ? -1 : current.history.index;
  const target = resolveBranchNavigation(lines, current, ply, command, canBrowseIntro);
  if (!target) return null;
  const position = target.ply === -1 ? "beforeIntro" : target.ply;
  const line = target.line;
  const changesLine =
    line.line.source !== view.line.source ||
    (line.line.source !== "history" &&
      view.line.source !== "history" &&
      line.line.index !== view.line.index) ||
    (typeof position === "number" && !current.history.plies[position]);
  if (changesLine) return { position, line };
  return position !== view.position ? { position } : null;
};

export const playBoardLine = (
  moves: readonly string[],
  playMove: (uci: string) => boolean,
  onComplete: () => void,
  stepDelay: number,
): (() => void) => {
  let timer: number | undefined;
  let cancelled = false;

  const playNext = (index: number): void => {
    const uci = moves[index];
    const hasNextMove = Boolean(uci && playMove(uci) && index < moves.length - 1);
    if (cancelled) return;
    if (hasNextMove) timer = window.setTimeout(() => playNext(index + 1), stepDelay);
    else onComplete();
  };

  playNext(0);
  return () => {
    cancelled = true;
    window.clearTimeout(timer);
  };
};
