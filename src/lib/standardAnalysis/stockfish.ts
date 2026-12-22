import type StockfishWeb from "@lichess-org/stockfish-web";

import {
  createSharedWasmMemory,
  disableFirefoxAtomicsWaitAsync,
  type EngineCandidate,
  parseEngineCandidate,
} from "../practice/fairyStockfish";

export const standardNetworks = {
  small: { label: "Small (1 MB)", engine: "Stockfish 19", name: "Small" },
  medium: { label: "Medium (15 MB)", engine: "Stockfish 18", name: "Medium" },
  full: { label: "Full (94 MB)", engine: "Stockfish 19", name: "Full" },
} as const;
export type StandardNetwork = keyof typeof standardNetworks;
export type StandardSearch = {
  key: string;
  positionCommand: string;
  lineCount: number;
  threads: number;
  hashMiB: number;
  seconds: number;
  maxDepth?: number;
  searchMoves?: readonly string[];
  minimumThinkTimeMs?: number;
};
export type StandardAnalysisState = {
  key: string;
  status: "loading" | "searching" | "ready" | "error";
  candidates: EngineCandidate[];
  error: string;
};

type StockfishFactory = (options: {
  wasmMemory: WebAssembly.Memory;
  locateFile: (name: string) => string;
  mainScriptUrlOrBlob: string;
}) => Promise<StockfishWeb>;

// Probe the relaxed SIMD multiply-add instruction used by the faster Lichess build.
const supportsRelaxedSimd = () =>
  WebAssembly.validate(
    new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 8, 1, 96, 3, 123, 123, 123, 1, 123, 3, 2, 1, 0, 7, 5, 1, 1,
      99, 0, 0, 10, 13, 1, 11, 0, 32, 0, 32, 1, 32, 2, 253, 147, 2, 11,
    ]),
  );

const stockfishAssets = (network: StandardNetwork) => {
  const relaxed = supportsRelaxedSimd();
  if (network === "medium") {
    return relaxed
      ? Promise.all([
          import("stockfish-web-medium/sf_18_smallnet_relaxed-simd.js?url"),
          import("stockfish-web-medium/sf_18_smallnet_relaxed-simd.wasm?url"),
        ])
      : Promise.all([
          import("stockfish-web-medium/sf_18_smallnet.js?url"),
          import("stockfish-web-medium/sf_18_smallnet.wasm?url"),
        ]);
  }
  if (network === "full") {
    return relaxed
      ? Promise.all([
          import("@lichess-org/stockfish-web/sf_19_relaxed-simd.js?url"),
          import("@lichess-org/stockfish-web/sf_19_relaxed-simd.wasm?url"),
        ])
      : Promise.all([
          import("@lichess-org/stockfish-web/sf_19.js?url"),
          import("@lichess-org/stockfish-web/sf_19.wasm?url"),
        ]);
  }
  return relaxed
    ? Promise.all([
        import("@lichess-org/stockfish-web/sf_19_smallnet_relaxed-simd.js?url"),
        import("@lichess-org/stockfish-web/sf_19_smallnet_relaxed-simd.wasm?url"),
      ])
    : Promise.all([
        import("@lichess-org/stockfish-web/sf_19_smallnet.js?url"),
        import("@lichess-org/stockfish-web/sf_19_smallnet.wasm?url"),
      ]);
};

const loadStockfish = async (network: StandardNetwork, signal: AbortSignal) => {
  if (!globalThis.crossOriginIsolated || typeof SharedArrayBuffer === "undefined") {
    throw new Error("Stockfish requires a browser with cross-origin isolation.");
  }
  disableFirefoxAtomicsWaitAsync();
  const [{ default: scriptUrl }, { default: wasmUrl }] = await stockfishAssets(network);
  signal.throwIfAborted();
  const { default: factory } = (await import(/* @vite-ignore */ scriptUrl)) as {
    default: StockfishFactory;
  };
  const module = await factory({
    wasmMemory: createSharedWasmMemory(network === "full" ? 2560 : 1536),
    locateFile: (name) => (name.endsWith(".wasm") ? wasmUrl : name),
    mainScriptUrlOrBlob: scriptUrl,
  });
  try {
    signal.throwIfAborted();
    for (let index = 0; ; index++) {
      const filename = module.getRecommendedNnue(index);
      if (!filename) break;
      if (!/^nn-[a-f0-9]+\.nnue$/.test(filename))
        throw new Error("Invalid Stockfish network name.");
      const response = await fetch(`https://lichess.org/assets/lifat/nnue/${filename}`, { signal });
      if (!response.ok) throw new Error("Could not download the Stockfish neural network.");
      const data = new Uint8Array(await response.arrayBuffer());
      signal.throwIfAborted();
      module.setNnueBuffer(data, index);
    }
    return module;
  } catch (error) {
    module.uci("quit");
    throw error;
  }
};

// A UCI search must finish its stop/bestmove handshake before another position starts.
export class StandardStockfish {
  private readonly controller = new AbortController();
  private module: StockfishWeb | undefined;
  private pending: StandardSearch | null = null;
  private active: StandardSearch | null = null;
  private ready = false;
  private stopping = false;
  private error = "";
  private batch = new Map<number, EngineCandidate>();
  private candidates: EngineCandidate[] = [];
  private readonly cache = new Map<string, EngineCandidate[]>();
  private publishTimer: number | undefined;
  private startupTimer: number | undefined;
  private stopTimer: number | undefined;
  private readyTimer: number | undefined;
  private searchStartedAt = 0;
  private options = { threads: 0, hashMiB: 0, lineCount: 0 };

