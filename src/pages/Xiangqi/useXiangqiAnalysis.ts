import { useQuery } from "@tanstack/react-query";
import type { Xiangqi } from "elephantops/xiangqi";
import { useEffect, useMemo, useRef } from "react";

import { createPikafish, type Pikafish } from "./pikafish";
import {
  legalXiangqiMoves,
  playXiangqiLine,
  queryXiangqiCloud,
  xiangqiFen,
} from "./xiangqiPosition";

export const useXiangqiAnalysis = (
  start: Xiangqi,
  position: Xiangqi,
  moves: string[],
  enabled: boolean,
  lineCount: number,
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
    .slice(0, lineCount);
  const roots = databaseLines.map((line) => line.moves[0]!);
  const remaining = legalMoves.filter((move) => !roots.includes(move));
  const fallbackCount = Math.min(lineCount - roots.length, remaining.length);
  const shouldSearch = enabled && !cloud.isPending && (roots.length > 0 || fallbackCount > 0);
  const startingFen = xiangqiFen(start);
  const local = useQuery({
    queryKey: ["xiangqi-pikafish", startingFen, moves, roots, fallbackCount],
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
                thinkTime: 1400,
              })
            : [];
          // Keep each ChessDB root and its evaluation, then search from the reply position.
          const continuations: Record<string, (typeof fallback)[number]> = {};
          for (const move of roots) {
            signal.throwIfAborted();
            const { position: child } = playXiangqiLine(position, [move]);
            if (child.outcome()) continue;
            const replies = legalXiangqiMoves(child);
            if (!replies.length) continue;
            const [followUp] = await engine.analyze(
              startingFen,
              [...moves, move],
              replies,
              signal,
              {
                maxLines: 1,
                thinkTime: 420,
              },
            );
            if (followUp) continuations[move] = followUp;
          }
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

  return {
    cloudPending: enabled && cloud.isPending,
    enginePending: shouldSearch && local.isPending,
    engineError: shouldSearch && local.isError,
    databaseLines: databaseLines.map((line) => {
      const continuation = local.data?.continuations[line.moves[0]!];
      return continuation
        ? {
            ...line,
            moves: [...line.moves, ...continuation.moves],
            followUpDepth: continuation.depth ?? 0,
          }
        : line;
    }),
    engineLines: local.data?.fallback ?? [],
    retry: () => void local.refetch(),
  };
};
