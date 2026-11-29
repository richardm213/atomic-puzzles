import wasmUrl from "connect-four-ai-wasm/connect_four_ai_wasm_bg.wasm?url";

import { createConnectFourEngine } from "./connectFourEngine";

// The WASM bundle includes the exact opening book. Positions outside it are searched locally.
let engine: ReturnType<typeof createConnectFourEngine> | undefined;

self.addEventListener("message", ({ data }: MessageEvent<string>) => {
  engine ??= createConnectFourEngine(wasmUrl);
  void engine.then((solve) => self.postMessage(solve(data))).catch(() => self.postMessage(null));
});
