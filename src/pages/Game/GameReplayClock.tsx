import { useEffect, useState } from "react";

import { formatGameClock } from "../../lib/archive/gameClock";
import type { GameReplayTurn } from "./useGameAutoplay";

export const GameReplayClock = ({
  remainingMs,
  turn,
}: {
  remainingMs: number;
  turn: GameReplayTurn;
}) => {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (turn.startedAt === null || turn.durationMs === 0) return;
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 100);
    return () => window.clearInterval(timer);
  }, [turn]);

  const elapsedMs =
    turn.elapsedMs + (turn.startedAt === null ? 0 : performance.now() - turn.startedAt);
  // In fixed-speed replay, map the clock to the same fraction of the recorded think time.
  const fraction = turn.durationMs > 0 ? Math.min(1, elapsedMs / turn.durationMs) : 0;
  return formatGameClock(remainingMs - fraction * turn.thinkMs, turn.startedAt !== null);
};
