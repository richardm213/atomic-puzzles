import { type ArchiveGame, decodeGameResult } from "./games";

const initialClock = (timeControl: string): number | null => {
  const minutes = Number(timeControl.split("+")[0]);
  return Number.isFinite(minutes) && minutes >= 0 ? minutes * 60_000 : null;
};

const clockAtPly = (
  clocks: number[] | null,
  currentPly: number,
  side: 0 | 1,
  fallback: number | null,
): number | null => {
  if (!clocks || currentPly <= side) return fallback;
  const lastIndex = Math.min(currentPly - 1, clocks.length - 1);
  const index = lastIndex - ((lastIndex - side + 2) % 2);
  return index >= 0 ? (clocks[index] ?? null) : null;
};

const padClock = (value: number): string => String(value).padStart(2, "0");

export const formatGameClock = (milliseconds: number | null, running = false): string => {
  if (milliseconds === null) return "—";
  const remaining = Math.max(0, milliseconds);
  const totalSeconds = Math.floor(remaining / 1_000);
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = totalSeconds % 60;
  const clock = `${padClock(minutes)}:${padClock(seconds)}`;

  if (hours > 0) return `${padClock(hours)}:${clock}`;
  if (remaining >= 10_000) return clock;

  return !running && remaining < 1_000
    ? `${clock}.${padClock(Math.floor(remaining / 10))}`
    : `${clock}.${Math.floor((remaining % 1_000) / 100)}`;
};

export const gameClockAtPly = (
  game: ArchiveGame,
  currentPly: number,
  color: "white" | "black",
  turn?: "white" | "black",
) => {
  const players = decodeGameResult(game);
  const firstColor = game.initial_fen?.trim().split(/\s+/)[1] === "b" ? "black" : "white";
  const side = color === firstColor ? 0 : 1;
  const clock = clockAtPly(game.clocks, currentPly, side, initialClock(game.time_control));
  const active = turn ? turn === color : currentPly % 2 === side;
  return {
    remainingMs: clock,
    value: formatGameClock(clock),
    ariaLabel: `${players[color]} clock, ${active ? "to move" : "waiting"}`,
    active,
  };
};
