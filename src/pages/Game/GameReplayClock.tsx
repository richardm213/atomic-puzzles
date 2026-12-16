import { useEffect, useState } from "react";

import { formatGameClock } from "../../lib/archive/gameClock";
import type { GameReplayTurn } from "./useGameAutoplay";

const elapsedInTurn = (turn: GameReplayTurn) =>
  turn.elapsedMs + (turn.startedAt === null ? 0 : performance.now() - turn.startedAt);

const clockRemaining = (remainingMs: number, turn: GameReplayTurn, elapsedMs: number) => {
  // In fixed-speed replay, scale the recorded time spent to the shorter or longer turn.
  const fraction = turn.durationMs > 0 ? Math.min(1, elapsedMs / turn.durationMs) : 0;
  return Math.max(0, remainingMs - fraction * turn.thinkMs);
};

export const GameReplayClock = ({
  remainingMs,
  turn,
}: {
  remainingMs: number;
  turn: GameReplayTurn;
}) => {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (turn.startedAt === null || turn.durationMs === 0 || turn.thinkMs === 0) return;

    const rate = turn.thinkMs / turn.durationMs;
    let timer: number;
    const scheduleTick = () => {
      const elapsedMs = elapsedInTurn(turn);
      const remaining = clockRemaining(remainingMs, turn, elapsedMs);
      if (remaining === 0 || elapsedMs >= turn.durationMs) return;

      // Update just after the displayed time crosses a whole second or tenth.
      const precision = remaining < 10_000 ? 100 : 1_000;
      const delay = Math.floor((remaining % precision) / rate) + 1;
      if (elapsedMs + delay > turn.durationMs) return;

      timer = window.setTimeout(() => {
        redraw((tick) => tick + 1);
        scheduleTick();
      }, delay);
    };

    scheduleTick();
    return () => window.clearTimeout(timer);
  }, [remainingMs, turn]);

  return formatGameClock(
    clockRemaining(remainingMs, turn, elapsedInTurn(turn)),
    turn.startedAt !== null && turn.thinkMs > 0,
  );
};
