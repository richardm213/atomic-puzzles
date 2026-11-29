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
  source: "ChessDB" | "Pikafish";
  followUp?: { source: XiangqiLine["source"]; depth: number };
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

export const chessDbPositionUrl = (position: Xiangqi) => {
  const fen = xiangqiFen(position).split(" ", 2).join("%20");
  return `https://chessdb.cn/query_en/?${fen}`;
};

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

const fetchXiangqiCloudText = async (
  fen: string,
  action: "queryall" | "querypv",
  signal: AbortSignal,
) => {
  const response = await fetch(`${XIANGQI_CLOUD_PATH}?${new URLSearchParams({ fen, action })}`, {
    signal,
  });
  if (!response.ok) throw new Error("ChessDB unavailable");
  return (await response.text()).replace(/\0+$/, "").trim();
};

export const queryXiangqiCloud = async (
  fen: string,
  signal: AbortSignal,
): Promise<XiangqiLine[]> => {
  const known = new Map<string, XiangqiLine>();
  for (const entry of (await fetchXiangqiCloudText(fen, "queryall", signal)).split("|")) {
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

export const queryXiangqiCloudVariation = async (
  fen: string,
  signal: AbortSignal,
): Promise<{ moves: string[]; depth: number } | null> => {
  const body = await fetchXiangqiCloudText(fen, "querypv", signal);
  const match = body.match(/^score:-?\d+,depth:(\d+),pv:(.+)$/);
  if (!match) return null;
  const moves = match[2]!.split("|");
  return moves.length > 1 && moves.every(parseEngineMove)
    ? { moves, depth: Number(match[1]) }
    : null;
};
