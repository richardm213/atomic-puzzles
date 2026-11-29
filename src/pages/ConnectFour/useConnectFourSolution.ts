import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import type { ConnectFourScores } from "./connectFourEngine";

export const useConnectFourSolution = (sequence: string, playable: boolean) => {
  const workerRef = useRef<Worker | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      cancelRef.current?.();
      workerRef.current?.terminate();
      workerRef.current = null;
    },
    [],
  );

  return useQuery({
    queryKey: ["connect-four-solution", sequence],
    queryFn: ({ signal }) =>
      new Promise<ConnectFourScores>((resolve, reject) => {
        cancelRef.current?.();
        signal.throwIfAborted();
        const worker = (workerRef.current ??= new Worker(
          new URL("./connectFour.worker.ts", import.meta.url),
          { type: "module" },
        ));
        const cleanup = () => {
          clearTimeout(timeout);
          signal.removeEventListener("abort", cancel);
          worker.onmessage = null;
          worker.onerror = null;
          cancelRef.current = null;
        };
        const fail = (error: Error) => {
          cleanup();
          worker.terminate();
          workerRef.current = null;
          reject(error);
        };
        const cancel = () => fail(new DOMException("Cancelled", "AbortError"));
        const unavailable = () => fail(new Error("Solver unavailable."));
        const timeout = setTimeout(unavailable, 30_000);

        cancelRef.current = cancel;
        signal.addEventListener("abort", cancel, { once: true });
        worker.onerror = unavailable;
        worker.onmessage = ({ data }: MessageEvent<ConnectFourScores | null>) => {
          if (!data) {
            unavailable();
            return;
          }
          cleanup();
          resolve(data);
        };
        worker.postMessage(sequence);
      }),
    enabled: playable,
    networkMode: "always",
    retry: false,
    staleTime: Infinity,
  });
};
