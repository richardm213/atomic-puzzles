import type { PlaybackCommand } from "../../types/chessboard";
import { compareMoves } from "../chess/pgn";

type BranchMove = { key: string; move: string };
export type BranchLine = { moves: readonly BranchMove[] };

// Keep one choice per actual move, in the same order as the PGN's branches.
export const orderedContinuationOptions = <T extends BranchMove>(candidates: T[]): T[] => {
  const unique = new Map<string, T>();
  for (const candidate of candidates) {
    if (!unique.has(candidate.key)) unique.set(candidate.key, candidate);
  }
  return [...unique.values()].sort((a, b) => compareMoves(a.move, b.move));
};

const sharesPrefix = (left: BranchLine, right: BranchLine, ply: number): boolean => {
  if (left.moves.length < ply || right.moves.length < ply) return false;
  for (let index = 0; index < ply; index++) {
    if (left.moves[index]!.key !== right.moves[index]!.key) return false;
  }
  return true;
};

export const continuationsAt = <T extends BranchLine>(
  lines: T[],
  source: BranchLine,
  ply: number,
) =>
  orderedContinuationOptions(
    lines.flatMap((line) => {
      const next = line.moves[ply];
      return next && sharesPrefix(source, line, ply) ? [{ ...next, line }] : [];
    }),
  );

// The first continuation at the actual prefix is the default, even inside a variation.
export const defaultLineAt = <T extends BranchLine>(lines: T[], source: BranchLine, ply: number) =>
  continuationsAt(lines, source, ply)[0]?.line ??
  lines.find((line) => sharesPrefix(source, line, ply));

export const resolveBranchNavigation = <T extends BranchLine>(
  lines: T[],
  current: T,
  ply: number,
  command: PlaybackCommand,
  hasIntro = false,
): { line: T; ply: number } | null => {
  const targetAt = (source: T, position: number) =>
    position >= 0 && position <= source.moves.length
      ? { line: defaultLineAt(lines, source, position) ?? source, ply: position }
      : null;
  if (ply === -1) {
    if (command === "start" || command === "previous" || command === "previousOption") return null;
    if (command === "next") return targetAt(current, 0);
    command = "end";
    ply = 0;
  }

  if (command === "previousOption" || command === "nextOption") {
    const choices = continuationsAt(lines, current, ply);
    if (choices.length > 1) {
      const selected = Math.max(
        0,
        choices.findIndex(({ key }) => key === current.moves[ply]?.key),
      );
      const delta = command === "nextOption" ? 1 : -1;
      return { line: choices[(selected + delta + choices.length) % choices.length]!.line, ply };
    }
    command = command === "previousOption" ? "start" : "end";
  }

  if (hasIntro && (command === "start" || (command === "previous" && ply === 0)))
    return { line: current, ply: -1 };
  if (command === "start") return targetAt(current, 0);
  if (command === "previous") return targetAt(current, ply - 1);

  const choices = continuationsAt(lines, current, ply);
  const next =
    choices.find(({ key }) => key === current.moves[ply]?.key)?.line ?? choices[0]?.line ?? current;
  if (command === "next") return targetAt(next, ply + 1);

  // A saved prefix can be shorter than another line that continues it.
  let end = next;
  let continuation = continuationsAt(lines, end, end.moves.length)[0];
  while (continuation) {
    end = continuation.line;
    continuation = continuationsAt(lines, end, end.moves.length)[0];
  }
  return targetAt(end, end.moves.length);
};

export const sequenceBranches = (lines: readonly (string | string[])[]) =>
  lines.map((line, index) => ({
    index,
    moves: Array.from(line, (key) => ({ key, move: key })),
  }));
