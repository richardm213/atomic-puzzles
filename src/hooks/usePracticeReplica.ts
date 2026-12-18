import { useEffect, useRef, useState } from "react";
import { z } from "zod";

import { excludePracticeMoves } from "../lib/practice/continuations";

const responseSchema = z.object({
  fen: z.string(),
  move: z
    .string()
    .regex(/^[a-h][1-8][a-h][1-8][nbrq]?$/)
    .nullable(),
});

type Props = {
  enabled: boolean;
  model: "rechesster" | "human";
  rating: number;
  opponentRating: number;
  fen: string;
  rootFen: string;
  moves: string[];
  clockMs: number | null;
  timeControl: [number, number];
  exclude: string[];
  retry: number;
  onMove: (move: string) => void;
};

export const usePracticeReplica = (props: Props) => {
  const [error, setError] = useState("");
  const latest = useRef(props);
  latest.current = props;
  const { enabled, fen, rootFen, retry, model, rating, opponentRating } = props;
  const moveKey = props.moves.join(" ");
  const controlKey = props.timeControl.join(" ");
  useEffect(() => {
    setError("");
    if (!enabled) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = setTimeout(() => {
      setError("The local opponent took too long. Pause and resume to retry.");
      controller.abort();
    }, 30_000);
    const started = performance.now();
    const { moves, clockMs, timeControl, exclude } = latest.current;
    void fetch("/api/practice-replica", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fen,
        rootFen,
        moves,
        clockMs,
        timeControl,
        exclude,
        model,
        rating,
        opponentRating,
      }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload: unknown = await response.json();
        if (!response.ok)
          throw new Error(
            (payload as { error?: string }).error || "Could not load the local opponent’s move",
          );
        const result = responseSchema.parse(payload);
        if (controller.signal.aborted || result.fen !== fen) return;
        if (!result.move) {
          if (exclude.length) setError("The local opponent did not find a new move.");
          return;
        }
        const move = result.move;
        if (!excludePracticeMoves(fen, [{ uci: move }], new Set(exclude)).length) {
          setError("The local opponent did not find a new move.");
          return;
        }
        timer = setTimeout(
          () => {
            if (
              !controller.signal.aborted &&
              latest.current.enabled &&
              latest.current.fen === fen &&
              latest.current.moves.join(" ") === moveKey &&
              latest.current.retry === retry &&
              latest.current.model === model &&
              latest.current.rating === rating &&
              latest.current.opponentRating === opponentRating
            )
              latest.current.onMove(move);
          },
          Math.max(0, 240 - (performance.now() - started)),
        );
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(
            reason instanceof Error ? reason.message : "Could not load the local opponent’s move",
          );
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      controller.abort();
      clearTimeout(timeout);
      clearTimeout(timer);
    };
  }, [enabled, fen, rootFen, moveKey, controlKey, retry, model, rating, opponentRating]);
  return error;
};
