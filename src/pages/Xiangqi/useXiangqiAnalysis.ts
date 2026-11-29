import { useQuery } from "@tanstack/react-query";
import type { Xiangqi } from "elephantops/xiangqi";
import { useEffect, useMemo, useRef } from "react";

import { createPikafish, type Pikafish } from "./pikafish";
import {
  legalXiangqiMoves,
  playXiangqiLine,
  queryXiangqiCloud,
  queryXiangqiCloudVariation,
  xiangqiFen,
  type XiangqiLine,
} from "./xiangqiPosition";

const chessDbMoveLimit = 5;
const variationPlyLimit = 3;

export const useXiangqiAnalysis = (
  start: Xiangqi,
  position: Xiangqi,
  moves: string[],
  enabled: boolean,
  lineCount: number,
  showFollowUps: boolean,
) => {
  const engineRef = useRef<Pikafish>();
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(
    () => () => {
      const active = engineRef.current;
      engineRef.current = undefined;
      active?.dispose();
    },
    [],
  );

  const fen = xiangqiFen(position).split(" ").slice(0, 2).join(" ");
  const legalMoves = useMemo(() => legalXiangqiMoves(position), [position]);
  const cloud = useQuery({
    queryKey: ["xiangqi-cloud", fen],
    queryFn: ({ signal }) => queryXiangqiCloud(fen, signal),
    enabled,
    retry: false,
    staleTime: 300_000,
  });
  const databaseLines = (cloud.data ?? [])
    .filter((line) => legalMoves.includes(line.moves[0]!))
    .slice(0, Math.min(lineCount, chessDbMoveLimit));
  const roots = databaseLines.map((line) => line.moves[0]!);
  const cloudVariation = useQuery({
    queryKey: ["xiangqi-cloud-variation", fen],
    queryFn: ({ signal }) => queryXiangqiCloudVariation(fen, signal),
    enabled: enabled && showFollowUps && roots.length > 0,
    retry: false,
    staleTime: 300_000,
  });
  const remaining = legalMoves.filter((move) => !roots.includes(move));
  const fallbackCount = Math.min(lineCount - roots.length, remaining.length);
  const shouldSearch =
    enabled && !cloud.isPending && (fallbackCount > 0 || (showFollowUps && roots.length > 0));
  const startingFen = xiangqiFen(start);
  const local = useQuery({
    queryKey: ["xiangqi-pikafish", startingFen, moves, roots, fallbackCount, showFollowUps],
    enabled: shouldSearch,
    retry: false,
    staleTime: Infinity,
    queryFn: ({ signal }) => {
      const search = queueRef.current.then(async () => {
        signal.throwIfAborted();
        const engine = (engineRef.current ??= createPikafish());
        try {
          const fallback = fallbackCount
            ? await engine.analyze(startingFen, moves, remaining, signal, {
                maxLines: fallbackCount,
                thinkTime: 1400 + 100 * fallbackCount,
              })
            : [];
          const continuations =
            showFollowUps && roots.length
              ? await engine.analyze(startingFen, moves, roots, signal, {
                  maxLines: roots.length,
                  thinkTime: 1000 + 120 * roots.length,
                })
              : [];
          return { fallback, continuations };
        } catch (error) {
          if (!signal.aborted || engine.disposed) {
            engine.dispose();
            if (engineRef.current === engine) engineRef.current = undefined;
          }
          throw error;
        }
      });
      queueRef.current = search.catch(() => undefined);
      return search;
    },
  });

  const databaseVariation = cloudVariation.data;
  return {
    cloudPending: enabled && cloud.isPending,
    enginePending: shouldSearch && local.isPending,
    engineError: shouldSearch && local.isError,
    databaseLines: databaseLines.map<XiangqiLine>((line) => {
      if (!showFollowUps) return line;
      const root = line.moves[0];
      const continuation = local.data?.continuations.find(
        (variation) => variation.moves[0] === root,
      );
      const fromDatabase = databaseVariation?.moves[0] === root ? databaseVariation : null;
      for (const variation of [fromDatabase, continuation]) {
        if (!variation) continue;
        const moves = variation.moves.slice(0, variationPlyLimit);
        const length = playXiangqiLine(position, moves).labels.length;
        if (length > 1)
          return {
            ...line,
            moves: moves.slice(0, length),
            followUp: {
              source: variation === fromDatabase ? "ChessDB" : "Pikafish",
              depth: variation.depth ?? 0,
            },
          };
      }
      return line;
    }),
    engineLines: (local.data?.fallback ?? []).map((line) => ({
      ...line,
      moves: line.moves.slice(0, showFollowUps ? variationPlyLimit : 1),
    })),
    retry: () => void local.refetch(),
  };
};
