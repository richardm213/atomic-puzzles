import { useEffect, useMemo, useRef, useState } from "react";

import { useGameReplaySettings } from "../../context/AppSettings";
import type { ArchiveGame } from "../../lib/archive/games";
import { moveDurationsMilliseconds } from "../../lib/games/moveTimes";

export type GameReplayBoard = {
  initiallyPlaying: boolean;
  ready: boolean;
  firstPly: number;
  currentPly: number;
  fen: string;
  onRecordedLine: boolean;
  goToPly: (ply: number) => void;
};

const blitzMoveMs = 2_000;
const nextGameDelayMs = 10_000;

export const useGameAutoplay = (
  game: ArchiveGame,
  board: GameReplayBoard | undefined,
  blocked: boolean,
  nextGame: (() => void) | undefined,
  loadingMatch: boolean,
) => {
  const { timing, nextGame: autoplayNextGame } = useGameReplaySettings();
  const [playing, setPlaying] = useState(board?.initiallyPlaying ?? false);
  const expectedPly = useRef<number | null>(null);
  const observedPosition = useRef<string | undefined>();
  const controls = useRef({ goToPly: board?.goToPly, nextGame });
  controls.current = { goToPly: board?.goToPly, nextGame };
  const durations = useMemo(() => moveDurationsMilliseconds(game), [game]);
  const moveCount = game.moves?.length ?? 0;
  const firstPly = board?.firstPly ?? 0;
  const currentPly = board?.currentPly ?? 0;
  const ready = board?.ready ?? false;
  const onRecordedLine = board?.onRecordedLine ?? false;
  const position = board?.fen ? `${currentPly}:${board.fen}` : undefined;
  const canToggle = Boolean(board && ready && !blocked && moveCount > firstPly);
  const hasNextGame = Boolean(nextGame);

  const toggle = () => {
    if (playing) {
      expectedPly.current = null;
      setPlaying(false);
    } else if (canToggle) {
      if (!onRecordedLine || currentPly >= moveCount || currentPly < firstPly) {
        expectedPly.current = firstPly;
        controls.current.goToPly?.(firstPly);
      }
      setPlaying(true);
    }
  };

  useEffect(() => {
    const moved = observedPosition.current !== undefined && observedPosition.current !== position;
    if (ready) observedPosition.current = position;
    if (!playing) return;

    // A move we didn't request belongs to the user, including navigation into a variation.
    if (blocked || (ready && moved && (expectedPly.current !== currentPly || !onRecordedLine))) {
      expectedPly.current = null;
      setPlaying(false);
      return;
    }
    if (!ready || !onRecordedLine) return;
    expectedPly.current = null;

    if (currentPly >= moveCount) {
      if (autoplayNextGame && loadingMatch && !hasNextGame) return;
      if (!autoplayNextGame || !hasNextGame) {
        setPlaying(false);
        return;
      }
      const timer = window.setTimeout(() => controls.current.nextGame?.(), nextGameDelayMs);
      return () => window.clearTimeout(timer);
    }

    const recordedDelay = durations[currentPly];
    const delay =
      timing === "recorded" && typeof recordedDelay === "number" && Number.isFinite(recordedDelay)
        ? recordedDelay
        : blitzMoveMs;
    const timer = window.setTimeout(() => {
      expectedPly.current = currentPly + 1;
      controls.current.goToPly?.(currentPly + 1);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [
    autoplayNextGame,
    blocked,
    currentPly,
    durations,
    hasNextGame,
    loadingMatch,
    moveCount,
    onRecordedLine,
    playing,
    position,
    ready,
    timing,
  ]);

  return { playing, canToggle, toggle };
};
