import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";

import { usePersistedState } from "../../hooks/usePersistedState";
import { createBoardPosition, legalMoveUcis, parseSolutionUciLines } from "../chess/pgn";
import { type StandardAnalysisState, type StandardSearch, StandardStockfish } from "./stockfish";

const maxThreads = () => Math.max(1, Math.min(32, (navigator.hardwareConcurrency || 2) - 1));
const defaultSettings = () => ({
  enabled: true,
  network: "small" as const,
  threads: Math.min(4, maxThreads()),
  hashMiB: 64,
  lineCount: window.matchMedia("(max-width: 780px)").matches ? 2 : 3,
  seconds: 15,
});
const settingsSchema = z.object({
  enabled: z.boolean(),
  network: z.enum(["small", "medium", "full"]),
  threads: z
    .number()
    .int()
    .min(1)
    .transform((value) => Math.min(value, maxThreads())),
  hashMiB: z.number().int().min(16).max(512),
  lineCount: z.number().int().min(1).max(5),
  seconds: z.number().int().min(0).max(120),
});
export type StandardEngineSettings = z.output<typeof settingsSchema>;
export const standardMaxThreads = maxThreads;
export const useStandardEngineSettings = () =>
  usePersistedState<StandardEngineSettings>(
    "atomic-puzzles.standard-analysis.engine",
    settingsSchema,
    defaultSettings,
  );

export const useStandardStockfish = (
  rootFen: string,
  moves: string[],
  fen: string,
  settings: StandardEngineSettings,
  suspended = false,
) => {
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  const [state, setState] = useState<StandardAnalysisState | null>(null);
  const [retry, setRetry] = useState(0);
  const session = useRef<StandardStockfish | null>(null);
  const { enabled, network, threads, hashMiB, lineCount, seconds } = settings;
  const moveText = moves.join(" ");
  const job = useMemo<StandardSearch | null>(() => {
    if (suspended) return null;
    const pos = createBoardPosition(fen, "chess");
    if (pos.isEnd()) return null;
    const legalCount = legalMoveUcis(pos).length;
    if (!legalCount) return null;
    const played =
      parseSolutionUciLines(rootFen, moveText, "chess")[0]?.map((move) => move.uci) ?? [];
    // The full history lets Stockfish recognize repetition and use opening-game context.
    const positionCommand =
      played.length === moves.length
        ? `position fen ${rootFen}${played.length ? ` moves ${played.join(" ")}` : ""}`
        : `position fen ${fen}`;
    return {
      key: JSON.stringify([positionCommand, network, threads, hashMiB, lineCount, seconds]),
      positionCommand,
      lineCount: Math.min(lineCount, legalCount),
      threads,
      hashMiB,
      seconds,
    };
  }, [
    rootFen,
    fen,
    moveText,
    moves.length,
    network,
    threads,
    hashMiB,
    lineCount,
    seconds,
    suspended,
  ]);

  useEffect(() => {
    const update = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    if (!enabled || !visible) return;
    setState(null);
    const engine = new StandardStockfish(network, setState);
    session.current = engine;
    return () => {
      session.current = null;
      engine.dispose();
    };
  }, [enabled, network, visible, retry]);
  useEffect(() => {
    if (enabled && visible) session.current?.search(job);
  }, [enabled, visible, retry, job]);

  return {
    state: enabled && job && state?.key === job.key ? state : null,
    retry: () => setRetry((value) => value + 1),
  };
};