  constructor(
    network: StandardNetwork,
    private readonly publish: (state: StandardAnalysisState) => void,
  ) {
    // Connections are lazy. The network can take a while on the first full-model load.
    this.startupTimer = window.setTimeout(
      () => this.fail("Stockfish initialization timed out."),
      120_000,
    );
    void loadStockfish(network, this.controller.signal).then(
      (module) => {
        if (this.controller.signal.aborted) {
          module.uci("quit");
          return;
        }
        this.module = module;
        module.onError = (message) => {
          if (!this.controller.signal.aborted) this.fail(message);
        };
        module.listen = (data) => {
          for (const line of data.split(/\r?\n/)) this.receive(line);
        };
        module.uci("uci");
        module.uci("isready");
      },
      (error: unknown) => {
        if (!this.controller.signal.aborted)
          this.fail(error instanceof Error ? error.message : String(error));
      },
    );
  }

  search(job: StandardSearch | null): void {
    this.pending = job;
    window.clearTimeout(this.readyTimer);
    window.clearTimeout(this.publishTimer);
    this.publishTimer = undefined;
    if (job) this.emit(job, this.error ? "error" : "loading", this.cache.get(job.key) ?? []);
    if (this.active) {
      if (!this.stopping) {
        this.stopping = true;
        this.stopTimer = window.setTimeout(
          () => this.fail("Stockfish could not stop the previous search."),
          10_000,
        );
        this.module?.uci("stop");
      }
    } else this.startPending();
  }

  private emit(
    job: StandardSearch,
    status: StandardAnalysisState["status"],
    candidates = this.candidates,
  ): void {
    this.publish({ key: job.key, status, candidates, error: this.error });
  }

  private startPending(): void {
    if (!this.ready || !this.module || !this.pending || this.error) return;
    const job = this.pending;
    this.pending = null;
    this.active = job;
    this.stopping = false;
    this.batch.clear();
    this.candidates = this.cache.get(job.key) ?? [];
    const { threads, hashMiB, lineCount } = job;
    if (threads !== this.options.threads)
      this.module.uci(`setoption name Threads value ${threads}`);
    if (hashMiB !== this.options.hashMiB) this.module.uci(`setoption name Hash value ${hashMiB}`);
    if (lineCount !== this.options.lineCount)
      this.module.uci(`setoption name MultiPV value ${lineCount}`);
    this.options = { threads, hashMiB, lineCount };
    this.module.uci(job.positionCommand);
    this.searchStartedAt = performance.now();
    const limits = [
      ...(job.seconds ? [`movetime ${Math.round(job.seconds * 1000)}`] : []),
      ...(job.maxDepth ? [`depth ${job.maxDepth}`] : []),
    ];
    if (job.searchMoves?.length) limits.push(`searchmoves ${job.searchMoves.join(" ")}`);
    this.module.uci(`go ${limits.length ? limits.join(" ") : "infinite"}`);
    this.emit(job, "searching");
  }

  private receive(line: string): void {
    if (line === "readyok") {
      this.ready = true;
      window.clearTimeout(this.startupTimer);
      // Use chessops' internal castling encoding for the whole move history.
      this.module?.uci("setoption name UCI_Chess960 value true");
      this.startPending();
      return;
    }
    const job = this.active;
    if (!job) return;
    if (line.startsWith("bestmove")) {
      window.clearTimeout(this.stopTimer);
      window.clearTimeout(this.publishTimer);
      this.publishTimer = undefined;
      this.active = null;
      if (this.candidates.length) {
        this.cache.delete(job.key);
        this.cache.set(job.key, this.candidates);
        if (this.cache.size > 64) this.cache.delete(this.cache.keys().next().value!);
      }
      if (!this.stopping) {
        // A short, broad MultiPV search can finish before a complete iteration.
        // Retain the legal bestmove to avoid stalling an opponent on low speeds.
        const bestMove = /^bestmove ([a-h][1-8][a-h][1-8][qrbn]?)/.exec(line)?.[1];
        if (job.minimumThinkTimeMs && !this.candidates.length && bestMove) {
          this.candidates = [{ move: bestMove, multipv: 1, scoreType: "cp", score: 0 }];
        }
        const remaining =
          (job.minimumThinkTimeMs ?? 0) - (performance.now() - this.searchStartedAt);
        if (remaining > 0) {
          this.readyTimer = window.setTimeout(() => this.emit(job, "ready"), remaining);
        } else this.emit(job, "ready");
      }
      this.stopping = false;
      this.startPending();
      return;
    }
    if (this.stopping || /\b(?:lowerbound|upperbound)\b/.test(line)) return;
    const candidate = parseEngineCandidate(line);
    if (!candidate || candidate.multipv > job.lineCount) return;
    if (candidate.multipv === 1) this.batch.clear();
    this.batch.set(candidate.multipv, candidate);
    const batch = Array.from(this.batch.values()).sort((a, b) => a.multipv - b.multipv);
    if (batch.length !== job.lineCount || batch.some((entry) => entry.depth !== candidate.depth))
      return;
    if ((this.candidates[0]?.depth ?? 0) > (candidate.depth ?? 0)) return;
    this.candidates = batch;
    if (this.publishTimer === undefined) {
      this.publishTimer = window.setTimeout(() => {
        this.publishTimer = undefined;
        if (this.active === job && !this.stopping) this.emit(job, "searching");
      }, 100);
    }
  }

  private fail(message: string): void {
    const job = this.pending ?? this.active;
    this.error = message;
    this.dispose();
    if (job) this.emit(job, "error", []);
  }

  dispose(): void {
    this.controller.abort();
    window.clearTimeout(this.startupTimer);
    window.clearTimeout(this.stopTimer);
    window.clearTimeout(this.publishTimer);
    window.clearTimeout(this.readyTimer);
    const module = this.module;
    this.module = undefined;
    module?.uci("quit");
    this.ready = false;
    this.pending = null;
    this.active = null;
  }
}
