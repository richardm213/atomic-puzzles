import type { XiangqiLine } from "./xiangqiPosition";

const enginePath = "/engines/pikafish-0.1.0/";
const coordinate = /^[a-i][0-9][a-i][0-9]$/;

const parseVariation = (line: string) => {
  if (!line.startsWith("info ") || /\b(?:lowerbound|upperbound)\b/.test(line)) return null;
  const score = line.match(/\bscore (cp|mate) (-?\d+)\b/);
  const moves = line
    .match(/\bpv (.+)$/)?.[1]
    ?.trim()
    .split(/\s+/);
  if (!score || !moves?.length || !moves.every((move) => coordinate.test(move))) return null;
  const index = Number(line.match(/\bmultipv (\d+)/)?.[1] ?? 1);
  const variation: XiangqiLine = {
    source: "Pikafish",
    type: score[1] === "mate" ? "mate" : "cp",
    score: Number(score[2]),
    depth: Number(line.match(/\bdepth (\d+)/)?.[1] ?? 0),
    moves,
  };
  return { index, variation };
};

export type Pikafish = ReturnType<typeof createPikafish>;

export const createPikafish = () => {
  if (!window.crossOriginIsolated) throw new Error("Pikafish requires cross-origin isolation.");
  const asset = (name: string) => new URL(enginePath + name, window.location.origin).href;
  const worker = new Worker(asset("worker.js"));
  let disposed = false;
  let cancelRequest: (() => void) | undefined;
  const dispose = () => {
    disposed = true;
    worker.terminate();
    cancelRequest?.();
  };
  const send = (command: string) => worker.postMessage({ type: "command", command });

  const receive = (
    matches: (line: string) => boolean,
    request: () => void,
    timeoutMs: number,
    signal?: AbortSignal,
  ) =>
    new Promise<void>((resolve, reject) => {
      signal?.throwIfAborted();
      if (disposed) throw new Error("Pikafish has stopped.");
      const cleanup = () => {
        clearTimeout(timer);
        cancelRequest = undefined;
        worker.removeEventListener("message", message);
        worker.removeEventListener("error", failed);
        signal?.removeEventListener("abort", stop);
      };
      const fail = (reason: string) => {
        cleanup();
        dispose();
        reject(new Error(reason));
      };
      const stop = () => send("stop");
      const failed = () => fail("Pikafish worker failed.");
      const message = ({ data }: MessageEvent<{ type: string; line?: string; error?: string }>) => {
        if (data.type === "error") {
          fail(data.error ?? "Pikafish failed.");
          return;
        }
        if (
          (data.type === "ready" && matches("ready")) ||
          (data.type === "line" && matches(data.line ?? ""))
        ) {
          cleanup();
          if (signal?.aborted) reject(new DOMException("Search cancelled", "AbortError"));
          else resolve();
        }
      };
      const timer = setTimeout(() => fail("Pikafish timed out."), timeoutMs);
      cancelRequest = () => fail("Pikafish has stopped.");
      worker.addEventListener("message", message);
      worker.addEventListener("error", failed);
      signal?.addEventListener("abort", stop, { once: true });
      request();
    });

  const ready = (async () => {
    await receive(
      (line) => line === "ready",
      () =>
        worker.postMessage({
          type: "init",
          jsUrl: asset("pikafish.js"),
          wasmUrl: asset("pikafish.wasm"),
          netUrl: asset("pikafish.nnue"),
        }),
      45_000,
    );
    await receive(
      (line) => line === "uciok",
      () => send("uci"),
      5000,
    );
    await receive(
      (line) => line === "readyok",
      () => {
        send(`setoption name Threads value ${Math.min(4, navigator.hardwareConcurrency || 1)}`);
        send("setoption name Hash value 32");
        send("isready");
      },
      5000,
    );
  })();

  return {
    async analyze(
      fen: string,
      played: string[],
      remaining: string[],
      signal: AbortSignal,
      { maxLines, thinkTime }: { maxLines: number; thinkTime: number },
    ) {
      await ready;
      signal.throwIfAborted();
      const lineCount = Math.min(maxLines, remaining.length);
      const legal = new Set(remaining);
      const linesByDepth = new Map<number, Map<number, XiangqiLine>>();
      await receive(
        (line) => {
          const candidate = parseVariation(line);
          if (candidate && legal.has(candidate.variation.moves[0]!)) {
            const depth = candidate.variation.depth ?? 0;
            const lines = linesByDepth.get(depth) ?? new Map<number, XiangqiLine>();
            lines.set(candidate.index, candidate.variation);
            linesByDepth.set(depth, lines);
          }
          return line.startsWith("bestmove ");
        },
        () => {
          send(`setoption name MultiPV value ${lineCount}`);
          send(`position fen ${fen}${played.length ? ` moves ${played.join(" ")}` : ""}`);
          send(`go movetime ${thinkTime} searchmoves ${remaining.join(" ")}`);
        },
        12_000,
        signal,
      );

      // A timed search can stop in the middle of a new MultiPV iteration.
      // Use the deepest complete set so ranks from different depths never mix.
      let best: XiangqiLine[] = [];
      for (const [, lines] of [...linesByDepth].sort(([left], [right]) => right - left)) {
        const distinct = new Map<string, XiangqiLine>();
        for (const [, line] of [...lines].sort(([left], [right]) => left - right)) {
          const move = line.moves[0]!;
          if (!distinct.has(move)) distinct.set(move, line);
        }
        const variations = [...distinct.values()];
        if (variations.length >= lineCount) return variations.slice(0, lineCount);
        if (variations.length > best.length) best = variations;
      }
      return best;
    },
    get disposed() {
      return disposed;
    },
    dispose,
  };
};
