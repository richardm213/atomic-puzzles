import { createReadStream } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";

const assets = new URL(
  "../../../public/engines/atomic-stockfish/be45b9fcb62c5141913b19b8c97b685ddfb22732/",
  import.meta.url,
);
const files = new Map([
  ["atomic-stockfish-gzip.worker.js", "text/javascript"],
  ["atomic-stockfish.mjs", "text/javascript"],
  ["atomic-stockfish.wasm", "application/wasm"],
  ["atomic-ft5-0p8B.nnue-gzip", "application/octet-stream"],
]);
const networkHash = "c8e590d82efc3d29dfeba37323efd5fb094744e3561a07d58d9780c5c05db807";
let engineQueue = Promise.resolve();

function enginePage(request, response) {
  response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  response.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
  const name = request.url.slice(1);
  if (!name) {
    response.setHeader("Content-Type", "text/html");
    return response.end("<!doctype html><title>Atomic Stockfish</title>");
  }

  const contentType = files.get(name);
  if (!contentType) return response.writeHead(404).end();
  const file = createReadStream(new URL(name, assets));
  file.on("error", () => response.destroy());
  response.setHeader("Content-Type", contentType);
  file.pipe(response);
}

// The site's WASM build requires a browser worker and cross-origin isolation.
export function rankWithStockfish(fen, multiPv = 5) {
  const search = engineQueue.then(() => runStockfish(fen, multiPv));
  engineQueue = search.catch(() => {});
  return search;
}

async function runStockfish(fen, multiPv) {
  const server = createServer(enginePage);
  let browser;
  try {
    const { chromium } = await import("@playwright/test");
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    browser = await chromium.launch({ timeout: 4_000 });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}`, { timeout: 3_000 });
    return await page.evaluate(
      ({ fen, networkHash, multiPv }) =>
        new Promise((resolve, reject) => {
          const worker = new Worker("/atomic-stockfish-gzip.worker.js", { type: "module" });
          const depths = new Map();
          const finish = (error, moves) => {
            clearTimeout(timer);
            worker.terminate();
            if (error) reject(error);
            else resolve(moves);
          };
          const timer = setTimeout(() => finish(new Error("Stockfish timed out.")), 8_000);
          worker.onerror = (event) => finish(new Error(event.message));
          worker.onmessage = ({ data }) => {
            if (data.type === "error") return finish(new Error(data.message));
            if (data.type === "ready") {
              worker.postMessage({
                type: "command",
                command: `setoption name UCI_Chess960 value true\nposition fen ${fen}\ngo movetime 2000`,
              });
            }
            if (data.type !== "line") return;
            const line = data.line;
            if (line.startsWith("bestmove ")) {
              const best = [...depths].sort(
                ([depthA, a], [depthB, b]) => b.size - a.size || depthB - depthA,
              )[0]?.[1];
              const moves = [];
              for (let rank = 1; best?.has(rank); rank++) moves.push(best.get(rank));
              return finish(null, moves);
            }
            const match =
              /^info depth (\d+).*?\bmultipv (\d+)\b.*?\bscore (cp|mate) (-?\d+).*?\bpv ([a-h][1-8][a-h][1-8][nbrq]?)(?:\s|$)/.exec(
                line,
              );
            if (!match || /\b(?:lowerbound|upperbound)\b/.test(line)) return;
            const [, depth, rank, type, value, uci] = match;
            if (!depths.has(Number(depth))) depths.set(Number(depth), new Map());
            depths.get(Number(depth)).set(Number(rank), { uci, [type]: Number(value) });
          };
          worker.postMessage({
            type: "initialize",
            networkUrl: new URL("/atomic-ft5-0p8B.nnue-gzip", location.href).href,
            expectedSha256: networkHash,
            threads: 1,
            hashMiB: 16,
            multiPv,
          });
        }),
      { fen, networkHash, multiPv },
    );
  } finally {
    try {
      await browser?.close();
    } finally {
      server.close();
    }
  }
}
