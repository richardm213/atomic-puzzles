import { useQuery } from "@tanstack/react-query";
import type { Xiangqi } from "elephantops/xiangqi";
import { useEffect, useMemo, useRef } from "react";

import { createPikafish, type Pikafish } from "./pikafish";
import { makeEngineMove, queryXiangqiCloud, xiangqiFen } from "./xiangqiPosition";

export const useXiangqiAnalysis = (
  start: Xiangqi,
  position: Xiangqi,
  moves: string[],
  enabled: boolean,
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
  const legalMoves = useMemo(
    () =>
      [...position.allDests()].flatMap(([from, squares]) =>
        [...squares].map((to) => makeEngineMove({ from, to })),
      ),
    [position],
  );
  const cloud = useQuery({
    queryKey: ["xiangqi-cloud", fen],
    queryFn: ({ signal }) => queryXiangqiCloud(fen, signal),
    enabled,
    retry: false,
    staleTime: 300_000,
  });
  const databaseLines = (cloud.data ?? []).filter((line) => legalMoves.includes(line.moves[0]!));
  const remaining = legalMoves.filter(
    (move) => !databaseLines.some((line) => line.moves[0] === move),
  );
  const local = useQuery({
    queryKey: ["xiangqi-pikafish", xiangqiFen(start), moves, remaining],
    enabled: enabled && !cloud.isPending && remaining.length > 0,
    retry: false,
    staleTime: Infinity,
    queryFn: ({ signal }) => {
      const search = queueRef.current.then(async () => {
        signal.throwIfAborted();
        const engine = (engineRef.current ??= createPikafish());
        try {
          return await engine.analyze(xiangqiFen(start), moves, remaining, signal);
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
    enginePending: enabled && !cloud.isPending && remaining.length > 0 && local.isPending,
    engineError: enabled && local.isError,
    databaseLines,
    engineLines: local.data ?? [],
    retry: () => void local.refetch(),
  };
};
