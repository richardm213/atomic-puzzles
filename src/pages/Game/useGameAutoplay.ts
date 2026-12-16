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

export type GameReplayTurn = {
  position: string;
  startedAt: number | null;
  elapsedMs: number;
  durationMs: number;
  thinkMs: number;
};

const blitzMoveMs = 2_000;
const nextGameDelayMs = 10_000;

export const useGameAutoplay = (
  game: ArchiveGame | undefined,
  board: GameReplayBoard | undefined,
  blocked: boolean,
  nextGame: (() => void) | undefined,
  loadingMatch: boolean,
) => {
  const { timing, nextGame: autoplayNextGame } = useGameReplaySettings();
  const [playing, setPlaying] = useState(board?.initiallyPlaying ?? false);
  const [replayStarted, setReplayStarted] = useState(playing);
  const [turn, setTurn] = useState<GameReplayTurn | null>(null);
  const savedTurn = useRef<GameReplayTurn | null>(null);
  const expectedPly = useRef<number | null>(null);
  const observedPosition = useRef<{ position: string; ply: number }>();
  const controls = useRef({ goToPly: board?.goToPly, nextGame });
  controls.current = { goToPly: board?.goToPly, nextGame };
  const durations = useMemo(() => (game ? moveDurationsMilliseconds(game) : []), [game]);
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
      expectedPly.current = null;
      setPlaying(false);
    } else if (canToggle) {
      if (!onRecordedLine || currentPly >= moveCount || currentPly < firstPly) {
        expectedPly.current = firstPly;
        controls.current.goToPly?.(firstPly);
      }
      setReplayStarted(true);
      setPlaying(true);
    }
  };

  useEffect(() => {
    const previous = observedPosition.current;
    const moved = ready && previous !== undefined && previous.position !== position;
    if (ready && position) observedPosition.current = { position, ply: currentPly };
    if (moved) savedTurn.current = null;
    // Stepping forward on the recorded line skips the remaining time for that move.
    const leftReplay =
      moved &&
      (!onRecordedLine || (expectedPly.current !== currentPly && currentPly <= previous.ply));
    if (blocked || leftReplay) {
      expectedPly.current = null;
      if (playing) setPlaying(false);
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
    if (!onRecordedLine || !position) return;
    expectedPly.current = null;

    if (currentPly >= moveCount) {
      setTurn(null);
      if (autoplayNextGame && loadingMatch && !hasNextGame) return;
      if (!autoplayNextGame || !hasNextGame) {
        setPlaying(false);
        return;
      }
      const timer = window.setTimeout(() => controls.current.nextGame?.(), nextGameDelayMs);
      return () => window.clearTimeout(timer);
    }

    const thinkMs = durations[currentPly] ?? blitzMoveMs;
    const durationMs = timing === "recorded" ? thinkMs : blitzMoveMs;
    const previousTurn = savedTurn.current;
    const elapsedMs =
      previousTurn?.position === position && previousTurn.durationMs === durationMs
        ? previousTurn.elapsedMs
        : 0;
    const startedAt = performance.now();
    const nextTurn = { position, startedAt, elapsedMs, durationMs, thinkMs };
    setTurn(nextTurn);

    const timer = window.setTimeout(
      () => {
        expectedPly.current = currentPly + 1;
        controls.current.goToPly?.(currentPly + 1);
      },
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
    replayStarted,
    turn: turn?.position === position ? turn : null,
  };
};
