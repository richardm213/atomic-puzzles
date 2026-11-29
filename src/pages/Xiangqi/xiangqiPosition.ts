import { makeFen, parseFen } from "elephantops/fen";
import { makeSan } from "elephantops/san";
import type { Move } from "elephantops/types";
import { squareFile, squareFromCoords, squareRank } from "elephantops/util";
import { Xiangqi } from "elephantops/xiangqi";

import { XIANGQI_CLOUD_PATH } from "../../../shared/xiangqiCloud";

export type XiangqiLine = {
  moves: string[];
  score: number;
  type: "cp" | "mate";
  depth?: number;
  followUpDepth?: number;
  source: "ChessDB" | "Pikafish";
};

export const makeEngineMove = ({ from, to }: Move) => {
  const coordinate = (square: number) => `${"abcdefghi"[squareFile(square)]}${squareRank(square)}`;
  return coordinate(from) + coordinate(to);
};

export const legalXiangqiMoves = (position: Xiangqi) =>
  [...position.allDests()].flatMap(([from, squares]) =>
    [...squares].map((to) => makeEngineMove({ from, to })),
  );

export const parseEngineMove = (uci: string): Move | undefined => {
  if (!/^[a-i][0-9][a-i][0-9]$/.test(uci)) return;
  const from = squareFromCoords(uci.charCodeAt(0) - 97, Number(uci[1]));
  const to = squareFromCoords(uci.charCodeAt(2) - 97, Number(uci[3]));
  return from !== undefined && to !== undefined ? { from, to } : undefined;
};

export const parseXiangqiFen = (fen: string): Xiangqi | null => {
  try {
    return Xiangqi.fromSetup(parseFen(fen.trim()).unwrap()).unwrap();
  } catch {
    return null;
  }
};

export const xiangqiFen = (position: Xiangqi) => makeFen(position.toSetup());

export const playXiangqiLine = (start: Xiangqi, moves: readonly string[]) => {
  const position = start.clone();
  const labels: string[] = [];
  for (const uci of moves) {
    const move = parseEngineMove(uci);
    if (!move || !position.isLegal(move)) break;
    labels.push(makeSan(position, move));
    position.play(move);
  }
  return { position, labels };
};

export const queryXiangqiCloud = async (
  fen: string,
  signal: AbortSignal,
): Promise<XiangqiLine[]> => {
  const response = await fetch(`${XIANGQI_CLOUD_PATH}?${new URLSearchParams({ fen })}`, { signal });
  if (!response.ok) throw new Error("ChessDB unavailable");
  const known = new Map<string, XiangqiLine>();
  for (const entry of (await response.text()).split("|")) {
    const match = entry.match(/^move:([a-i][0-9][a-i][0-9]),score:(-?\d+)(?=,|$)/);
    if (!match) continue;
    const move = match[1]!;
    const score = Number(match[2]);
    const tablebaseMate = entry.match(/note:[!?*] \(([WL])-M-(\d+)\)/);
    const mate = tablebaseMate
      ? (tablebaseMate[1] === "W" ? 1 : -1) * Math.max(1, Math.ceil(Number(tablebaseMate[2]) / 2))
      : Math.abs(score) === 30_000
        ? Math.sign(score)
        : null;
    known.set(move, {
      moves: [move],
      score: mate ?? score,
      type: mate === null ? "cp" : "mate",
      source: "ChessDB",
    });
  }
  return [...known.values()];
};
