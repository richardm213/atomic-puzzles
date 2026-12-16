import { useLayoutEffect, useMemo, useRef, useState } from "react";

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

export type GameReplayTurn = {
  position: string;
  startedAt: number | null;
  elapsedMs: number;
  durationMs: number;
  thinkMs: number;
};

const defaultMoveMs = 2_000;
const nextGameDelayMs = 10_000;

export const useGameAutoplay = (
  game: ArchiveGame | undefined,
  board: GameReplayBoard | undefined,
  blocked: boolean,
  nextGame: (() => void) | undefined,
  loadingMatch: boolean,
) => {
  const { timing, nextGame: autoplayNextGame } = useGameReplaySettings();
  const [status, setStatus] = useState<"idle" | "playing" | "paused">(
    board?.initiallyPlaying ? "playing" : "idle",
  );
  const playing = status === "playing";
  const [turn, setTurn] = useState<GameReplayTurn | null>(null);
  const savedTurn = useRef<GameReplayTurn | null>(null);
  const controls = useRef({ goToPly: board?.goToPly, nextGame });
  controls.current = { goToPly: board?.goToPly, nextGame };
  // Replay the time the clock actually counted down. Archive timestamps can be stretched.
  const durations = useMemo(() => (game ? moveDurationsMilliseconds(game, "clocks") : []), [game]);
  const moveCount = game?.moves?.length ?? 0;
  const firstPly = board?.firstPly ?? 0;
  const currentPly = board?.currentPly ?? 0;
  const ready = board?.ready ?? false;
  const onRecordedLine = board?.onRecordedLine ?? false;
  const position = board?.fen ? `${currentPly}:${board.fen}` : undefined;
  const canToggle = Boolean(board && ready && !blocked && moveCount > firstPly);
  const hasNextGame = Boolean(nextGame);

  const toggle = () => {
    if (playing) {
      setStatus("paused");
    } else if (canToggle) {
      if (!onRecordedLine || currentPly >= moveCount || currentPly < firstPly) {
        controls.current.goToPly?.(firstPly);
      }
      setStatus("playing");
    }
  };

  useLayoutEffect(() => {
    if (ready && savedTurn.current?.position !== position) savedTurn.current = null;
    if (blocked || (ready && !onRecordedLine)) {
      if (playing) setStatus("paused");
      setTurn(null);
      return;
    }
    // Keep the countdown visible while the board processes navigation. It is replaced
    // once the new position is ready.
    if (!ready) return;
    if (!playing) {
      setTurn(savedTurn.current);
      return;
    }
    if (!position) return;

    if (currentPly >= moveCount) {
      setTurn(null);
      if (autoplayNextGame && loadingMatch && !hasNextGame) return;
      if (!autoplayNextGame || !hasNextGame) {
        setStatus("paused");
        return;
      }
      const timer = window.setTimeout(() => controls.current.nextGame?.(), nextGameDelayMs);
      return () => window.clearTimeout(timer);
    }

    const openingTurn = currentPly < firstPly + 2;
    const recordedDelay = durations[currentPly] ?? defaultMoveMs;
    const durationMs = !openingTurn && timing === "recorded" ? recordedDelay : defaultMoveMs;
    const thinkMs = openingTurn ? 0 : recordedDelay;
    const previousTurn = savedTurn.current;
    const elapsedMs =
      previousTurn?.position === position && previousTurn.durationMs === durationMs
        ? previousTurn.elapsedMs
        : 0;
    const startedAt = performance.now();
    const nextTurn = { position, startedAt, elapsedMs, durationMs, thinkMs };
    setTurn(nextTurn);

    const timer = window.setTimeout(
      () => controls.current.goToPly?.(currentPly + 1),
      Math.max(0, durationMs - elapsedMs),
    );
    return () => {
      window.clearTimeout(timer);
      savedTurn.current = {
        ...nextTurn,
        startedAt: null,
        elapsedMs: Math.min(durationMs, elapsedMs + performance.now() - startedAt),
      };
    };
  }, [
    autoplayNextGame,
    blocked,
    currentPly,
    durations,
    firstPly,
    hasNextGame,
    loadingMatch,
    moveCount,
    onRecordedLine,
    playing,
    position,
    ready,
    timing,
  ]);

  return {
    playing,
    canToggle,
    toggle,
    replayStarted: status !== "idle",
    turn: turn?.position === position ? turn : null,
  };
};
